// Nyxhost Quest Engine — server-side background worker.
//
// WHY THIS EXISTS
//   The old Quest Completer ran its progress loop inside the browser tab, so closing or
//   refreshing the page killed it, and re-opening the page re-called Discord's `enroll`
//   endpoint (which Discord rate limits hard -> "Enroll failed (429)").
//
//   This engine runs inside the Nyxhost server process instead:
//     * the DB row quest_tasks.status = 'running' is the single source of truth for "should run"
//     * the engine adopts every running row at boot and every 10 s, so quests keep going with
//       the browser closed, offline, or on another device
//     * progress / completion are ONLY taken from Discord's own responses (never computed locally)
//     * `enroll` is called only when Discord says the quest is not enrolled yet
//     * 429s are honoured: the worker sleeps for `retry_after` and resumes by itself
//
//   It does not make anything run while the machine hosting `python app.py` is off.

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { decryptVaultValue } from "@/lib/vault.server";

// ---------------------------------------------------------------------------------------
// Types / globals (kept on globalThis so dev hot-reloads never create a second engine)
// ---------------------------------------------------------------------------------------

export type DiscordQuest = {
  id: string;
  name: string;
  taskName: string;
  targetSeconds: number;
  progressSeconds: number;
  applicationId: string | null;
  expiresAt: string | null;
  enrolledAt: string | null;
  completedAt: string | null;
};

type Runner = {
  key: string;
  rowId: string;
  userId: string;
  accountId: string;
  questId: string;
  stop: boolean;
  wake: () => void;
  sleep: (ms: number) => Promise<void>;
};

type QuestCacheEntry = {
  at: number;
  quests: DiscordQuest[] | null;
  inflight: Promise<DiscordQuest[]> | null;
  blockedUntil: number;
};

type EngineGlobals = {
  runners: Map<string, Runner>;
  tokens: Map<string, { token: string; at: number }>;
  quests: Map<string, QuestCacheEntry>;
  timer: ReturnType<typeof setInterval> | null;
  reconciling: boolean;
  lastTickAt: number;
};

const G = globalThis as unknown as { __nyxQuestEngine?: EngineGlobals };
const E: EngineGlobals = (G.__nyxQuestEngine ??= {
  runners: new Map(),
  tokens: new Map(),
  quests: new Map(),
  timer: null,
  reconciling: false,
  lastTickAt: 0,
});

const db = () => supabaseAdmin as any;
const TOKEN_TTL_MS = 10 * 60 * 1000;
const RECONCILE_MS = 10_000;
const VIDEO_INTERVAL_MS = 5_000;
const HEARTBEAT_INTERVAL_MS = 30_000;

const nowIso = () => new Date().toISOString();
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ---------------------------------------------------------------------------------------
// Discord HTTP
// ---------------------------------------------------------------------------------------

