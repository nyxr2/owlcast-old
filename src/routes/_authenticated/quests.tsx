import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useRef, useState } from "react";
import { CirclePause, CirclePlay, RefreshCw, Timer, Trash2, Zap, Square } from "lucide-react";
import { AppShellHeader } from "@/components/owlcast/AppShellHeader";
import { supabase } from "@/integrations/supabase/client";
import {
  clearQuestLogsFn,
  listDiscordQuestsFn,
  listQuestLogsFn,
  startDiscordQuestFn,
  stopAllDiscordQuestsFn,
  stopDiscordQuestFn,
} from "@/server/dashboard.functions";
import type { LiveQuestItem, QuestListResult } from "@/lib/quest-types";

export const Route = createFileRoute("/_authenticated/quests")({ component: QuestCompleterPage });

type Account = { id: string; username: string };
type QuestLog = {
  id: string;
  quest_id: string;
  quest_name: string;
  status: string;
  detail: string;
  created_at: string;
};

const POLL_MS = 5000;

function ago(iso: string | null, now: number) {
  if (!iso) return "";
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  return `${Math.floor(s / 3600)}h ago`;
}

function until(iso: string | null, now: number) {
  if (!iso) return "";
  const s = Math.max(0, Math.round((Date.parse(iso) - now) / 1000));
  if (s >= 3600) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  if (s >= 60) return `${Math.floor(s / 60)}m ${s % 60}s`;
  return `${s}s`;
}

const isActive = (q: LiveQuestItem) => q.status === "running" || q.status === "waiting" || q.status === "stalled";

