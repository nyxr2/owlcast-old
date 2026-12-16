// Nyxhost Campaign Engine — server-side scheduler for message campaigns.
//
// Previously the "auto-cast" timer lived in the dashboard page (browser setInterval), so campaigns
// stopped sending as soon as the tab was closed, even with the server (Termux) running. This
// scheduler runs inside the server process: every campaign with status='running' whose
// next_run_at is due is sent by the server, with or without any browser open.

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { decryptVaultValue } from "@/lib/vault.server";
import { computeNextRunIso, expandSpintax } from "@/lib/spintax";
import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

type CampaignGlobals = {
  timer: ReturnType<typeof setInterval> | null;
  inFlight: Set<string>;
  ticking: boolean;
  lastTickAt: number;
};
const G = globalThis as unknown as { __nyxCampaignEngine?: CampaignGlobals };
const E: CampaignGlobals = (G.__nyxCampaignEngine ??= { timer: null, inFlight: new Set(), ticking: false, lastTickAt: 0 });

const db = () => supabaseAdmin as any;
const TICK_MS = 250; // check often so a 1-second cooldown really is ~1 second
// REST selfbot bursts get accounts limited fast. Actual sends are done by
// msg_manager.py → msg_sender.py (discord.py-self gateway Client).
const GATEWAY_SENDER_ONLY = true;

/** Next run = START of this cycle + cooldown (±jitter), so send time never adds to the cooldown. */
function nextRunFrom(startMs: number, value: number, unit: string, jitterPercent: number): string {
  const mult = unit === "seconds" ? 1000 : unit === "hours" ? 3_600_000 : 60_000;
  const base = Math.max(0, Number(value) || 0) * mult;
  const j = Math.max(0, Number(jitterPercent) || 0) / 100;
  const delay = base * (1 + (Math.random() * 2 - 1) * j);
  return new Date(Math.max(Date.now(), startMs + delay)).toISOString();
}

/** One send cycle for a campaign (shared by "Run now" and the background scheduler). */
export async function executeCampaign(
  supabase: any,
  userId: string,
  campaignId: string,
  opts: { claimed?: boolean } = {},
): Promise<{ sent: number; failed: number }> {
  // One send cycle per campaign at a time (manual "Run now" vs. the scheduler).
  if (!opts.claimed) {
    if (E.inFlight.has(campaignId)) throw new Error("This campaign is already sending.");
    E.inFlight.add(campaignId);
  }
  try {
    return await executeCampaignInner(supabase, userId, campaignId);
  } finally {
    if (!opts.claimed) E.inFlight.delete(campaignId);
  }
}