export class DiscordHttpError extends Error {
  status: number;
  retryAfter: number; // seconds
  constructor(status: number, retryAfter: number, body: string) {
    super(`Discord ${status}${body ? `: ${body}` : ""}`);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export function discordHeaders(token: string): Record<string, string> {
  const superProps = {
    os: "Windows",
    browser: "Discord Client",
    release_channel: "stable",
    client_version: "1.0.9187",
    os_version: "10.0.22631",
    os_arch: "x64",
    app_arch: "x64",
    system_locale: "en-US",
    browser_user_agent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) discord/1.0.9187 Chrome/128.0.6613.186 Electron/32.2.5 Safari/537.36",
    browser_version: "32.2.5",
    client_build_number: 377388,
    native_build_number: 57972,
    client_event_source: null,
  };
  return {
    Authorization: token,
    "Content-Type": "application/json",
    "User-Agent": superProps.browser_user_agent,
    "X-Discord-Locale": "en-US",
    "X-Super-Properties": Buffer.from(JSON.stringify(superProps)).toString("base64"),
    "X-Debug-Options": "bugReporterEnabled",
  };
}

async function discordCall(token: string, path: string, init?: { method?: string; body?: unknown }) {
  const res = await fetch(`https://discord.com/api/v9${path}`, {
    method: init?.method ?? "GET",
    headers: discordHeaders(token),
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    signal: AbortSignal.timeout(25_000),
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* not json */
  }
  if (!res.ok) {
    let retryAfter = 0;
    if (res.status === 429) {
      retryAfter = Number(json?.retry_after ?? res.headers.get("retry-after") ?? 5);
      if (!Number.isFinite(retryAfter) || retryAfter < 0) retryAfter = 5;
    }
    throw new DiscordHttpError(res.status, retryAfter, text.slice(0, 160));
  }
  return json;
}

// ---------------------------------------------------------------------------------------
// Quest parsing + cached listing (shared by the UI and the workers -> far fewer Discord calls)
// ---------------------------------------------------------------------------------------

const TASK_ORDER = ["WATCH_VIDEO", "PLAY_ON_DESKTOP", "STREAM_ON_DESKTOP", "WATCH_VIDEO_ON_MOBILE", "PLAY_ACTIVITY"];

export function parseDiscordQuest(q: any): DiscordQuest | null {
  const status = q?.user_status ?? null;
  const config = q?.config || {};
  const taskConfig = config.task_config_v2 || config.task_config || {};
  const tasks = taskConfig.tasks || {};
  const taskName = TASK_ORDER.find((n) => tasks[n]);
  if (!taskName) return null;
  const taskCfg = tasks[taskName];
  let applicationId: string | null = null;
  if (config.application_id) applicationId = String(config.application_id);
  else if (config.application?.id) applicationId = String(config.application.id);
  else if (taskCfg.application_id) applicationId = String(taskCfg.application_id);
  return {
    id: String(q.id),
    name: config.messages?.quest_name || String(q.id),
    taskName,
    targetSeconds: Math.max(1, Number(taskCfg.target) || 1),
    progressSeconds: Math.max(0, Number(status?.progress?.[taskName]?.value ?? 0) || 0),
    applicationId,
    expiresAt: config.expires_at || null,
    enrolledAt: status?.enrolled_at || null,
    completedAt: status?.completed_at || null,
  };
}

/** Returns Discord's quest list, cached per account for `maxAgeMs`. `fresh` = fetched just now. */
export async function fetchQuests(
  accountId: string,
  token: string,
  maxAgeMs: number,
): Promise<{ quests: DiscordQuest[]; fresh: boolean }> {
  let entry = E.quests.get(accountId);
  if (!entry) {
    entry = { at: 0, quests: null, inflight: null, blockedUntil: 0 };
    E.quests.set(accountId, entry);
  }
  const now = Date.now();
  if (entry.quests && now - entry.at <= maxAgeMs) return { quests: entry.quests, fresh: false };
  // Discord told us to back off from this endpoint: serve the last known list meanwhile.
  if (entry.blockedUntil > now) {
    if (entry.quests) return { quests: entry.quests, fresh: false };
    throw new DiscordHttpError(429, Math.ceil((entry.blockedUntil - now) / 1000), "quest list rate limited");
  }
  if (!entry.inflight) {
    const e = entry;
    e.inflight = (async () => {
      try {
        const json = await discordCall(token, "/quests/@me");
        const list = ((json?.quests as any[]) || []).map(parseDiscordQuest).filter(Boolean) as DiscordQuest[];
        e.quests = list;
        e.at = Date.now();
        return list;
      } catch (err) {
        if (err instanceof DiscordHttpError && err.status === 429) {
          e.blockedUntil = Date.now() + Math.ceil(err.retryAfter * 1000) + 500;
        }
        throw err;
      } finally {
        e.inflight = null;
      }
    })();
  }
  const quests = await entry.inflight;
  return { quests, fresh: true };
}

export function invalidateQuests(accountId: string) {
  const e = E.quests.get(accountId);
  if (e) e.at = 0;
}

async function getToken(accountId: string): Promise<string> {
  const hit = E.tokens.get(accountId);
  if (hit && Date.now() - hit.at < TOKEN_TTL_MS) return hit.token;
  const { data, error } = await db()
    .from("discord_accounts")
    .select("id, token_encrypted")
    .eq("id", accountId)
    .maybeSingle();
  if (error) throw new Error(`Could not read Discord account: ${error.message}`);
  if (!data) throw new FatalQuestError("Discord account was removed.");
  const token = await decryptVaultValue(data.token_encrypted);
  if (!token) throw new FatalQuestError("Unable to decrypt the stored Discord token.");
  E.tokens.set(accountId, { token, at: Date.now() });
  return token;
}

// ---------------------------------------------------------------------------------------
// Worker (one per running quest row)
// ---------------------------------------------------------------------------------------

class FatalQuestError extends Error {}

async function patchRow(rowId: string, patch: Record<string, unknown>) {
  const { error } = await db().from("quest_tasks").update(patch).eq("id", rowId);
  if (error) console.error("[quest-engine] db update failed:", error.message);
}

async function logRow(r: Runner, name: string, status: string, detail: string) {
  const { error } = await db().from("quest_logs").insert({
    id: crypto.randomUUID(),
    user_id: r.userId,
    account_id: r.accountId,
    quest_id: r.questId,
    quest_name: name || r.questId,
    status,
    detail,
    created_at: nowIso(),
  });
  if (error) console.error("[quest-engine] log insert failed:", error.message);
}

function makeSleep(r: Runner) {
  let wakeFn: (() => void) | null = null;
  r.wake = () => wakeFn?.();
  r.sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      if (r.stop) return resolve();
      const t = setTimeout(done, ms);
      function done() {
        clearTimeout(t);
        wakeFn = null;
        resolve();
      }
      wakeFn = done;
    });
}