function QuestCompleterPage() {
  // NOTE: this page is only a live VIEW + remote control. The progress loop runs on the server
  // (quest engine), so closing, refreshing or going offline never stops or restarts a quest.
  const listQuests = useServerFn(listDiscordQuestsFn);
  const startQuestFn = useServerFn(startDiscordQuestFn);
  const stopQuestFn = useServerFn(stopDiscordQuestFn);
  const stopAllFn = useServerFn(stopAllDiscordQuestsFn);
  const listLogs = useServerFn(listQuestLogsFn);
  const clearLogs = useServerFn(clearQuestLogsFn);

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountId, setAccountId] = useState("");
  const [data, setData] = useState<QuestListResult | null>(null);
  const [logs, setLogs] = useState<QuestLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const accountRef = useRef("");
  accountRef.current = accountId;
  const quests = (data?.quests ?? []).filter(
    (q) => q.status !== "completed" && !(q.expiresAt && Date.parse(q.expiresAt) <= now),
  );

  const loadAccounts = useCallback(async () => {
    const db = supabase as any;
    const { data, error } = await db
      .from("discord_accounts")
      .select("id,username")
      .order("created_at", { ascending: false });
    if (error) throw error;
    setAccounts(data || []);
    if (data?.length) setAccountId((v) => v || data[0].id);
  }, []);

  const refresh = useCallback(
    async (id: string, force = false) => {
      if (!id) return;
      try {
        const res = await listQuests({ data: { accountId: id, force } });
        if (accountRef.current !== id) return; // account switched meanwhile
        setData(res);
        setError("");
        const l = await listLogs({ data: { accountId: id } });
        if (accountRef.current === id) setLogs(l.logs as QuestLog[]);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not load quests.");
      }
    },
    [listQuests, listLogs],
  );

  useEffect(() => {
    void loadAccounts()
      .catch((e) => setError(e.message || "Could not load accounts."))
      .finally(() => setLoading(false));
  }, [loadAccounts]);

  // Live polling: read-only, shows the worker's real state (nothing is started from here).
  useEffect(() => {
    if (!accountId) return;
    setData(null);
    void refresh(accountId);
    const poll = setInterval(() => {
      if (!document.hidden) void refresh(accountId);
    }, POLL_MS);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const onVisible = () => {
      if (!document.hidden) void refresh(accountId);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [accountId, refresh]);

  function patchLocal(ids: string[], status: LiveQuestItem["status"]) {
    setData((d) =>
      d ? { ...d, quests: d.quests.map((q) => (ids.includes(q.id) ? { ...q, status, lastError: "" } : q)) } : d,
    );
  }

  async function startQuest(q: LiveQuestItem) {
    if (!accountId) return;
    patchLocal([q.id], "stalled");
    try {
      await startQuestFn({
        data: {
          accountId,
          questId: q.id,
          questName: q.name,
          taskName: q.taskName,
          applicationId: q.applicationId,
          targetSeconds: q.targetSeconds,
          progressSeconds: q.progressSeconds,
        },
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to start quest.");
    }
    await refresh(accountId);
  }

  async function stopQuest(id: string) {
    if (!accountId) return;
    patchLocal([id], "paused");
    try {
      await stopQuestFn({ data: { accountId, questId: id } });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to stop quest.");
    }
    await refresh(accountId);
  }

  async function stopAll() {
    if (!accountId) return;
    setBusy(true);
    try {
      patchLocal(quests.filter(isActive).map((q) => q.id), "paused");
      await stopAllFn({ data: { accountId } });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Stop all failed.");
    } finally {
      setBusy(false);
      await refresh(accountId);
    }
  }

  async function startAll() {
    setBusy(true);
    try {
      for (const q of quests) {
        if (q.status === "completed" || isActive(q)) continue;
        await startQuest(q);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleClearLogs() {
    await clearLogs();
    await refresh(accountId);
  }

  const anyRunning = quests.some(isActive);
  const anyStartable = quests.some((q) => q.status !== "completed" && !isActive(q));

  function statusText(q: LiveQuestItem) {
    switch (q.status) {
      case "completed":
        return "Completed (confirmed by Discord)";
      case "running":
        return `Running on server${q.lastActivityAt ? ` · last Discord update ${ago(q.lastActivityAt, now)}` : ""}`;
      case "waiting":
        return `Rate limited by Discord · resumes automatically in ${until(q.retryUntil, now)}`;
      case "stalled":
        return "Starting on server…";
      case "paused":
        return "Paused";
      default:
        return "Ready";
    }
  }

  return (
    <div className="app-shell">
      <AppShellHeader />
      <main className="main-container" style={{ paddingBottom: 40 }}>
        {error && <div className="error-banner">{error}</div>}
        {data?.discordError && (
          <div className="error-banner">
            Discord could not be reached right now ({data.discordError}). Showing the worker's last
            stored values — the worker keeps retrying on the server.
          </div>
        )}
        {data && !data.engine.alive && (
          <div className="error-banner">
            The background worker is not responding yet. It starts with the server (python app.py);
            this page will update by itself once it is up.
          </div>
        )}
        {data?.engine.alive && (
          <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 8 }}>
            Server worker online · quests run on the server, so you can close this tab. Progress
            below is read live from Discord.
          </div>
        )}
        <section className="card" style={{ padding: 18 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            <div>
              <div style={{ fontSize: 13, color: "var(--text-muted)" }}>Connected account</div>
              <select
                className="select"
                style={{ marginTop: 6, minWidth: 220 }}
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.username}
                  </option>
                ))}
              </select>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <button
                className="btn btn-secondary btn-sm"
                disabled={!accountId || loading}
                onClick={() => void refresh(accountId, true)}
              >
                <RefreshCw size={14} /> Refresh
              </button>
              <button
                className="btn btn-primary btn-sm"
                disabled={busy || !anyStartable}
                onClick={() => void startAll()}
              >
                <Zap size={15} /> Start All
              </button>
              <button
                className="btn btn-secondary btn-sm"
                disabled={busy || !anyRunning}
                onClick={() => void stopAll()}
                style={{ borderColor: "var(--danger, #ef4444)", color: "var(--danger, #ef4444)" }}
              >
                <Square size={14} /> Stop All
              </button>
            </div>
          </div>
        </section>

        {loading ? (
          <section className="card" style={{ padding: 24, marginTop: 14 }}>
            Loading…
          </section>
        ) : !accounts.length ? (
          <section className="card" style={{ padding: 28, marginTop: 14, textAlign: "center" }}>
            <h2>No connected account</h2>
            <p style={{ color: "var(--text-secondary)" }}>
              Connect a Discord account before opening Quest Completer.
            </p>
            <Link to="/token" className="btn btn-primary">
              Connect account
            </Link>
          </section>
        ) : !quests.length ? (
          <section className="card" style={{ padding: 28, marginTop: 14, textAlign: "center" }}>
            <Timer size={28} />
            <h2>No active quests</h2>
            <p style={{ color: "var(--text-secondary)", maxWidth: 620, margin: "0 auto" }}>
              No incomplete Discord quests were returned for this account. Open Discord Quests on
              the account, then hit Refresh.
            </p>
          </section>
        ) : (
          <div style={{ display: "grid", gap: 12, marginTop: 14 }}>
            {quests.map((q) => {
              const pct = Math.min(
                100,
                Math.round((q.progressSeconds / Math.max(1, q.targetSeconds)) * 100),
              );
              const isRunning = isActive(q);
              return (
                <section key={q.id} className="card" style={{ padding: 20 }}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 16,
                      alignItems: "center",
                      flexWrap: "wrap",
                    }}
                  >
                    <div>
                      <h2 style={{ fontSize: 17, margin: 0 }}>{q.name}</h2>
                      <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 5 }}>
                        {q.taskName} · Discord-reported progress {Math.min(q.progressSeconds, q.targetSeconds)}s /{" "}
                        {q.targetSeconds}s
                        {q.expiresAt
                          ? ` · expires ${new Date(q.expiresAt).toLocaleString()}`
                          : ""}
                      </div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                      <strong
                        className="mono"
                        style={{ fontSize: 22, fontVariantNumeric: "tabular-nums" }}
                      >
                        {pct}%
                      </strong>
                      {isRunning ? (
                        <button className="btn btn-secondary btn-sm" onClick={() => void stopQuest(q.id)}>
                          <CirclePause size={14} /> Stop
                        </button>
                      ) : (
                        <button
                          className="btn btn-primary btn-sm"
                          disabled={q.status === "completed"}
                          onClick={() => void startQuest(q)}
                        >
                          <CirclePlay size={14} /> Start
                        </button>
                      )}
                    </div>
                  </div>
                  <div
                    style={{
                      height: 8,
                      background: "var(--border-subtle)",
                      borderRadius: 99,
                      overflow: "hidden",
                      marginTop: 16,
                    }}
                  >
                    <div
                      style={{
                        height: "100%",
                        width: `${pct}%`,
                        background: "var(--primary)",
                        transition: "width .2s",
                      }}
                    />
                  </div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: 11,
                      color: "var(--text-muted)",
                      marginTop: 7,
                    }}
                  >
                    <span>{pct}% complete</span>
                    <span>{statusText(q)}</span>
                  </div>
                  {q.lastError && q.status !== "completed" && (
                    <div style={{ fontSize: 12, color: "var(--danger, #ef4444)", marginTop: 8 }}>
                      {q.lastError}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}

        <section className="card" style={{ padding: 20, marginTop: 18 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            <h2 style={{ margin: 0, fontSize: 17 }}>Quest history</h2>
            {logs.length > 0 && (
              <button className="btn btn-secondary btn-sm" onClick={() => void handleClearLogs()}>
                <Trash2 size={13} /> Clear All
              </button>
            )}
          </div>
          {!logs.length ? (
            <p style={{ color: "var(--text-muted)", marginBottom: 0 }}>No quest activity yet.</p>
          ) : (
            <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
              {logs.map((l) => (
                <div
                  key={l.id}
                  style={{
                    padding: "10px 0",
                    borderTop: "1px solid var(--border-subtle)",
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 12,
                    flexWrap: "wrap",
                    fontSize: 13,
                  }}
                >
                  <span>
                    <b>{l.quest_name || l.quest_id}</b> · {l.status}
                    {l.detail ? ` — ${l.detail}` : ""}
                  </span>
                  <span style={{ color: "var(--text-muted)" }}>
                    {new Date(l.created_at).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