async function executeCampaignInner(
  supabase: any,
  userId: string,
  campaignId: string,
): Promise<{ sent: number; failed: number }> {
  const cycleStart = Date.now();
  const [{ data: profile }, { data: camp }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", userId).single(),
    supabase.from("campaigns").select("*").eq("id", campaignId).eq("user_id", userId).single(),
  ]);
  if (!camp || !profile) throw new Error("Campaign not found.");

  const today = new Date().toISOString().slice(0, 10);
  let dailySent = profile.daily_sent_date === today ? profile.daily_sent : 0;
  if (profile.daily_limit > 0 && dailySent >= profile.daily_limit) {
    throw new Error("Daily message limit reached. Resets at midnight.");
  }

  const { data: account } = await supabase
    .from("discord_accounts")
    .select("*")
    .eq("id", camp.account_id)
    .eq("user_id", userId)
    .single();
  if (!account) throw new Error("Linked Discord account not found.");

  const rawToken = await decryptVaultValue(account.token_encrypted);
  if (!rawToken) throw new Error("Unable to decrypt stored Discord token.");

  const templates = (camp.messages ?? []).filter((m) => m.trim().length > 0);
  if (templates.length === 0) throw new Error("Campaign has no messages configured.");

  const pickedIndex =
    camp.content_mode === "sequence"
      ? camp.sequence_index % templates.length
      : Math.floor(Math.random() * templates.length);
  const rawMessage = templates[pickedIndex] ?? templates[0] ?? "";
  const content = expandSpintax(rawMessage);

  let sent = 0;
  let failed = 0;
  let lastError = "";
  let shouldPause = false;

  // Gateway path for continuous campaigns: msg_manager.py + msg_sender.py loops.
  // Run Once (this function): spawn msg_sender.py --once for a single sweep.
  if (GATEWAY_SENDER_ONLY) {
    const channels: string[] = (camp.target_channels ?? []).map((c: any) => String(c).trim()).filter(Boolean);
    if (channels.length === 0) throw new Error("No target channels.");
    const root = process.cwd();
    const chFile = join(root, `.msg_once_channels_${camp.id}.txt`);
    const msgFile = join(root, `.msg_once_messages_${camp.id}.json`);
    writeFileSync(chFile, channels.join("\n") + "\n", "utf8");
    writeFileSync(msgFile, JSON.stringify(templates), "utf8");
    const sender = join(root, "msg_sender.py");
    const args = [
      sender,
      "--token", rawToken,
      "--channels-file", chFile,
      "--messages-file", msgFile,
      "--once",
      "--account-id", String(account.id),
      "--campaign-id", String(camp.id),
      "--db", join(root, "owlcast.db"),
    ];
    const result = await new Promise<{ code: number; out: string }>((resolve) => {
      const child = spawn("python3", args, { cwd: root, env: process.env });
      let out = "";
      child.stdout?.on("data", (b) => { out += b.toString(); });
      child.stderr?.on("data", (b) => { out += b.toString(); });
      child.on("close", (code) => resolve({ code: code ?? 1, out }));
      child.on("error", (err) => resolve({ code: 1, out: String(err) }));
      // hard cap 90s
      setTimeout(() => { try { child.kill("SIGTERM"); } catch {} }, 90_000);
    });
    const okLines = (result.out.match(/Message sent successfully/g) || []).length;
    sent = okLines;
    failed = Math.max(0, channels.length - okLines);
    if (result.code !== 0 && okLines === 0) {
      lastError = result.out.slice(-400) || `msg_sender exited ${result.code}`;
    }
    // sent/failed applied in the shared update below
  } else for (const channelId of camp.target_channels ?? []) {
    if (profile.daily_limit > 0 && dailySent >= profile.daily_limit) {
      lastError = "Daily limit reached mid-run.";
      break;
    }
    try {
      if (camp.typing_simulation) {
        await fetch(`https://discord.com/api/v10/channels/${channelId}/typing`, {
          method: "POST",
          headers: { Authorization: rawToken },
        }).catch(() => {});
      }
      const nonce = String(Date.now()) + String(Math.floor(Math.random() * 10000));
      const res = await fetch(`https://discord.com/api/v10/channels/${channelId}/messages`, {
        method: "POST",
        headers: {
          Authorization: rawToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ content, nonce, tts: false }),
      });

      if (res.ok) {
        sent += 1;
        dailySent += 1;
        await supabase.from("activity_logs").insert({
          user_id: userId,
          campaign_id: camp.id,
          account_id: account.id,
          campaign_name: camp.name,
          account_username: account.username,
          channel_id: channelId,
          status: "sent",
          detail: content.slice(0, 120),
        });
      } else if (res.status === 429) {
        failed += 1;
        const body = (await res.json().catch(() => ({}))) as { retry_after?: number };
        const retryAfter = body.retry_after ?? 5;
        lastError = `Rate limited (429) on #${channelId} — retry after ${retryAfter}s`;
        await supabase.from("activity_logs").insert({
          user_id: userId,
          campaign_id: camp.id,
          account_id: account.id,
          campaign_name: camp.name,
          account_username: account.username,
          channel_id: channelId,
          status: "rate_limited",
          detail: lastError,
        });
      } else {
        failed += 1;
        lastError = `Discord rejected send (${res.status}) on #${channelId}`;
        if ((res.status === 401 || res.status === 403) && camp.auto_pause_on_error) {
          shouldPause = true;
        }
        await supabase.from("activity_logs").insert({
          user_id: userId,
          campaign_id: camp.id,
          account_id: account.id,
          campaign_name: camp.name,
          account_username: account.username,
          channel_id: channelId,
          status: "error",
          detail: lastError,
        });
      }
    } catch (err) {
      failed += 1;
      lastError = err instanceof Error ? err.message : "Network error sending message";
      await supabase.from("activity_logs").insert({
        user_id: userId,
        campaign_id: camp.id,
        account_id: account.id,
        campaign_name: camp.name,
        account_username: account.username,
        channel_id: channelId,
        status: "error",
        detail: lastError,
      });
    }
  }

  const delayUnit =
    camp.delay_unit === "seconds" || camp.delay_unit === "hours" ? camp.delay_unit : "minutes";
  // Re-read status: the user may have pressed Pause while this cycle was sending.
  const { data: fresh } = await supabase
    .from("campaigns")
    .select("status")
    .eq("id", camp.id)
    .eq("user_id", userId)
    .maybeSingle();
  const nextStatus = shouldPause ? "paused" : (fresh?.status ?? camp.status);
  const nextRunAt =
    nextStatus === "running"
      ? nextRunFrom(cycleStart, camp.delay_value, delayUnit, camp.jitter_percent)
      : null;

  await Promise.all([
    supabase
      .from("campaigns")
      .update({
        sent_count: camp.sent_count + sent,
        failed_count: camp.failed_count + failed,
        sequence_index: camp.sequence_index + 1,
        status: nextStatus,
        last_error: lastError,
        next_run_at: nextRunAt,
        updated_at: new Date().toISOString(),
      })
      .eq("id", camp.id)
      .eq("user_id", userId),
    supabase
      .from("profiles")
      .update({
        daily_sent: dailySent,
        daily_sent_date: today,
      })
      .eq("id", userId),
  ]);

  return { sent, failed };
}