function fmtWait(sec: number) {
  if (sec >= 3600) return `${Math.floor(sec / 3600)}h ${Math.round((sec % 3600) / 60)}m`;
  if (sec >= 60) return `${Math.round(sec / 60)}m`;
  return `${Math.round(sec)}s`;
}

async function runWorker(r: Runner) {
  let progress = -1;
  let name = "";
  let failures = 0;
  let lastProgressLog = 0;
  let lastLoggedError = "";
  let finalTries = 0;
  let announced = false;

  const finish = async (status: "paused" | "completed", detail: string, error = "") => {
    await patchRow(r.rowId, {
      status,
      started_at: null,
      retry_until: null,
      last_error: error,
      ...(status === "completed" ? { remaining_seconds: 0 } : {}),
    });
    await logRow(r, name, status, detail);
  };

  try {
    while (!r.stop) {
      try {
        // The DB row is the switch: if the user pressed Stop the row is no longer "running".
        const { data: row } = await db()
          .from("quest_tasks")
          .select("id,status,name")
          .eq("id", r.rowId)
          .maybeSingle();
        if (!row || row.status !== "running") break;

        const token = await getToken(r.accountId);
        // When we are at the end, look at Discord every time so completion is detected at once.
        const maxAge = finalTries > 0 ? 1500 : 12_000;
        const { quests, fresh } = await fetchQuests(r.accountId, token, maxAge);
        const q = quests.find((x) => x.id === r.questId);
        if (!q) {
          await finish("paused", "Quest not found on the account any more", "Quest is no longer available on this Discord account (expired or removed).");
          break;
        }
        name = q.name;

        if (q.completedAt) {
          await patchRow(r.rowId, { progress_seconds: q.targetSeconds, target_seconds: q.targetSeconds });
          await finish("completed", "Discord confirmed the quest as completed");
          break;
        }
        if (q.expiresAt && Date.parse(q.expiresAt) <= Date.now()) {
          await patchRow(r.rowId, { status: "expired", started_at: null, retry_until: null, last_error: "" });
          await logRow(r, name, "expired", "Quest expired");
          break;
        }
        if (fresh || progress < 0) progress = q.progressSeconds;

        if (!announced) {
          announced = true;
          await logRow(r, name, "started", `Worker started at ${progress}/${q.targetSeconds}s (server-side, keeps running with the site closed)`);
        }

        // ---- enroll only if Discord says we are not enrolled yet --------------------------
        let enrolledAt = q.enrolledAt;
        if (!enrolledAt) {
          const res = await discordCall(token, `/quests/${r.questId}/enroll`, { method: "POST", body: { location: 1 } });
          enrolledAt = res?.enrolled_at || nowIso();
          invalidateQuests(r.accountId);
          await logRow(r, name, "enrolled", "Quest enrolled");
          await patchRow(r.rowId, { enrolled_at: enrolledAt });
        }

        // ---- one real progress step ---------------------------------------------------------
        let completedAt: string | null = null;
        let wait = HEARTBEAT_INTERVAL_MS;
        let detail = "";

        if (q.taskName === "WATCH_VIDEO" || q.taskName === "WATCH_VIDEO_ON_MOBILE") {
          wait = VIDEO_INTERVAL_MS;
          // Discord rejects timestamps that run ahead of real time since enrollment.
          const elapsed = (Date.now() - Date.parse(enrolledAt)) / 1000;
          const allowed = Number.isFinite(elapsed) ? Math.floor(elapsed + 10) : progress + 5;
          const next = Math.min(q.targetSeconds, progress + 5, Math.max(allowed, 0));
          if (next <= progress && progress < q.targetSeconds) {
            await r.sleep(2000);
            continue;
          }
          const body = await discordCall(token, `/quests/${r.questId}/video-progress`, {
            method: "POST",
            body: { timestamp: next },
          });
          const real = body?.progress?.[q.taskName]?.value;
          progress = typeof real === "number" ? real : next;
          completedAt = body?.completed_at || null;
          detail = `video ${progress}/${q.targetSeconds}s`;
        } else if (["PLAY_ON_DESKTOP", "STREAM_ON_DESKTOP", "PLAY_ACTIVITY"].includes(q.taskName)) {
          const streamKey =
            q.taskName === "STREAM_ON_DESKTOP"
              ? `guild:0:${q.applicationId || "0"}:1`
              : `call:${q.applicationId || "0"}:1`;
          const body = await discordCall(token, `/quests/${r.questId}/heartbeat`, {
            method: "POST",
            body: { stream_key: streamKey, terminal: progress >= q.targetSeconds },
          });
          const real = body?.progress?.[q.taskName]?.value;
          if (typeof real === "number") progress = real;
          completedAt = body?.completed_at || null;
          detail = `play ${progress}/${q.targetSeconds}s`;
        } else {
          throw new FatalQuestError(`Unsupported quest task: ${q.taskName}`);
        }

        failures = 0;
        lastLoggedError = "";
        const shown = Math.min(progress, q.targetSeconds);
        await patchRow(r.rowId, {
          name: q.name,
          task_name: q.taskName,
          application_id: q.applicationId || "",
          target_seconds: q.targetSeconds,
          progress_seconds: shown,
          remaining_seconds: Math.max(0, q.targetSeconds - shown),
          last_heartbeat_at: nowIso(),
          last_error: "",
          retry_until: null,
        });

        if (completedAt) {
          invalidateQuests(r.accountId);
          await patchRow(r.rowId, { progress_seconds: q.targetSeconds, remaining_seconds: 0 });
          await finish("completed", `Discord confirmed completion (${detail})`);
          break;
        }
        if (Date.now() - lastProgressLog > 60_000) {
          lastProgressLog = Date.now();
          await logRow(r, name, "progress", detail);
        }
        if (progress >= q.targetSeconds) {
          finalTries++;
          if (finalTries > 20) {
            await finish("paused", "Reached the target but Discord has not confirmed completion", "Progress reached the target but Discord did not mark the quest completed. Press Start to retry.");
            break;
          }
          wait = 3000;
        }
        await r.sleep(wait);
      } catch (e) {
        if (r.stop) break;
        if (e instanceof FatalQuestError) {
          await finish("paused", e.message, e.message);
          break;
        }
        if (e instanceof DiscordHttpError) {
          if (e.status === 429) {
            const secs = Math.ceil(e.retryAfter) + 1;
            const until = new Date(Date.now() + secs * 1000).toISOString();
            const msg = `Rate limited by Discord. Resuming automatically in ${fmtWait(secs)}.`;
            await patchRow(r.rowId, { retry_until: until, last_error: msg });
            if (lastLoggedError !== "429") await logRow(r, name, "rate_limited", msg);
            lastLoggedError = "429";
            // Sleep in short slices so Stop still reacts immediately.
            const end = Date.now() + secs * 1000;
            while (!r.stop && Date.now() < end) await r.sleep(Math.min(5000, end - Date.now()));
            await patchRow(r.rowId, { retry_until: null });
            continue;
          }
          if (e.status === 401) {
            E.tokens.delete(r.accountId);
            await finish("paused", "Discord rejected the token (401)", "Discord rejected the saved token (401). Reconnect the account, then press Start.");
            break;
          }
          if (e.status === 404) {
            await finish("paused", "Quest not found (404)", "Discord says this quest does not exist for the account (404).");
            break;
          }
        }
        failures++;
        const msg = errMsg(e);
        if (failures >= 20) {
          await finish("paused", `Gave up after ${failures} failures: ${msg}`, `Stopped after repeated errors: ${msg}`);
          break;
        }
        const backoff = Math.min(300_000, 10_000 * 2 ** Math.min(failures - 1, 5));
        await patchRow(r.rowId, { last_error: `${msg} (retrying in ${fmtWait(backoff / 1000)})` });
        if (lastLoggedError !== msg) await logRow(r, name, "error", msg);
        lastLoggedError = msg;
        await r.sleep(backoff);
      }
    }
  } finally {
    if (E.runners.get(r.key) === r) E.runners.delete(r.key);
    // If a Stop->Start happened while we were winding down, pick the quest up again right away.
    setTimeout(() => void reconcile().catch(() => {}), 500);
  }
}

