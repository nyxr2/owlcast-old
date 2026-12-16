import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  Activity,
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Crown,
  Globe,
  Hash,
  HelpCircle,
  Lock,
  LogOut,
  MessageSquare,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Reply,
  Send,
  Sparkles,
  Trash2,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { AddAccountModal } from "@/components/owlcast/AddAccountModal";
import { CampaignModal } from "@/components/owlcast/CampaignModal";
import { OnboardingTour } from "@/components/owlcast/OnboardingTour";
import { CircuitLoader, ConfirmDialog, SiteLogo, useSiteBranding, WandIcon } from "@/components/owlcast/OwlBrand";
import { supabase } from "@/integrations/supabase/client";
import { LANGUAGES, tr } from "@/lib/owlcast-i18n";
import { SiteFooter } from "@/components/owlcast/SiteFooter";
import type {
  ActivityLogItem,
  CampaignItem,
  DiscordAccountItem,
  OwlUser,
} from "@/lib/owlcast-types";
import {
  bulkCampaignStatusFn,
  clearLogsFn,
  deleteAccountFn,
  deleteCampaignFn,
  getDashboardFn,
  runCampaignNowFn,
  updateAccountAutoReplyFn,
  updateAccountNotifyFn,
  getDmResponderStatusFn,
  updateCampaignStatusFn,
  updatePreferencesFn,
  verifyAccountFn,
} from "@/server/dashboard.functions";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard — Nyxhost" },
      {
        name: "description",
        content:
          "Manage your encrypted Discord accounts, automated spintax campaigns, DM auto-responder, and live activity logs.",
      },
      { property: "og:title", content: "Nyxhost Dashboard" },
      {
        property: "og:description",
        content: "Live campaign telemetry, daily quota tracking, and Discord account management.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: DashboardPage,
});

function NextRunCountdown({ iso }: { iso: string }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const sec = Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 1000));
  const text = sec <= 1 ? "Casting…" : sec < 60 ? `${sec}s` : `${Math.floor(sec / 60)}m ${sec % 60}s`;
  return <span style={{ color: "#818cf8", fontWeight: 500 }}>Next: {text}</span>;
}

function MidnightResetBadge({ label }: { label: string }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const now = new Date();
  const midnight = new Date(now);
  midnight.setHours(24, 0, 0, 0);
  const sec = Math.max(0, Math.floor((midnight.getTime() - now.getTime()) / 1000));
  const h = String(Math.floor(sec / 3600)).padStart(2, "0");
  const m = String(Math.floor((sec % 3600) / 60)).padStart(2, "0");
  const s = String(sec % 60).padStart(2, "0");
  return (
    <span className="plan-badge mono">
      {label} {h}:{m}:{s}
    </span>
  );
}

/** Persist webhook URL while OFF without schema change.
 *  Stored as `__OFF__` + url so Python (requires http) treats it as disabled. */
const NOTIFY_OFF_PREFIX = "__OFF__";
function parseStoredNotifyUrl(raw: string): { url: string; enabled: boolean } {
  const s = String(raw ?? "").trim();
  if (!s) return { url: "", enabled: false };
  if (s.startsWith(NOTIFY_OFF_PREFIX)) {
    return { url: s.slice(NOTIFY_OFF_PREFIX.length).trim(), enabled: false };
  }
  if (s.startsWith("http")) return { url: s, enabled: true };
  return { url: s, enabled: false };
}
function encodeNotifyUrl(url: string, enabled: boolean): string {
  const clean = String(url ?? "").trim().replace(new RegExp(`^${NOTIFY_OFF_PREFIX}`), "");
  if (!clean) return "";
  return enabled ? clean : `${NOTIFY_OFF_PREFIX}${clean}`;
}