async function tick() {
  if (E.ticking) return;
  E.ticking = true;
  try {
    E.lastTickAt = Date.now();
    // Continuous sending belongs to msg_manager.py → msg_sender.py (one sender per campaign, with its
    // own cooldown gate). If this scheduler also fired, every campaign would have two senders and
    // the cooldown would be ignored. "Run Once" still works through executeCampaign().
    if (GATEWAY_SENDER_ONLY) return;
    const { data: rows, error } = await db()
      .from("campaigns")
      .select("id,user_id,status,next_run_at,delay_value,delay_unit,jitter_percent")
      .eq("status", "running");
    if (error) {
      console.error("[campaign-engine] query failed:", error.message);
      return;
    }
    const now = Date.now();
    for (const c of rows || []) {
      if (E.inFlight.has(c.id)) continue;
      const due = c.next_run_at ? Date.parse(c.next_run_at) : 0;
      if (Number.isFinite(due) && due > now) continue;
      E.inFlight.add(c.id);
      void runDue(c).finally(() => E.inFlight.delete(c.id));
    }
  } catch (e) {
    console.error("[campaign-engine] tick error:", e);
  } finally {
    E.ticking = false;
  }
}

async function runDue(c: any) {
  try {
    // Suspended / expired accounts do not send.
    const { data: profile } = await db()
      .from("profiles")
      .select("suspended_until,expires_at")
      .eq("id", c.user_id)
      .maybeSingle();
    const t = Date.now();
    if (
      (profile?.suspended_until && Date.parse(profile.suspended_until) > t) ||
      (profile?.expires_at && Date.parse(profile.expires_at) <= t)
    ) {
      await reschedule(c, "Account suspended or access expired - not sending.");
      return;
    }
    await executeCampaign(db(), c.user_id, c.id, { claimed: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`[campaign-engine] campaign ${c.id} failed: ${msg}`);
    await reschedule(c, msg);
  }
}

/** After a hard failure, push next_run_at forward so we never hot-loop. */
async function reschedule(c: any, lastError: string) {
  const unit = c.delay_unit === "seconds" || c.delay_unit === "hours" ? c.delay_unit : "minutes";
  let next = computeNextRunIso(c.delay_value || 1, unit, c.jitter_percent || 0);
  if (Date.parse(next) - Date.now() < 30_000) next = new Date(Date.now() + 30_000).toISOString();
  await db()
    .from("campaigns")
    .update({ last_error: lastError, next_run_at: next, updated_at: new Date().toISOString() })
    .eq("id", c.id)
    .eq("user_id", c.user_id);
}

export function bootCampaignEngine() {
  if (E.timer) return;
  E.timer = setInterval(() => void tick(), TICK_MS);
  console.log("[campaign-engine] started — running campaigns keep sending without the browser open");
  void tick();
}

export function campaignEngineStatus() {
  return { alive: !!E.timer && Date.now() - E.lastTickAt < TICK_MS * 10, inFlight: E.inFlight.size };
}