// ---------------------------------------------------------------------------------------
// Reconciler: DB rows with status='running' <-> live workers
// ---------------------------------------------------------------------------------------

async function reconcile() {
  if (E.reconciling) return;
  E.reconciling = true;
  try {
    E.lastTickAt = Date.now();
    const { data: rows, error } = await db()
      .from("quest_tasks")
      .select("id,user_id,account_id,external_id,status")
      .eq("status", "running");
    if (error) {
      console.error("[quest-engine] reconcile query failed:", error.message);
      return;
    }
    const wanted = new Set<string>();
    for (const row of rows || []) {
      if (!row.external_id || !row.account_id) continue;
      const key = `${row.account_id}:${row.external_id}`;
      wanted.add(key);
      if (E.runners.has(key)) continue;
      const r: Runner = {
        key,
        rowId: row.id,
        userId: row.user_id,
        accountId: row.account_id,
        questId: String(row.external_id),
        stop: false,
        wake: () => {},
        sleep: async () => {},
      };
      makeSleep(r);
      E.runners.set(key, r);
      console.log(`[quest-engine] worker started for quest ${r.questId} (account ${r.accountId})`);
      void runWorker(r).catch((e) => console.error("[quest-engine] worker crashed:", e));
    }
    for (const [key, r] of E.runners) {
      if (!wanted.has(key) && !r.stop) {
        r.stop = true;
        r.wake();
      }
    }
  } catch (e) {
    console.error("[quest-engine] reconcile error:", e);
  } finally {
    E.reconciling = false;
  }
}

export function bootQuestEngine() {
  if (E.timer) return;
  E.timer = setInterval(() => void reconcile(), RECONCILE_MS);
  console.log("[quest-engine] started — running quests continue without the browser open");
  void reconcile();
}

/** Re-check the DB right now (called after Start / Stop so the reaction is instant). */
export function kickEngine() {
  bootQuestEngine();
  void reconcile();
}

export function isRunnerActive(accountId: string, questId: string) {
  const r = E.runners.get(`${accountId}:${questId}`);
  return !!r && !r.stop;
}

export function engineStatus() {
  return {
    alive: !!E.timer && Date.now() - E.lastTickAt < RECONCILE_MS * 3,
    runners: E.runners.size,
  };
}