function DashboardPage() {
  const navigate = useNavigate();
  const branding = useSiteBranding();
  const [tab, setTab] = useState<"dashboard" | "logs" | "safety">("dashboard");
  const [user, setUser] = useState<OwlUser | null>(null);
  const [lang, setLang] = useState("en");
  const [menuOpen, setMenuOpen] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const [accounts, setAccounts] = useState<DiscordAccountItem[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignItem[]>([]);
  const [logs, setLogs] = useState<ActivityLogItem[]>([]);
  const [totalSent, setTotalSent] = useState(0);
  const [dailySent, setDailySent] = useState(0);
  const [dailyLimit, setDailyLimit] = useState(0);
  const [initialLoading, setInitialLoading] = useState(true);
  const [accessBlocked, setAccessBlocked] = useState<string | null>(null);
  const [planMeta, setPlanMeta] = useState({ name: "Access", price: "0", currency: "USD", currencyIcon: "$", days: "30", discordInvite: "" });
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  const [addAccountOpen, setAddAccountOpen] = useState(false);
  const [createCampaignOpen, setCreateCampaignOpen] = useState(false);
  const [editingCampaign, setEditingCampaign] = useState<CampaignItem | null>(null);
  const [tourOpen, setTourOpen] = useState(false);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  const [autoOpen, setAutoOpen] = useState(false);
  const [autoResponderCopyOpen, setAutoResponderCopyOpen] = useState(false);
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [autoAccId, setAutoAccId] = useState("");
  const [notifyAccId, setNotifyAccId] = useState("");
  const [autoEnabled, setAutoEnabled] = useState(false);
  const [autoMsg, setAutoMsg] = useState("");
  const [autoMode, setAutoMode] = useState<"all" | "new_user" | "whitelist">("all");
  const [autoWhitelist, setAutoWhitelist] = useState<string[]>([""]);
  const [autoFirstOnly, setAutoFirstOnly] = useState(false);
  const [autoReplyOnce, setAutoReplyOnce] = useState(false);
  const [notifyUrl, setNotifyUrl] = useState("");
  const [notifyOnly, setNotifyOnly] = useState(false);
  const [notifyMode, setNotifyMode] = useState<"all" | "new_user" | "whitelist">("all");
  const [notifyWhitelist, setNotifyWhitelist] = useState<string[]>([""]);
  const [notifySaving, setNotifySaving] = useState(false);
  const [notifyEnabled, setNotifyEnabled] = useState(false);
  const [notifyOnce, setNotifyOnce] = useState(false);
  const [notifyPingEveryone, setNotifyPingEveryone] = useState(false);
  const [notifyPingHere, setNotifyPingHere] = useState(false);
  const [notifyPingUserId, setNotifyPingUserId] = useState("");
  const [notifyPingRoleId, setNotifyPingRoleId] = useState("");
  const [notifyPingOpen, setNotifyPingOpen] = useState(false);
  // Prevent 5s refresh from overwriting fields while the user is typing
  const autoFormDirtyRef = useRef(false);
  const notifyFormDirtyRef = useRef(false);
  const autoTypingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notifyTypingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  function markAutoTyping() {
    autoFormDirtyRef.current = true;
    if (autoTypingTimer.current) clearTimeout(autoTypingTimer.current);
    autoTypingTimer.current = setTimeout(() => {
      autoFormDirtyRef.current = false;
    }, 30000);
  }
  function markNotifyTyping() {
    notifyFormDirtyRef.current = true;
    if (notifyTypingTimer.current) clearTimeout(notifyTypingTimer.current);
    notifyTypingTimer.current = setTimeout(() => {
      notifyFormDirtyRef.current = false;
    }, 30000);
  }

  const lastNotifyUrlRef = useRef("");
  const [infoTip, setInfoTip] = useState<string | null>(null);
  const [autoSaving, setAutoSaving] = useState(false);
  const [dmStatus, setDmStatus] = useState<{
    available: boolean;
    reason: string;
    accounts: Record<string, { state: string; lastError: string }>;
  } | null>(null);

  const getDashboard = useServerFn(getDashboardFn);
  const updatePreferences = useServerFn(updatePreferencesFn);
  const updateCampaignStatus = useServerFn(updateCampaignStatusFn);
  const runCampaignNow = useServerFn(runCampaignNowFn);
  const bulkCampaignStatus = useServerFn(bulkCampaignStatusFn);
  const deleteCampaign = useServerFn(deleteCampaignFn);
  const verifyAccount = useServerFn(verifyAccountFn);
  const deleteAccount = useServerFn(deleteAccountFn);
  const updateAutoReply = useServerFn(updateAccountAutoReplyFn);
  const updateNotify = useServerFn(updateAccountNotifyFn);
  const getDmStatus = useServerFn(getDmResponderStatusFn);
  const clearLogs = useServerFn(clearLogsFn);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? "" : cur)), 3000);
  }, []);

  useEffect(() => {
    try {
      const savedLang = localStorage.getItem("owlcast_lang");
      if (savedLang) setLang(savedLang);
      if (localStorage.getItem("owlcast_hide_tutorial") !== "1") {
        setTourOpen(true);
      }
    } catch {
      // ignore
    }
  }, []);

  const getDmStatusRef = useRef(getDmStatus);
  getDmStatusRef.current = getDmStatus;
  const anyAutoOn = accounts.some((a) => a.autoReplyEnabled);
  useEffect(() => {
    if (!anyAutoOn) {
      setDmStatus(null);
      return;
    }
    let alive = true;
    const poll = async () => {
      try {
        const s = await getDmStatusRef.current();
        if (alive) setDmStatus(s);
      } catch {
        // status is informational only
      }
    };
    void poll();
    const id = setInterval(() => void poll(), 5000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [anyAutoOn]);

  const refresh = useCallback(async () => {
    try {
      const data = await getDashboard();
      setUser(data.user);
      if (data.user.language) setLang(data.user.language);
      setAccounts(data.accounts);
      setCampaigns(data.campaigns);
      setLogs(data.logs);
      setTotalSent(data.totalSent);
      setDailySent(data.dailySent);
      setDailyLimit(data.dailyLimit);
      setError("");
      setAutoAccId((prev) => {
        if (prev && data.accounts.some((a) => a.id === prev)) {
          const cur = data.accounts.find((a) => a.id === prev)!;
          // Never clobber inputs while the user is typing
          if (!autoFormDirtyRef.current) {
            setAutoEnabled(cur.autoReplyEnabled);
            setAutoMsg(cur.autoReplyMessage);
            setAutoMode(cur.autoReplyMode || "all");
            setAutoWhitelist(cur.autoReplyWhitelist?.length ? cur.autoReplyWhitelist : [""]);
            setAutoFirstOnly(Boolean(cur.autoReplyFirstOnly));
            setAutoReplyOnce(Boolean((cur as any).autoReplyOnce));
          } else {
            // still sync the switch from server so remote toggles show up
            setAutoEnabled(cur.autoReplyEnabled);
          }
          return prev;
        }
        let remembered = "";
        try {
          remembered = localStorage.getItem("nyx_auto_account") || "";
        } catch {
          // ignore
        }
        const first =
          data.accounts.find((a) => a.id === remembered) ??
          data.accounts.find((a) => a.autoReplyEnabled) ??
          data.accounts[0];
        if (first) {
          setAutoEnabled(first.autoReplyEnabled);
          setAutoMsg(first.autoReplyMessage);
          setAutoMode(first.autoReplyMode || "all");
          setAutoWhitelist(first.autoReplyWhitelist?.length ? first.autoReplyWhitelist : [""]);
          setAutoFirstOnly(Boolean(first.autoReplyFirstOnly));
          setAutoReplyOnce(Boolean((first as any).autoReplyOnce));
          return first.id;
        }
        return "";
      });
      setNotifyAccId((prev) => {
        if (prev && data.accounts.some((a) => a.id === prev)) {
          const cur = data.accounts.find((a) => a.id === prev)!;
          const parsed = parseStoredNotifyUrl(String((cur as any).dmWebhookUrl || ""));
          if (!notifyFormDirtyRef.current) {
            setNotifyUrl(parsed.url);
            setNotifyOnly(Boolean((cur as any).notifyOnly));
            setNotifyMode((((cur as any).notifyMode as any) || "all") as "all" | "new_user" | "whitelist");
            setNotifyWhitelist((cur as any).notifyWhitelist?.length ? (cur as any).notifyWhitelist : [""]);
            {
              setNotifyPingEveryone(Boolean((cur as any).notifyPingEveryone) || String((cur as any).notifyPing || "") === "everyone");
              setNotifyPingHere(Boolean((cur as any).notifyPingHere) || String((cur as any).notifyPing || "") === "here");
              setNotifyPingUserId(String((cur as any).notifyPingUserId || ""));
              setNotifyPingRoleId(String((cur as any).notifyPingRoleId || ""));
            }
          }
          setNotifyEnabled(parsed.enabled);
          if (parsed.url) lastNotifyUrlRef.current = parsed.url;
          return prev;
        }
        let remembered = "";
        try {
          remembered = localStorage.getItem("nyx_notify_account") || "";
        } catch {
          // ignore
        }
        const first =
          data.accounts.find((a) => a.id === remembered) ??
          data.accounts.find((a) => Boolean(parseStoredNotifyUrl(String((a as any).dmWebhookUrl || "")).url)) ??
          data.accounts[0];
        if (first) {
          const parsed = parseStoredNotifyUrl(String((first as any).dmWebhookUrl || ""));
          setNotifyUrl(parsed.url);
          setNotifyEnabled(parsed.enabled);
          if (parsed.url) lastNotifyUrlRef.current = parsed.url;
          setNotifyOnly(Boolean((first as any).notifyOnly));
          setNotifyMode((((first as any).notifyMode as any) || "all") as "all" | "new_user" | "whitelist");
          setNotifyWhitelist((first as any).notifyWhitelist?.length ? (first as any).notifyWhitelist : [""]);
          {
            setNotifyPingEveryone(Boolean((first as any).notifyPingEveryone) || String((first as any).notifyPing || "") === "everyone");
            setNotifyPingHere(Boolean((first as any).notifyPingHere) || String((first as any).notifyPing || "") === "here");
            setNotifyPingUserId(String((first as any).notifyPingUserId || ""));
            setNotifyPingRoleId(String((first as any).notifyPingRoleId || ""));
          }
          return first.id;
        }
        return "";
      });
      setAccessBlocked(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load dashboard data.";
      if (msg.includes("Unauthorized")) {
        await supabase.auth.signOut();
        await navigate({ to: "/login" });
        return;
      }
      // Registered but not let in (no plan / needs upgrade / access window ran out): this is a known,
      // expected state, not a loading failure - show the dedicated "Buy Access" gate instead of the
      // generic error banner (and stop polling data the account isn't allowed to see anyway).
      if (msg.startsWith("No access") || msg === "Dashboard access expired") {
        setAccessBlocked(msg);
        setError("");
      } else {
        setError(msg);
      }
    } finally {
      setInitialLoading(false);
    }
  }, [getDashboard, navigate]);

  useEffect(() => {
    void refresh();
    const id = setInterval(() => void refresh(), 5000);
    return () => clearInterval(id);
  }, [refresh]);

  // Plan name/price/duration + the Discord invite for the "Buy Access" button - public site_settings,
  // loaded once regardless of whether this account currently has access.
  useEffect(() => {
    void (async () => {
      try {
        const { data } = await (supabase as any).from("site_settings").select("key,value");
        const s = Object.fromEntries((data || []).map((r: { key: string; value: string }) => [r.key, r.value]));
        setPlanMeta({
          name: s.plan_name || "Access",
          price: s.plan_price || "0",
          currency: s.currency || "USD",
          currencyIcon: s.currency_icon || "$",
          days: s.plan_days || "30",
          discordInvite: s.discord_invite_url || "",
        });
      } catch {
        // keep defaults
      }
    })();
  }, []);

  // Campaign sending is done by the server-side campaign engine (src/server/campaign-engine.server.ts),
  // so it keeps running with this page closed. This page only shows the live state (polled above).
  // The 5s baseline poll above is fine for idle state, but it made the "Casting…" label linger for up
  // to ~5s after a send actually went out (the engine itself ticks every 250ms server-side - see
  // TICK_MS in campaign-engine.server.ts - the lag was purely this page waiting for its next poll).
  // So: whenever a running campaign's countdown is about to hit zero, fire an extra one-off refresh
  // right after it does, instead of waiting on the regular interval.
  useEffect(() => {
    const soonest = campaigns
      .filter((c) => c.status === "running" && c.nextRunAt)
      .map((c) => Date.parse(c.nextRunAt as string))
      .filter((t) => Number.isFinite(t))
      .sort((a, b) => a - b)[0];
    if (!soonest) return;
    const delay = soonest - Date.now() + 350; // small buffer past the engine's own tick
    if (delay > 15000) return; // far-out countdowns are already covered by the baseline poll
    const t = setTimeout(() => void refresh(), Math.max(0, delay));
    return () => clearTimeout(t);
  }, [campaigns, refresh]);

  useEffect(() => {
    function onOutside(e: MouseEvent | TouchEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
        setLangMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("touchstart", onOutside);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("touchstart", onOutside);
    };
  }, []);

  function setTutorialVisible(visible: boolean) {
    setTourOpen(visible);
    try {
      if (visible) localStorage.removeItem("owlcast_hide_tutorial");
      else localStorage.setItem("owlcast_hide_tutorial", "1");
    } catch {
      // ignore
    }
  }

  async function handleLanguageChange(code: string) {
    setLang(code);
    setLangMenuOpen(false);
    setMenuOpen(false);
    try {
      localStorage.setItem("owlcast_lang", code);
    } catch {
      // ignore
    }
    try {
      await updatePreferences({ data: { language: code } });
    } catch {
      // ignore
    }
  }

  async function handleToggleCampaign(c: CampaignItem) {
    if (busyId) return;
    const nextStatus = c.status === "running" ? "paused" : "running";
    setBusyId(c.id);
    setCampaigns((prev) => prev.map((x) => (x.id === c.id ? { ...x, status: nextStatus } : x)));
    try {
      await updateCampaignStatus({ data: { id: c.id, status: nextStatus } });
      await refresh();
      showToast(nextStatus === "running" ? `Started "${c.name}"` : `Paused "${c.name}"`);
    } catch (err) {
      await refresh();
      showToast(err instanceof Error ? err.message : "Update failed");
    } finally {
      setBusyId(null);
    }
  }

  async function handleRunNow(c: CampaignItem) {
    if (busyId) return;
    setBusyId(c.id);
    try {
      const res = await runCampaignNow({ data: { id: c.id } });
      await refresh();
      showToast(`Run Once: sent ${res.sent}, failed ${res.failed} for "${c.name}"`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Run failed");
    } finally {
      setBusyId(null);
    }
  }

  async function handleBulkToggle() {
    if (bulkBusy || campaigns.length === 0) return;
    const nextStatus = campaigns.some((c) => c.status === "running") ? "paused" : "running";
    setBulkBusy(true);
    setCampaigns((prev) => prev.map((c) => ({ ...c, status: nextStatus })));
    try {
      const res = await bulkCampaignStatus({ data: { status: nextStatus } });
      await refresh();
      showToast(
        nextStatus === "paused"
          ? `Paused ${res.updated} campaign(s)`
          : `Started ${res.updated} campaign(s)`,
      );
    } catch (err) {
      await refresh();
      showToast(err instanceof Error ? err.message : "Bulk toggle failed");
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleDeleteCampaign(id: string) {
    if (busyId) return;
    setBusyId(id);
    setCampaigns((prev) => prev.filter((c) => c.id !== id));
    try {
      await deleteCampaign({ data: { id } });
      await refresh();
      showToast("Campaign deleted");
    } catch (err) {
      await refresh();
      showToast(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setBusyId(null);
    }
  }

  async function handleVerifyAccount(id: string) {
    if (busyId) return;
    setBusyId(id);
    try {
      const res = await verifyAccount({ data: { accountId: id } });
      await refresh();
      showToast(res.error ? `Token check: ${res.error}` : "Discord account verified");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Verification failed");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteAccount(id: string) {
    if (busyId) return;
    setBusyId(id);
    setAccounts((prev) => prev.filter((a) => a.id !== id));
    try {
      await deleteAccount({ data: { accountId: id } });
      await refresh();
      showToast("Discord account removed");
    } catch (err) {
      await refresh();
      showToast(err instanceof Error ? err.message : "Removal failed");
    } finally {
      setBusyId(null);
    }
  }

  async function handleClearLogs() {
    if (busyId) return;
    setBusyId("clear-logs");
    setLogs([]);
    try {
      await clearLogs();
      await refresh();
      showToast("Activity logs cleared");
    } catch (err) {
      await refresh();
      showToast(err instanceof Error ? err.message : "Failed to clear logs");
    } finally {
      setBusyId(null);
    }
  }

  function handleSelectAutoAccount(id: string) {
    setAutoAccId(id);
    try {
      localStorage.setItem("nyx_auto_account", id);
    } catch {
      // ignore
    }
    const acc = accounts.find((a) => a.id === id);
    if (acc) {
      setAutoEnabled(acc.autoReplyEnabled);
      setAutoMsg(acc.autoReplyMessage);
      setAutoMode(acc.autoReplyMode || "all");
      setAutoWhitelist(acc.autoReplyWhitelist?.length ? acc.autoReplyWhitelist : [""]);
      setAutoFirstOnly(Boolean(acc.autoReplyFirstOnly));
      setAutoReplyOnce(Boolean((acc as any).autoReplyOnce));
    }
  }

  function handleSelectNotifyAccount(id: string) {
    setNotifyAccId(id);
    try {
      localStorage.setItem("nyx_notify_account", id);
    } catch {
      // ignore
    }
    const acc = accounts.find((a) => a.id === id);
    if (acc) {
      const parsed = parseStoredNotifyUrl(String((acc as any).dmWebhookUrl || ""));
      setNotifyUrl(parsed.url);
      setNotifyEnabled(parsed.enabled);
      lastNotifyUrlRef.current = parsed.url || lastNotifyUrlRef.current;
      setNotifyOnly(Boolean((acc as any).notifyOnly));
      setNotifyMode((((acc as any).notifyMode as any) || "all") as "all" | "new_user" | "whitelist");
      setNotifyWhitelist(
        (acc as any).notifyWhitelist?.length ? (acc as any).notifyWhitelist : [""],
      );
      {
        setNotifyPingEveryone(Boolean((acc as any).notifyPingEveryone) || String((acc as any).notifyPing || "") === "everyone");
        setNotifyPingHere(Boolean((acc as any).notifyPingHere) || String((acc as any).notifyPing || "") === "here");
        setNotifyPingUserId(String((acc as any).notifyPingUserId || ""));
        setNotifyPingRoleId(String((acc as any).notifyPingRoleId || ""));
      }
    }
  }

  async function persistAutoReply(
    enabled: boolean,
    overrides?: {
      mode?: "all" | "new_user" | "whitelist";
      replyOnce?: boolean;
      firstOnly?: boolean;
      whitelist?: string[];
      message?: string;
    },
  ) {
    await updateAutoReply({
      data: {
        accountId: autoAccId,
        enabled,
        message: overrides?.message ?? autoMsg,
        mode: overrides?.mode ?? autoMode,
        whitelist: (overrides?.whitelist ?? autoWhitelist).map((w) => w.trim()).filter(Boolean),
        firstOnly: overrides?.firstOnly ?? autoFirstOnly,
        replyOnce: overrides?.replyOnce ?? autoReplyOnce,
      },
    });
    await refresh();
  }

  /** Apply a mode change and push to DB immediately if the responder is already ON. */
  async function applyModeChange(next: {
    mode?: "all" | "new_user" | "whitelist";
    replyOnce?: boolean;
    firstOnly?: boolean;
  }) {
    const mode = next.mode ?? autoMode;
    let replyOnce = next.replyOnce ?? autoReplyOnce;
    let firstOnly = next.firstOnly ?? autoFirstOnly;
    // mutual exclusion
    if (mode === "new_user" || mode === "whitelist") replyOnce = false;
    if (mode !== "whitelist") firstOnly = false;
    if (replyOnce) {
      // reply once forces mode all
    }
    setAutoMode(replyOnce ? "all" : mode);
    setAutoReplyOnce(replyOnce);
    setAutoFirstOnly(firstOnly);
    if (autoEnabled && autoAccId) {
      try {
        await persistAutoReply(true, {
          mode: replyOnce ? "all" : mode,
          replyOnce,
          firstOnly,
        });
        showToast("Auto-reply options updated");
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Failed to update options");
      }
    }
  }

  /** Only one of {auto-responder, notify} may run New User / Whitelist mode at a time. */
  async function enforceExclusiveMode(source: "auto" | "notify", mode: "all" | "new_user" | "whitelist") {
    if (mode === "all") return;
    if (source === "auto" && (notifyMode === "new_user" || notifyMode === "whitelist")) {
      setNotifyMode("all");
      showToast("Notify mode reset to All — New User/Whitelist can only run on one feature at a time");
    }
    if (source === "notify" && (autoMode === "new_user" || autoMode === "whitelist")) {
      await applyModeChange({ mode: "all", replyOnce: false });
      showToast("Auto-Responder mode reset to All — New User/Whitelist can only run on one feature at a time");
    }
  }

  async function handleSaveNotify() {
    if (!notifyAccId) return;
    if (false /* multi-ping */ && !notifyPingRoleId.trim() && (notifyUrl.trim() || notifyEnabled)) {
      showToast("Enter a role ID for @custom_role ping.");
      return;
    }
    setNotifySaving(true);
    try {
      const clean = notifyUrl.trim().replace(new RegExp(`^${NOTIFY_OFF_PREFIX}`), "");
      // Saving an empty URL turns it off; non-empty keeps current enabled state (or on if was empty).
      const nextEnabled = clean ? notifyEnabled || !lastNotifyUrlRef.current : false;
      await updateNotify({
        data: {
          accountId: notifyAccId,
          url: encodeNotifyUrl(clean, nextEnabled),
          notifyOnly: false,
          mode: notifyMode,
          whitelist: notifyWhitelist.map((w) => w.trim()).filter(Boolean),
          pingEveryone: notifyPingEveryone,
          pingHere: notifyPingHere,
          pingUserId: notifyPingUserId,
          pingRoleId: notifyPingRoleId,
        },
      });
      await refresh();
      setNotifyEnabled(nextEnabled);
      if (clean) lastNotifyUrlRef.current = clean;
      showToast(clean ? "DM notifications saved" : "DM notifications saved (webhook cleared)");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to save notifications");
    } finally {
      setNotifySaving(false);
    }
  }

  async function handleSaveAutoReply(e: FormEvent) {
    e.preventDefault();
    if (!autoAccId) return;
    setAutoSaving(true);
    try {
      await persistAutoReply(autoEnabled);
      showToast(autoEnabled ? "DM Auto-Responder saved & active" : "DM Auto-Responder saved (off)");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to save auto-responder");
    } finally {
      setAutoSaving(false);
    }
  }

  // Header switch: flips the responder on/off and saves immediately (no need to open the card).
  async function handleToggleAutoReply(next: boolean) {
    if (!autoAccId || autoSaving) return;
    if (next && !autoMsg.trim()) {
      setAutoOpen(true);
      showToast("Write your reply message first, then turn the switch on.");
      return;
    }
    if (next && autoMode === "whitelist" && autoWhitelist.every((w) => !w.trim())) {
      setAutoOpen(true);
      showToast("Add at least one whitelist word first, then turn the switch on.");
      return;
    }
    setAutoEnabled(next);
    setAutoSaving(true);
    try {
      await persistAutoReply(next);
      showToast(next ? "DM Auto-Responder is ON" : "DM Auto-Responder is OFF");
    } catch (err) {
      setAutoEnabled(!next);
      showToast(err instanceof Error ? err.message : "Failed to update auto-responder");
    } finally {
      setAutoSaving(false);
    }
  }

  async function handleToggleNotify(next: boolean) {
    if (!notifyAccId || notifySaving) return;
    if (next && !lastNotifyUrlRef.current.trim() && !notifyUrl.trim()) {
      setNotifyOpen(true);
      showToast("Paste your webhook URL first, then turn the switch on.");
      return;
    }
    if (next && false /* multi-ping */ && !notifyPingRoleId.trim()) {
      setNotifyOpen(true);
      showToast("Enter a role ID for @custom_role, then turn the switch on.");
      return;
    }
    const prevUrl = notifyUrl;
    const prevEnabled = notifyEnabled;
    const clean = (notifyUrl.trim() || lastNotifyUrlRef.current).replace(
      new RegExp(`^${NOTIFY_OFF_PREFIX}`),
      "",
    );
    if (clean) lastNotifyUrlRef.current = clean;
    // Keep the visible input as the real URL; only the stored value is prefixed when OFF.
    setNotifyEnabled(next);
    setNotifyUrl(clean);
    setNotifySaving(true);
    try {
      await updateNotify({
        data: {
          accountId: notifyAccId,
          url: encodeNotifyUrl(clean, next),
          notifyOnly: false,
          mode: notifyMode,
          whitelist: notifyWhitelist.map((w) => w.trim()).filter(Boolean),
          pingEveryone: notifyPingEveryone,
          pingHere: notifyPingHere,
          pingUserId: notifyPingUserId,
          pingRoleId: notifyPingRoleId,
        },
      });
      await refresh();
      showToast(next ? "DM Notifications is ON" : "DM Notifications is OFF — webhook URL kept");
    } catch (err) {
      setNotifyEnabled(prevEnabled);
      setNotifyUrl(prevUrl);
      showToast(err instanceof Error ? err.message : "Failed to update notifications");
    } finally {
      setNotifySaving(false);
    }
  }

  function applyNotifyModeChange(next: {
    mode?: "all" | "new_user" | "whitelist";
    notifyOnce?: boolean;
  }) {
    let mode = next.mode ?? notifyMode;
    let onceFlag = next.notifyOnce ?? notifyOnce;
    if (mode === "new_user" || mode === "whitelist") onceFlag = false;
    if (onceFlag) mode = "all";
    setNotifyMode(mode);
    setNotifyOnce(onceFlag);
  }

  async function handleSignOut() {
    await supabase.auth.signOut();
    await navigate({ to: "/" });
  }

  const isPremium = true; // All registered users receive every feature for free.
  const autoSelected = accounts.find((a) => a.id === autoAccId);
  const autoLive = dmStatus?.accounts?.[autoAccId];
  let autoLiveText = "";
  if (autoSelected?.autoReplyEnabled) {
    if (dmStatus && !dmStatus.available) autoLiveText = `Listener not running: ${dmStatus.reason || "engine unavailable"}`;
    else if (autoLive?.state === "connected") autoLiveText = "ON — connected to Discord, listening for DMs";
    else if (autoLive?.state === "stopped") autoLiveText = `Stopped: ${autoLive.lastError || "see server log"}`;
    else if (autoLive?.state === "offline") autoLiveText = `Reconnecting to Discord${autoLive.lastError ? ` (${autoLive.lastError})` : ""}`;
    else if (autoLive) autoLiveText = "Connecting to Discord…";
    else if (dmStatus) autoLiveText = "Starting listener…";
  }
  const hasLimit = dailyLimit > 0;
  const quotaPct = hasLimit ? Math.min(100, Math.round((dailySent / dailyLimit) * 100)) : 100;
  const activeCampaignsCount = campaigns.filter((c) => c.status === "running").length;
  const anyRunning = campaigns.some((c) => c.status === "running");

  return (
    <div className="app-shell" dir={lang === "ar" ? "rtl" : "ltr"}>
      <header className="navbar">
        <div className="navbar-inner">
          <div className="nav-left">
            <Link to="/" className="brand" onClick={() => setTab("dashboard")}>
              <SiteLogo size={30} logo={branding.logo} />
              <span>{branding.name}</span>
            </Link>
            <nav className="nav-links" data-tour="nav-tabs">
              <button type="button" className={`nav-pill ${tab === "dashboard" ? "active" : ""}`} onClick={() => setTab("dashboard")}>
                {tr(lang, "dashboard")}
              </button>
              <button type="button" className={`nav-pill ${tab === "logs" ? "active" : ""}`} onClick={() => setTab("logs")}>
                {tr(lang, "activityLogs")}
              </button>
              <button type="button" className={`nav-pill ${tab === "safety" ? "active" : ""}`} onClick={() => setTab("safety")}>
                {tr(lang, "accountSafety")}
              </button>
            </nav>
          </div>

          <div className="nav-right" ref={menuRef} style={{ position: "relative" }}>
            {user?.role === "admin" && <Link to="/admin" className="btn btn-secondary btn-sm">Admin</Link>}
            {!tourOpen && tab === "dashboard" && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setTutorialVisible(true)}
                title="Open Quick-Start Tutorial"
              >
                <HelpCircle size={13} />
                Tutorial
              </button>
            )}

            <span
              className="plan-badge"
              style={
                isPremium
                  ? {
                      background: "rgba(245, 158, 11, 0.16)",
                      color: "#fbbf24",
                      borderColor: "rgba(245, 158, 11, 0.4)",
                    }
                  : undefined
              }
            >
              {isPremium ? (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <Crown size={12} />
                  FREE
                </span>
              ) : (
                "FREE"
              )}
            </span>
            {user && (
              <button
                type="button"
                className="user-pill"
                onClick={() => {
                  setMenuOpen((o) => !o);
                  setLangMenuOpen(false);
                }}
                title={user.email}
              >
                <MoreHorizontal size={18} />
                <span>Menu</span>
              </button>
            )}

            {menuOpen && user && (
              <div className="user-dropdown">
                <div className="dropdown-header">
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{user.name}</div>
                  <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{user.email}</div>
                </div>
                <div className="dropdown-header" style={{fontSize:10,letterSpacing:1,textTransform:"uppercase",color:"var(--text-muted)"}}>Features</div>
                <Link to="/" className="dropdown-item" onClick={()=>setMenuOpen(false)}>Home</Link>
                <Link to="/dashboard" className="dropdown-item" onClick={()=>setMenuOpen(false)}>Dashboard</Link>
                <Link to="/refer" className="dropdown-item" onClick={()=>setMenuOpen(false)}>Refer</Link>
                <Link to="/quests" className="dropdown-item" onClick={()=>setMenuOpen(false)}>Quest Completer</Link>
                <div className="dropdown-header" style={{fontSize:10,letterSpacing:1,textTransform:"uppercase",color:"var(--text-muted)"}}>Others</div>
                <Link to="/account" className="dropdown-item" onClick={()=>setMenuOpen(false)}>Account</Link>
                <Link to="/redeem" className="dropdown-item" onClick={()=>setMenuOpen(false)}>Redeem</Link>
                <button
                  type="button"
                  className="dropdown-item"
                  onClick={() => setLangMenuOpen((o) => !o)}
                >
                  <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <Globe size={14} />
                    {tr(lang, "language")}
                  </span>
                  <ChevronRight size={14} />
                </button>
                <button type="button" className="dropdown-item danger" style={{color:"#f87171",borderTop:"1px solid var(--border-subtle)",marginTop:6}} onClick={handleSignOut}>
                  <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <LogOut size={14} />
                    {tr(lang, "signOut")}
                  </span>
                </button>
                {langMenuOpen && (
                  <div className="lang-submenu">
                    <div className="dropdown-header" style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                      {tr(lang, "language")}
                    </div>
                    {LANGUAGES.map((l) => (
                      <button
                        key={l.code}
                        type="button"
                        className={`dropdown-item ${lang === l.code ? "selected" : ""}`}
                        onClick={() => void handleLanguageChange(l.code)}
                      >
                        <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span className="mono" style={{ fontSize: 11, color: "var(--text-muted)", minWidth: 36 }}>
                            {l.short}
                          </span>
                          <span>{l.label}</span>
                        </span>
                        {lang === l.code && <Check size={13} color="#60a5fa" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="mobile-nav" data-tour="nav-tabs">
          <button type="button" className={`nav-pill ${tab === "dashboard" ? "active" : ""}`} onClick={() => setTab("dashboard")}>
            {tr(lang, "dashboard")}
          </button>
          <button type="button" className={`nav-pill ${tab === "logs" ? "active" : ""}`} onClick={() => setTab("logs")}>
            {tr(lang, "activityLogs")}
          </button>
          <button type="button" className={`nav-pill ${tab === "safety" ? "active" : ""}`} onClick={() => setTab("safety")}>
            {tr(lang, "accountSafety")}
          </button>
        </div>
      </header>

      <main className="main-container">
        {accessBlocked && !initialLoading ? (
          <section className="card" style={{ padding: 32, maxWidth: 560, margin: "40px auto", textAlign: "center" }}>
            <div className="pill-tag" style={{ color: "#f87171", marginBottom: 14 }}>NO ACCESS</div>
            <h1 style={{ fontSize: 26, marginBottom: 10 }}>You don't have dashboard access yet</h1>
            <p style={{ color: "var(--text-secondary)", marginBottom: 22 }}>
              {accessBlocked === "Dashboard access expired"
                ? "Your access period has ended. Buy access below to get back in, or contact an admin."
                : "Your account is registered but hasn't been granted access. Buy access below, or contact an admin."}
            </p>
            <button
              type="button"
              className="btn btn-primary"
              style={{ padding: "13px 26px", fontSize: 15, fontWeight: 700 }}
              onClick={() => {
                if (planMeta.discordInvite) window.open(planMeta.discordInvite, "_blank", "noopener,noreferrer");
              }}
              disabled={!planMeta.discordInvite}
            >
              Buy Access — {planMeta.currencyIcon}{planMeta.price} {planMeta.currency} / {planMeta.days}d
            </button>
            {!planMeta.discordInvite && (
              <p style={{ color: "var(--text-muted)", fontSize: 12, marginTop: 12 }}>
                No purchase link configured yet — contact an admin directly.
              </p>
            )}
          </section>
        ) : (
        <>
        <section style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:16,flexWrap:"wrap",padding:"18px 20px",marginBottom:18,borderRadius:16,border:"1px solid rgba(139,92,246,.28)",background:"linear-gradient(115deg,rgba(99,102,241,.13),rgba(139,92,246,.06) 55%,rgba(14,165,233,.08))"}}>
          <div><div style={{fontSize:11,letterSpacing:1.4,textTransform:"uppercase",color:"#a78bfa",fontWeight:700}}>Quest tools</div><div style={{fontSize:18,fontWeight:750,marginTop:4}}>Quest Completer</div><div style={{fontSize:12,color:"var(--text-secondary)",marginTop:3}}>Track quest timers from your connected account.</div></div>
          <Link to="/quests" className="btn" style={{background:"linear-gradient(110deg,#6366f1,#8b5cf6)",color:"white",border:0,borderRadius:12,padding:"11px 18px",boxShadow:"0 8px 24px rgba(99,102,241,.24)"}}>Open Quest Completer <Zap size={15}/></Link>
        </section>
        {error && (
          <div className="error-banner" style={{ marginBottom: 14 }}>
            {error}
          </div>
        )}
        {toast && <div className="floating-toast">{toast}</div>}

        {tab === "dashboard" && initialLoading ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div className="card" style={{ padding: "14px 20px" }}>
              <CircuitLoader label="Loading" maxWidth={340} />
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14 }}>
              {[1, 2].map((i) => (
                <div key={i} className="card" style={{ padding: "18px 20px" }}>
                  <div className="skeleton-line" style={{ width: "42%", height: 14, marginBottom: 14 }} />
                  <div className="skeleton-line" style={{ width: "28%", height: 28, marginBottom: 12 }} />
                  <div className="skeleton-line" style={{ width: "68%", height: 12 }} />
                </div>
              ))}
            </div>
          </div>
        ) : tab === "dashboard" ? (
          <>
            <section
              data-tour="stats"
              className="anim-fade-up"
              style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14 }}
            >
              <div className="card" style={{ padding: "18px 20px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <span style={{ fontSize: 12.5, color: "var(--text-secondary)", fontWeight: 600 }}>
                    {tr(lang, "totalSent")}
                  </span>
                  <Send size={15} color="#818cf8" />
                </div>
                <div style={{ fontSize: 28, fontWeight: 700, letterSpacing: "-0.02em" }}>{totalSent}</div>
                <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}>
                  Across {campaigns.length} campaign(s)
                </div>
              </div>

              <div className="card" style={{ padding: "18px 20px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <span style={{ fontSize: 12.5, color: "var(--text-secondary)", fontWeight: 600 }}>
                    {tr(lang, "activeCampaigns")}
                  </span>
                  <Activity size={15} color="#4ade80" />
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span style={{ fontSize: 28, fontWeight: 700, letterSpacing: "-0.02em" }}>
                    {activeCampaignsCount}
                  </span>
                  {activeCampaignsCount > 0 && (
                    <span className="status-dot status-active">
                      <span className="live-dot" /> Live
                    </span>
                  )}
                </div>
                <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}>
                  {accounts.length} Discord account(s) connected
                </div>
              </div>

              <div className="card" style={{ padding: "18px 20px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <span style={{ fontSize: 12.5, color: "var(--text-secondary)", fontWeight: 600 }}>
                    {tr(lang, "messagesSentToday")}
                  </span>
                  <MidnightResetBadge label={tr(lang, "resetsIn")} />
                </div>
                <div style={{ fontSize: 28, fontWeight: 700, letterSpacing: "-0.02em" }}>
                  {dailySent}{" "}
                  <span style={{ fontSize: 14, color: "var(--text-muted)", fontWeight: 500 }}>
                    / {hasLimit ? dailyLimit : "∞ Unlimited"}
                  </span>
                </div>
                <div className="progress-track" style={{ marginTop: 10, marginBottom: 6 }}>
                  <div className="progress-fill" style={{ width: `${quotaPct}%` }} />
                </div>
                <div style={{ fontSize: 12, color: hasLimit && dailySent >= dailyLimit ? "#fbbf24" : "var(--text-muted)" }}>
                  {hasLimit
                    ? dailySent >= dailyLimit
                      ? "Daily limit reached — resets at midnight"
                      : `${Math.max(0, dailyLimit - dailySent)} messages left today`
                    : "You have unlimited messages today"}
                </div>
              </div>
            </section>

            <section className="card anim-fade-up">
              <div className="card-header">
                <div>
                  <h2 className="card-title">{tr(lang, "yourAccounts")}</h2>
                  <p className="card-subtitle">{tr(lang, "yourAccountsDesc")}</p>
                </div>
                <button
                  type="button"
                  data-tour="add-account"
                  className="btn btn-primary"
                  onClick={() => setAddAccountOpen(true)}
                >
                  <Plus size={16} />
                  {tr(lang, "addAccount")}
                </button>
              </div>
              {accounts.length === 0 ? (
                <div className="empty-box">
                  {tr(lang, "noAccounts")} Click <strong>{tr(lang, "addAccount")}</strong> to
                  connect one in 10 seconds.
                </div>
              ) : (
                <div className="accounts-grid">
                  {accounts.map((acc) => (
                    <div key={acc.id} className="account-item">
                      <div className="account-meta">
                        <img src={acc.avatarUrl} alt={acc.username} className="account-avatar" />
                        <div style={{ minWidth: 0 }}>
                          <div className="account-name">{acc.globalName || acc.username}</div>
                          <div className="account-sub mono">
                            @{acc.username} · {acc.token}
                          </div>
                        </div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <span
                          className={`status-dot ${
                            acc.status === "active"
                              ? "status-active"
                              : acc.status === "rate_limited"
                                ? "status-paused"
                                : "status-error"
                          }`}
                        >
                          {acc.status === "active"
                            ? tr(lang, "active")
                            : acc.status === "rate_limited"
                              ? tr(lang, "cooldown")
                              : tr(lang, "invalid")}
                        </span>
                        <button
                          type="button"
                          className="icon-btn"
                          disabled={busyId === acc.id}
                          onClick={() => void handleVerifyAccount(acc.id)}
                          title="Re-verify Discord token"
                        >
                          <RefreshCw size={13} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          disabled={busyId === acc.id}
                          onClick={() =>
                            setConfirmState({
                              title: "Remove Discord Account?",
                              message: `Disconnect @${acc.username} from Nyxhost? Linked campaigns will be removed.`,
                              confirmLabel: "Remove Account",
                              onConfirm: () => {
                                setConfirmState(null);
                                void handleDeleteAccount(acc.id);
                              },
                            })
                          }
                          title="Remove account"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="card anim-fade-up" data-tour="campaigns-section">
              <div className="card-header">
                <div>
                  <h2 className="card-title">{tr(lang, "campaignsTitle")}</h2>
                  <p className="card-subtitle">{tr(lang, "campaignsDesc")}</p>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  {campaigns.length > 0 && (
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() => void handleBulkToggle()}
                      className={`bulk-toggle-btn ${anyRunning ? "is-running" : "is-paused"} ${bulkBusy ? "is-busy" : ""}`}
                      title={anyRunning ? "Pause all running campaigns" : "Start all campaigns"}
                    >
                      <span className="bulk-toggle-shine" />
                      <span className="bulk-toggle-icon">
                        {anyRunning ? <Pause size={14} /> : <Play size={14} />}
                      </span>
                      <span>{anyRunning ? "Pause All" : "Start All"}</span>
                      <span className="bulk-toggle-dot" />
                    </button>
                  )}
                  <button
                    type="button"
                    data-tour="create-campaign"
                    className="btn btn-primary"
                    onClick={() => setCreateCampaignOpen(true)}
                  >
                    <WandIcon size={15} />
                    {tr(lang, "createCampaign")}
                  </button>
                </div>
              </div>

              {campaigns.length === 0 ? (
                <div className="empty-box">
                  {tr(lang, "noCampaigns")} Click <strong>{tr(lang, "createCampaign")}</strong> to
                  target your first channel.
                </div>
              ) : (
                <div className="campaign-list">
                  {campaigns.map((camp) => {
                    const acc = accounts.find((a) => a.id === camp.accountId);
                    const isRunning = camp.status === "running";
                    return (
                      <div key={camp.id} className="campaign-item">
                        <div className="campaign-top">
                          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                            <strong style={{ fontSize: 15 }}>{camp.name}</strong>
                            <span
                              className={`status-dot ${
                                isRunning
                                  ? "status-active"
                                  : camp.status === "paused"
                                    ? "status-paused"
                                    : "status-idle"
                              }`}
                            >
                              {isRunning && <span className="live-dot" />}
                              {isRunning
                                ? tr(lang, "running")
                                : camp.status === "paused"
                                  ? tr(lang, "paused")
                                  : tr(lang, "idle")}
                            </span>
                            {acc && (
                              <span style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
                                via @{acc.username}
                              </span>
                            )}
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap" }}>
                            <button
                              type="button"
                              className={`btn btn-sm ${isRunning ? "btn-secondary" : "btn-primary"}`}
                              disabled={busyId === camp.id}
                              onClick={() => void handleToggleCampaign(camp)}
                            >
                              {isRunning ? <Pause size={13} /> : <Play size={13} />}
                              {isRunning ? tr(lang, "pause") : tr(lang, "start")}
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              disabled={busyId === camp.id}
                              onClick={() => void handleRunNow(camp)}
                              title="Send 1 run immediately"
                            >
                              <Zap size={13} color="#fbbf24" />
                              Run Now
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => setEditingCampaign(camp)}
                              title="Edit campaign"
                            >
                              <Pencil size={13} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              disabled={busyId === camp.id}
                              onClick={() =>
                                setConfirmState({
                                  title: "Delete Campaign?",
                                  message: `Permanently delete "${camp.name}"? This cannot be undone.`,
                                  confirmLabel: "Delete Campaign",
                                  onConfirm: () => {
                                    setConfirmState(null);
                                    void handleDeleteCampaign(camp.id);
                                  },
                                })
                              }
                              title="Delete campaign"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>

                        <div className="campaign-stats">
                          <div className="stat-chip">
                            <Send size={13} color="#818cf8" />
                            <span>{tr(lang, "sent")}:</span>
                            <span className="stat-value">{camp.sentCount || 0}</span>
                          </div>
                          {camp.failedCount > 0 && (
                            <div className="stat-chip">
                              <span style={{ color: "#f87171" }}>Failed:</span>
                              <span className="stat-value">{camp.failedCount}</span>
                            </div>
                          )}
                          <div className="stat-chip">
                            <Clock size={13} color="#a1a1aa" />
                            <span>
                              Every {camp.delayValue} {camp.delayUnit} (±{camp.jitterPercent}%)
                            </span>
                          </div>
                          {camp.targetChannels.slice(0, 3).map((ch) => (
                            <div key={ch} className="stat-chip">
                              <Hash size={12} color="#a1a1aa" />
                              <span className="mono">{ch}</span>
                            </div>
                          ))}
                          {camp.targetChannels.length > 3 && (
                            <div className="stat-chip" style={{ color: "var(--text-muted)" }}>
                              +{camp.targetChannels.length - 3} more
                            </div>
                          )}
                          {camp.autoReplyEnabled && (
                            <div className="stat-chip" style={{ borderColor: "rgba(245, 158, 11, 0.4)", color: "#fbbf24" }}>
                              <Crown size={12} />
                              <span>Auto-Reply</span>
                            </div>
                          )}
                          {isRunning && camp.nextRunAt && <NextRunCountdown iso={camp.nextRunAt} />}
                        </div>

                        {camp.messages.length > 0 && (
                          <div style={{ fontSize: 12.5, color: "var(--text-muted)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            {camp.messages.length > 1
                              ? `${camp.messages.length} ${camp.contentMode} messages · "${camp.messages[0]}"`
                              : `Message: "${camp.messages[0]}"`}
                          </div>
                        )}
                        {camp.lastError && (
                          <div style={{ fontSize: 12.5, color: "#fbbf24", background: "rgba(245, 158, 11, 0.08)", border: "1px solid rgba(245, 158, 11, 0.2)", padding: "7px 11px", borderRadius: 7, wordBreak: "break-word" }}>
                            {camp.lastError}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="card anim-fade-up" data-tour="dm-notifier" style={{ padding: 0, overflow: "hidden" }}>
              <div style={{ display: "flex", alignItems: "center" }}>
              <button
                type="button"
                className="accordion-trigger"
                onClick={() => setNotifyOpen((o) => !o)}
                aria-expanded={notifyOpen}
                style={{ padding: "18px 12px 18px 20px", flex: 1, minWidth: 0, width: "auto", textAlign: "left" }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, width: "100%" }}>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <Bell size={18} color="#38bdf8" />
                      <h2 className="card-title" style={{ margin: 0 }}>
                        DM Notifier
                      </h2>
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          fontSize: 10.5,
                          fontWeight: 700,
                          padding: "2px 8px",
                          borderRadius: 999,
                          background: "rgba(56, 189, 248, 0.16)",
                          color: "#38bdf8",
                          border: "1px solid rgba(56, 189, 248, 0.35)",
                        }}
                      >
                        <Crown size={11} />
                        FREE
                      </span>
                      {notifyEnabled && (
                        <span className="status-dot status-active" style={{ fontSize: 11 }}>
                          <span className="live-dot" /> Active
                        </span>
                      )}
                    </div>
                    <p className="card-subtitle" style={{ margin: "4px 0 0", fontWeight: 400 }}>
                      Forward incoming DMs to a Discord webhook. Independent from Auto-Responder — different filters, different account settings.
                    </p>
                  </div>
                  <ChevronDown size={18} className={`accordion-chevron ${notifyOpen ? "open" : ""}`} style={{ color: "var(--text-secondary)", flexShrink: 0 }} />
                </div>
              </button>
              <label
                title={accounts.length === 0 ? "Connect a Discord account first" : notifyEnabled ? "Turn DM Notifier off" : "Turn DM Notifier on"}
                style={{ display: "flex", alignItems: "center", gap: 8, padding: "0 20px 0 4px", cursor: accounts.length === 0 ? "not-allowed" : "pointer", flexShrink: 0, opacity: accounts.length === 0 ? 0.5 : 1 }}
              >
                <span style={{ fontSize: 11.5, fontWeight: 700, color: notifyEnabled ? "#4ade80" : "var(--text-secondary)" }}>
                  {notifyEnabled ? "ON" : "OFF"}
                </span>
                <span className="switch">
                  <input
                    type="checkbox"
                    checked={notifyEnabled}
                    disabled={notifySaving || accounts.length === 0}
                    onChange={(e) => void handleToggleNotify(e.target.checked)}
                    aria-label="DM Notifier on/off"
                  />
                  <span className="slider" />
                </span>
              </label>
              </div>

              <div className={`accordion-collapse ${notifyOpen ? "open" : ""}`}>
                <div className="accordion-collapse-inner">
                  <div style={{ padding: "16px 20px 20px", borderTop: "1px solid rgba(255, 255, 255, 0.06)" }}>
                    {accounts.length === 0 ? (
                      <div className="empty-box">Connect a Discord account above first to enable DM Notifier.</div>
                    ) : (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void (async () => {
                            if (!notifyAccId) return;
                            setNotifySaving(true);
                            try {
                              const clean = (notifyUrl.trim() || lastNotifyUrlRef.current).replace(
                                new RegExp(`^${NOTIFY_OFF_PREFIX}`),
                                "",
                              );
                              if (clean) lastNotifyUrlRef.current = clean;
                              if (false /* multi-ping */ && !notifyPingRoleId.trim()) {
                                showToast("Enter a role ID for @custom_role ping.");
                                setNotifySaving(false);
                                return;
                              }
                              await updateNotify({
                                data: {
                                  accountId: notifyAccId,
                                  url: encodeNotifyUrl(clean, notifyEnabled),
                                  notifyOnly: false,
                                  mode: notifyMode,
                                  whitelist: notifyWhitelist.map((w) => w.trim()).filter(Boolean),
                                  pingEveryone: notifyPingEveryone,
                                  pingHere: notifyPingHere,
                                  pingUserId: notifyPingUserId,
                                  pingRoleId: notifyPingRoleId,
                                },
                              });
                              if (clean) setNotifyUrl(clean);
                              await refresh();
                              showToast("DM Notifier settings saved for this account");
                            } catch (err) {
                              showToast(err instanceof Error ? err.message : "Failed to save notifier");
                            } finally {
                              setNotifySaving(false);
                            }
                          })();
                        }}
                        style={{ display: "flex", flexDirection: "column", gap: 12 }}
                      >
                        <div className="form-group" style={{ marginBottom: 0 }}>
                          <label className="form-label">Discord Account</label>
                          <select
                            className="select"
                            value={notifyAccId}
                            onChange={(e) => handleSelectNotifyAccount(e.target.value)}
                          >
                            {accounts.map((acc) => (
                              <option key={acc.id} value={acc.id}>
                                {acc.username}
                                {parseStoredNotifyUrl(String((acc as any).dmWebhookUrl || "")).enabled
                                  ? " — Notifying"
                                  : ""}
                              </option>
                            ))}
                          </select>
                          <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                            Settings below apply only to the selected Discord account.
                          </span>
                        </div>

                        <div className="form-group" style={{ marginBottom: 0 }}>
                          <label className="form-label">Discord Webhook URL</label>
                          <input
                            type="url"
                            className="input mono"
                            placeholder="https://discord.com/api/webhooks/..."
                            value={notifyUrl}
                            onChange={(e) => setNotifyUrl(e.target.value)}
                          />
                          <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                            Channel settings → Integrations → Webhooks → Copy URL. Turning the switch off keeps the URL saved.
                          </span>
                        </div>

                        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px 18px" }}>
                          <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                            <input
                              type="radio"
                              name="notifyMode"
                              checked={notifyMode === "all"}
                              onChange={() => setNotifyMode("all")}
                            />
                            <span>Notify all DMs</span>
                          </label>
                          <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                            <input
                              type="radio"
                              name="notifyMode"
                              checked={notifyMode === "new_user"}
                              onChange={() => setNotifyMode("new_user")}
                            />
                            <span>New User Notify</span>
                          </label>
                          <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                            <input
                              type="radio"
                              name="notifyMode"
                              checked={notifyMode === "whitelist"}
                              onChange={() => setNotifyMode("whitelist")}
                            />
                            <span>Whitelist words</span>
                          </label>
                        </div>
                        <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                          {notifyMode === "new_user"
                            ? "One notification the first time someone new DMs this account."
                            : notifyMode === "whitelist"
                              ? "Only notify when the DM contains one of your words/phrases."
                              : "Every incoming 1-on-1 DM is forwarded to the webhook."}
                        </span>

                        {notifyMode === "whitelist" && (
                          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                            {notifyWhitelist.map((w, idx) => (
                              <div key={idx} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                                <input
                                  className="input"
                                  placeholder={`Word / phrase ${idx + 1}`}
                                  value={w}
                                  onFocus={() => { notifyFormDirtyRef.current = true; }}
                                  onChange={(e) => {
                                    markNotifyTyping();
                                    const next = [...notifyWhitelist];
                                    next[idx] = e.target.value;
                                    setNotifyWhitelist(next);
                                  }}
                                />
                                <button
                                  type="button"
                                  title="Remove word"
                                  aria-label="Remove word"
                                  onClick={() => {
                                    markNotifyTyping();
                                    setNotifyWhitelist((prev) => {
                                      const next = prev.filter((_, i) => i !== idx);
                                      return next.length ? next : [""];
                                    });
                                  }}
                                  style={{
                                    padding: "8px 10px",
                                    flexShrink: 0,
                                    borderRadius: 8,
                                    border: "1px solid rgba(239,68,68,0.45)",
                                    background: "rgba(239,68,68,0.12)",
                                    color: "#f87171",
                                    cursor: "pointer",
                                    display: "inline-flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                  }}
                                >
                                  <Trash2 size={14} color="#f87171" />
                                </button>
                              </div>
                            ))}
                            {notifyWhitelist.length < 12 && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => setNotifyWhitelist((prev) => [...prev, ""])}
                              >
                                + Add word
                              </button>
                            )}
                          </div>
                        )}

                        <div style={{ display: "flex", flexDirection: "column", gap: 8, paddingTop: 4 }}>
                          <button
                            type="button"
                            onClick={() => setNotifyPingOpen((o) => !o)}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 10,
                              padding: "10px 12px",
                              borderRadius: 10,
                              border: "1px solid rgba(255,255,255,0.08)",
                              background: "rgba(255,255,255,0.03)",
                              color: "var(--text-primary)",
                              cursor: "pointer",
                              textAlign: "left",
                              width: "100%",
                            }}
                          >
                            <span style={{ fontSize: 13, fontWeight: 600 }}>
                              Ping on notify
                              <span style={{ fontWeight: 400, color: "var(--text-muted)", marginLeft: 8 }}>
                                {[
                                  notifyPingEveryone ? "@everyone" : "",
                                  notifyPingHere ? "@here" : "",
                                  notifyPingUserId ? `@user ${notifyPingUserId}` : "",
                                  notifyPingRoleId ? `@role ${notifyPingRoleId}` : "",
                                ]
                                  .filter(Boolean)
                                  .join(" · ") || "off"}
                              </span>
                            </span>
                            <ChevronDown
                              size={16}
                              style={{
                                transform: notifyPingOpen ? "rotate(180deg)" : "none",
                                transition: "transform .15s",
                                flexShrink: 0,
                                opacity: 0.7,
                              }}
                            />
                          </button>
                          {notifyPingOpen && (
                            <div
                              style={{
                                display: "flex",
                                flexDirection: "column",
                                gap: 10,
                                padding: "12px 14px",
                                borderRadius: 10,
                                border: "1px solid rgba(255,255,255,0.08)",
                                background: "rgba(0,0,0,0.2)",
                              }}
                            >
                              <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                                <input
                                  type="checkbox"
                                  checked={notifyPingEveryone}
                                  onChange={(e) => {
                                    markNotifyTyping();
                                    setNotifyPingEveryone(e.target.checked);
                                  }}
                                />
                                <span>@everyone</span>
                              </label>
                              <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                                <input
                                  type="checkbox"
                                  checked={notifyPingHere}
                                  onChange={(e) => {
                                    markNotifyTyping();
                                    setNotifyPingHere(e.target.checked);
                                  }}
                                />
                                <span>@here</span>
                              </label>
                              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                                <span style={{ fontSize: 13 }}>@user (user id)</span>
                                <input
                                  className="input mono"
                                  placeholder="Discord user ID"
                                  value={notifyPingUserId}
                                  onFocus={() => {
                                    notifyFormDirtyRef.current = true;
                                  }}
                                  onChange={(e) => {
                                    markNotifyTyping();
                                    setNotifyPingUserId(e.target.value.replace(/\D/g, "").slice(0, 32));
                                  }}
                                />
                              </div>
                              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                                <span style={{ fontSize: 13 }}>@role (role id)</span>
                                <input
                                  className="input mono"
                                  placeholder="Discord role ID"
                                  value={notifyPingRoleId}
                                  onFocus={() => {
                                    notifyFormDirtyRef.current = true;
                                  }}
                                  onChange={(e) => {
                                    markNotifyTyping();
                                    setNotifyPingRoleId(e.target.value.replace(/\D/g, "").slice(0, 32));
                                  }}
                                />
                              </div>
                              <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                                Turn on any combination. Empty user/role id means that ping is off. Channel must allow the mentions.
                              </span>
                            </div>
                          )}
                        </div>

                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                          <span style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                            {notifyEnabled ? "Notifier is ON for this account" : "Notifier is OFF — use the switch in the header"}
                          </span>
                          <button type="submit" className="btn btn-primary btn-sm" disabled={notifySaving}>
                            {notifySaving ? "Saving…" : "Save Notifier"}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                </div>
              </div>
            </section>


            


            <section className="card anim-fade-up" data-tour="auto-responder-copy" style={{ padding: 0, overflow: "hidden" }}>
              <div style={{ display: "flex", alignItems: "center" }}>
              <button
                type="button"
                className="accordion-trigger"
                onClick={() => setAutoResponderCopyOpen((o) => !o)}
                aria-expanded={autoResponderCopyOpen}
                style={{ padding: "18px 12px 18px 20px", flex: 1, minWidth: 0, width: "auto", textAlign: "left" }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, width: "100%" }}>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <Reply size={18} color="#fbbf24" />
                      <h2 className="card-title" style={{ margin: 0 }}>
                        DM Auto-Responder
                      </h2>
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          fontSize: 10.5,
                          fontWeight: 700,
                          padding: "2px 8px",
                          borderRadius: 999,
                          background: "rgba(245, 158, 11, 0.16)",
                          color: "#fbbf24",
                          border: "1px solid rgba(245, 158, 11, 0.35)",
                        }}
                      >
                        <Crown size={11} />
                        FREE
                      </span>
                      {isPremium && autoEnabled && (
                        <span className="status-dot status-active" style={{ fontSize: 11 }}>
                          <span className="live-dot" /> Active
                        </span>
                      )}
                    </div>
                    <p className="card-subtitle" style={{ margin: "4px 0 0", fontWeight: 400 }}>
                      Automatically reply to incoming Direct Messages after a natural typing delay.
                    </p>
                  </div>
                  <ChevronDown size={18} className={`accordion-chevron ${autoResponderCopyOpen ? "open" : ""}`} style={{ color: "var(--text-secondary)", flexShrink: 0 }} />
                </div>
              </button>
              <label
                title={accounts.length === 0 ? "Connect a Discord account first" : autoEnabled ? "Turn DM Auto-Responder off" : "Turn DM Auto-Responder on"}
                style={{ display: "flex", alignItems: "center", gap: 8, padding: "0 20px 0 4px", cursor: accounts.length === 0 ? "not-allowed" : "pointer", flexShrink: 0, opacity: accounts.length === 0 ? 0.5 : 1 }}
              >
                <span style={{ fontSize: 11.5, fontWeight: 700, color: autoEnabled ? "#4ade80" : "var(--text-secondary)" }}>
                  {autoEnabled ? "ON" : "OFF"}
                </span>
                <span className="switch">
                  <input
                    type="checkbox"
                    checked={autoEnabled}
                    disabled={autoSaving || accounts.length === 0}
                    onChange={(e) => void handleToggleAutoReply(e.target.checked)}
                    aria-label="DM Auto-Responder on/off"
                  />
                  <span className="slider" />
                </span>
              </label>
              </div>

              <div className={`accordion-collapse ${autoResponderCopyOpen ? "open" : ""}`}>
                <div className="accordion-collapse-inner">
                  <div style={{ padding: "16px 20px 20px", borderTop: "1px solid rgba(255, 255, 255, 0.06)" }}>
                    {isPremium ? (
                      accounts.length === 0 ? (
                        <div className="empty-box">
                          Connect a Discord account above first to enable DM Auto-Responder.
                        </div>
                      ) : (
                        <form onSubmit={handleSaveAutoReply} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                          <div className="form-row">
                            <div className="form-group" style={{ marginBottom: 0 }}>
                              <label className="form-label">Discord Account</label>
                              <select
                                className="select"
                                value={autoAccId}
                                onChange={(e) => handleSelectAutoAccount(e.target.value)}
                              >
                                {accounts.map((acc) => (
                                  <option key={acc.id} value={acc.id}>
                                    {acc.username}
                                    {acc.autoReplyEnabled ? " — Active" : ""}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                          <div className="form-group" style={{ marginBottom: 0 }}>
                            <label className="form-label">Reply message</label>
                            <textarea
                              className="textarea"
                              rows={3}
                              value={autoMsg}
                              onFocus={() => { autoFormDirtyRef.current = true; }}
                              onChange={(e) => { markAutoTyping(); setAutoMsg(e.target.value); }}
                              required={autoEnabled}
                              placeholder="Thanks for the DM — I'll get back to you soon."
                            />
                          </div>

                          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px 18px" }}>
                            <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, whiteSpace: "nowrap" }}>
                              <input
                                type="checkbox"
                                checked={autoMode === "new_user"}
                                onChange={(e) => {
                                  const m = e.target.checked ? "new_user" : "all";
                                  void enforceExclusiveMode("auto", m);
                                  void applyModeChange({ mode: m, replyOnce: false });
                                }}
                              />
                              <span>Reply Only New User</span>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                style={{ padding: "2px 8px", fontSize: 11 }}
                                onClick={() =>
                                  setInfoTip(
                                    "Reply Only New User: only replies if you have never sent a DM to that person before (checks Discord history + local log). Cannot be combined with Reply Once or Whitelist.",
                                  )
                                }
                              >
                                i
                              </button>
                            </label>
                            <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, whiteSpace: "nowrap" }}>
                              <input
                                type="checkbox"
                                checked={autoReplyOnce}
                                onChange={(e) => {
                                  void applyModeChange({
                                    mode: "all",
                                    replyOnce: e.target.checked,
                                  });
                                }}
                              />
                              <span>Reply Once</span>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                style={{ padding: "2px 8px", fontSize: 11 }}
                                onClick={() =>
                                  setInfoTip(
                                    "Reply Once: each person gets at most one reply while the responder is running. Resets when you turn auto-reply off/on. Cannot be combined with Reply Only New User or Whitelist.",
                                  )
                                }
                              >
                                i
                              </button>
                            </label>
                            <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, whiteSpace: "nowrap" }}>
                              <input
                                type="checkbox"
                                checked={autoMode === "whitelist"}
                                onChange={(e) => {
                                  const m = e.target.checked ? "whitelist" : "all";
                                  void enforceExclusiveMode("auto", m);
                                  void applyModeChange({ mode: m, replyOnce: false });
                                }}
                              />
                              <span>Set Whitelist</span>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                style={{ padding: "2px 8px", fontSize: 11 }}
                                onClick={() =>
                                  setInfoTip(
                                    "Whitelist: only replies when the incoming DM matches one of your words/phrases. Cannot be combined with Reply Only New User or Reply Once.",
                                  )
                                }
                              >
                                i
                              </button>
                            </label>
                          </div>

                          {autoMode === "whitelist" && (
                            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                              <label className="form-label">Whitelist words / phrases</label>
                              {autoWhitelist.map((w, idx) => (
                                <div key={idx} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                                  <input
                                    className="input"
                                    placeholder={`Word / phrase ${idx + 1}`}
                                    value={w}
                                    onFocus={() => { autoFormDirtyRef.current = true; }}
                                    onChange={(e) => {
                                      markAutoTyping();
                                      const next = [...autoWhitelist];
                                      next[idx] = e.target.value;
                                      setAutoWhitelist(next);
                                    }}
                                  />
                                  <button
                                    type="button"
                                    title="Remove word"
                                    aria-label="Remove word"
                                    onClick={() => {
                                      markAutoTyping();
                                      setAutoWhitelist((prev) => {
                                        const next = prev.filter((_, i) => i !== idx);
                                        return next.length ? next : [""];
                                      });
                                    }}
                                    style={{
                                      padding: "8px 10px",
                                      flexShrink: 0,
                                      borderRadius: 8,
                                      border: "1px solid rgba(239,68,68,0.45)",
                                      background: "rgba(239,68,68,0.12)",
                                      color: "#f87171",
                                      cursor: "pointer",
                                      display: "inline-flex",
                                      alignItems: "center",
                                      justifyContent: "center",
                                    }}
                                  >
                                    <Trash2 size={14} color="#f87171" />
                                  </button>
                                </div>
                              ))}
                              {autoWhitelist.length < 12 && (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  style={{ alignSelf: "flex-start" }}
                                  onClick={() => setAutoWhitelist((prev) => [...prev, ""])}
                                >
                                  Add word
                                </button>
                              )}
                              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                                <input
                                  type="checkbox"
                                  checked={autoFirstOnly}
                                  onChange={(e) => setAutoFirstOnly(e.target.checked)}
                                />
                                <span>First Reply Only</span>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  style={{ padding: "2px 8px", fontSize: 11 }}
                                  onClick={() =>
                                    setInfoTip(
                                      "First Reply Only: when whitelist matches, reply once per user and never again for that user.",
                                    )
                                  }
                                >
                                  i
                                </button>
                              </label>
                            </div>
                          )}

                          {infoTip && (
                            <div
                              style={{
                                padding: "10px 12px",
                                borderRadius: 8,
                                background: "rgba(99,102,241,0.12)",
                                border: "1px solid rgba(99,102,241,0.35)",
                                fontSize: 12,
                                color: "var(--text-secondary)",
                                display: "flex",
                                justifyContent: "space-between",
                                gap: 10,
                              }}
                            >
                              <span>{infoTip}</span>
                              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setInfoTip(null)}>
                                Close
                              </button>
                            </div>
                          )}



                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                            <span style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                              {autoLiveText || (autoEnabled ? "DM Auto-Responder is ON" : "DM Auto-Responder is OFF — use the switch in the card header")}
                            </span>
                            <button type="submit" className="btn btn-primary btn-sm" disabled={autoSaving}>
                              {autoSaving ? "Saving…" : "Save Auto-Responder"}
                            </button>
                          </div>
                        </form>
                      )
                    ) : (
                      <div className="empty-box" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", textAlign: "left" }}>
                        <span>DM Auto-Responder is available on the free account. Configure it after connecting an account.</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </section>

            
          </>
        ) : tab === "logs" ? (
          <section className="card anim-fade-up">
            <div className="card-header">
              <div>
                <h2 className="card-title">{tr(lang, "activityLogs")}</h2>
                <p className="card-subtitle">
                  Real-time delivery history, rate-limit backoffs, and channel statuses.
                </p>
              </div>
              {logs.length > 0 && (
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  disabled={busyId === "clear-logs"}
                  onClick={() => void handleClearLogs()}
                >
                  <Trash2 size={13} />
                  Clear Logs
                </button>
              )}
            </div>
            {logs.length === 0 ? (
              <div className="empty-box">{tr(lang, "noLogs")}</div>
            ) : (
              <div className="log-list" style={{ maxHeight: 520 }}>
                {logs.map((l) => (
                  <div key={l.id} className="log-row">
                    <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                      <span
                        className={`status-dot ${
                          l.status === "sent"
                            ? "status-active"
                            : l.status === "rate_limited"
                              ? "status-paused"
                              : "status-error"
                        }`}
                      >
                        {l.status}
                      </span>
                      <span style={{ fontWeight: 600 }}>{l.campaignName}</span>
                      <span className="mono" style={{ color: "var(--text-muted)" }}>
                        #{l.channelId}
                      </span>
                      <span style={{ color: "var(--text-secondary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {l.detail}
                      </span>
                    </div>
                    <span className="mono" style={{ color: "var(--text-muted)", flexShrink: 0 }}>
                      {new Date(l.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        ) : (
          <section className="card anim-fade-up">
            <h2 className="card-title" style={{ marginBottom: 8 }}>
              Account Protection Status
            </h2>
            <p className="card-subtitle" style={{ marginBottom: 18 }}>
              Live safeguards protecting your {accounts.length} connected account(s) and{" "}
              {campaigns.length} campaign(s).
            </p>
            <div style={{ display: "grid", gap: 12 }}>
              {[
                {
                  title: "Encrypted Token Storage",
                  desc: "Discord tokens are encrypted with AES-256-GCM before storage and never exposed in full.",
                },
                {
                  title: "Per-Account Spacing Gate",
                  desc: "Prevents overlapping campaigns on the same account from colliding.",
                },
                {
                  title: "Automatic Cooldown & Rate-Limit Backoff",
                  desc: "Pauses cleanly when Discord requests a cooldown and resumes automatically.",
                },
                {
                  title: "Challenge & Error Circuit Breaker",
                  desc: "Automatically pauses a campaign if your account receives a captcha or 401.",
                },
              ].map((item) => (
                <div key={item.title} className="account-item">
                  <div>
                    <div className="account-name">{item.title}</div>
                    <div className="account-sub" style={{ whiteSpace: "normal" }}>
                      {item.desc}
                    </div>
                  </div>
                  <span className="status-dot status-active">Active</span>
                </div>
              ))}
            </div>
          </section>
        )}
        </>
        )}
      </main>

      <SiteFooter
        extraLinks={
          <>
            <Link to="/" style={{ color: "var(--text-secondary)", textDecoration: "none" }}>Home</Link>
            <Link to="/quests" style={{ color: "var(--text-secondary)", textDecoration: "none" }}>Quest Completer</Link>
            {user?.role === "admin" && <Link to="/admin" style={{ color: "var(--text-secondary)", textDecoration: "none" }}>Admin</Link>}
          </>
        }
        afterCopyright={
          <div style={{ display: "flex", justifyContent: "center", gap: 14, flexWrap: "wrap" }}>
            {LANGUAGES.map((l) => (
              <button
                key={l.code}
                type="button"
                onClick={() => void handleLanguageChange(l.code)}
                style={{
                  background: "none",
                  border: "none",
                  cursor: "pointer",
                  fontSize: 12,
                  color: lang === l.code ? "#818cf8" : "var(--text-muted)",
                  fontWeight: lang === l.code ? 600 : 400,
                }}
              >
                {l.label}
              </button>
            ))}
          </div>
        }
      />

      {addAccountOpen && (
        <AddAccountModal
          onClose={() => setAddAccountOpen(false)}
          onAdded={() => {
            void refresh();
            showToast("Discord account connected");
          }}
        />
      )}

      {(createCampaignOpen || editingCampaign) && (
        <CampaignModal
          accounts={accounts}
          initialCampaign={editingCampaign}
          onClose={() => {
            setCreateCampaignOpen(false);
            setEditingCampaign(null);
          }}
          onSaved={() => {
            void refresh();
            showToast(editingCampaign ? "Campaign updated" : "Campaign created & started");
          }}
        />
      )}



      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title ?? "Confirm"}
        message={confirmState?.message ?? ""}
        confirmLabel={confirmState?.confirmLabel ?? "Confirm"}
        onConfirm={() => confirmState?.onConfirm()}
        onCancel={() => setConfirmState(null)}
      />

      <OnboardingTour
        open={tourOpen && tab === "dashboard" && !initialLoading}
        onClose={() => setTutorialVisible(false)}
      />
    </div>
  );
}