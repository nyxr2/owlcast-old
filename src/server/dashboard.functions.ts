import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { LiveQuestItem, QuestListResult } from "@/lib/quest-types";
import type {
  ActivityLogItem,
  CampaignItem,
  DashboardData,
  DiscordAccountItem,
  OwlUser,
} from "@/lib/owlcast-types";
import { computeNextRunIso, defaultAvatarDataUri, expandSpintax, maskToken } from "@/lib/spintax";

const VALID_LANGUAGES = new Set(["en", "de", "es", "fr", "pt-BR", "sv", "ru", "ar"]);

interface CampaignPayload {
  name: string;
  accountId: string;
  deliveryMode?: string;
  contentMode: "rotation" | "sequence";
  messages: string[];
  delayValue: number;
  delayUnit: "seconds" | "minutes" | "hours";
  jitterPercent: number;
  typingSimulation: boolean;
  autoPauseOnError: boolean;
  dailyWindowEnabled: boolean;
  windowStart: string;
  windowEnd: string;
  targetChannels: string[];
  dmWebhookUrl?: string;
  startImmediately?: boolean;
}

function validateCampaignInput(input: CampaignPayload): CampaignPayload {
  const name = String(input.name ?? "").trim().slice(0, 120);
  const accountId = String(input.accountId ?? "").trim();
  const contentMode = input.contentMode === "sequence" ? "sequence" : "rotation";
  const messages = (Array.isArray(input.messages) ? input.messages : [])
    .map((m) => String(m ?? "").slice(0, 2000))
    .filter((m) => m.trim().length > 0)
    .slice(0, 10);
  const delayUnit =
    input.delayUnit === "seconds" || input.delayUnit === "hours" ? input.delayUnit : "minutes";
  const minDelay = delayUnit === "seconds" ? 1 : 1;
  const delayValue = Math.max(minDelay, Math.min(10_000, Math.round(Number(input.delayValue) || minDelay)));
  const jitterPercent = Math.max(0, Math.min(50, Math.round(Number(input.jitterPercent) || 0)));
  const targetChannels = (Array.isArray(input.targetChannels) ? input.targetChannels : [])
    .map((c) => String(c ?? "").trim())
    .filter((c) => /^\d{15,22}$/.test(c))
    .slice(0, 10);
  const dmWebhookUrl = String(input.dmWebhookUrl ?? "").trim();

  if (!name) throw new Error("Campaign name is required.");
  if (!accountId) throw new Error("Please select a Discord account.");
  if (messages.length === 0) throw new Error("At least one message is required.");
  if (targetChannels.length === 0) {
    throw new Error("Enter at least one valid numeric Discord Channel ID (15-22 digits).");
  }
  if (
    dmWebhookUrl &&
    !/^https:\/\/(discord|canary\.discord|ptb\.discord|discordapp)\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+/.test(
      dmWebhookUrl,
    )
  ) {
    throw new Error("Webhook URL must be a valid Discord webhook URL.");
  }

  return {
    name,
    accountId,
    deliveryMode: "message",
    contentMode,
    messages,
    delayValue,
    delayUnit,
    jitterPercent,
    typingSimulation: Boolean(input.typingSimulation),
    autoPauseOnError: Boolean(input.autoPauseOnError),
    dailyWindowEnabled: Boolean(input.dailyWindowEnabled),
    windowStart: String(input.windowStart || "09:00").slice(0, 5),
    windowEnd: String(input.windowEnd || "22:00").slice(0, 5),
    targetChannels,
    dmWebhookUrl,
    startImmediately: input.startImmediately ?? true,
  };
}

async function fetchDiscordProfile(token: string): Promise<{
  id: string;
  username: string;
  globalName: string;
  avatarUrl: string;
}> {
  // A stalled request used to hang "add account" / verify indefinitely.
  const res = await fetch("https://discord.com/api/v10/users/@me", {
    headers: {
      Authorization: token,
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    },
    signal: AbortSignal.timeout(10_000),
  }).catch((e: unknown) => {
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) {
      throw new Error("Discord did not answer within 10 seconds. Try again.");
    }
    throw e;
  });
  if (!res.ok) {
    if (res.status === 401) {
      throw new Error("Invalid or expired Discord token (401 Unauthorized).");
    }
    if (res.status === 429) {
      throw new Error("Discord rate limited verification. Please wait a moment and try again.");
    }
    throw new Error(`Discord token check failed (${res.status}).`);
  }
  const json = (await res.json()) as {
    id?: string;
    username?: string;
    global_name?: string | null;
    avatar?: string | null;
  };
  const id = String(json.id ?? "");
  const username = String(json.username ?? "discord_user");
  const globalName = String(json.global_name || username);
  const avatarUrl =
    id && json.avatar
      ? `https://cdn.discordapp.com/avatars/${id}/${json.avatar}.png?size=128`
      : defaultAvatarDataUri(username);
  return { id, username, globalName, avatarUrl };
}

export const getMeFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ user: OwlUser }> => {
    const { supabase, userId } = context;
    const [{ data: profile, error }, { data: isAdmin }] = await Promise.all([
      supabase.from("profiles").select("*").eq("id", userId).single(),
      supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
    ]);

    if (error || !profile) {
      throw new Error("Profile not found.");
    }

    const today = new Date().toISOString().slice(0, 10);
    const dailySent = profile.daily_sent_date === today ? profile.daily_sent : 0;

    return {
      user: {
        id: profile.id,
        email: profile.email,
        name: profile.name || profile.email.split("@")[0] || "Member",
        avatar: profile.avatar || defaultAvatarDataUri(profile.name || profile.email),
        role: isAdmin ? "admin" : "user",
        plan: isAdmin ? "ADMIN" : profile.plan,
        language: profile.language || "en",
        dailyLimit: profile.daily_limit,
        dailySent,
        boundIp: profile.bound_ip,
        expiresAt: profile.expires_at,
        revoked: profile.revoked,
      },
    };
  });

export const updatePreferencesFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { language: string }) => {
    const lang = String(input.language ?? "en");
    if (!VALID_LANGUAGES.has(lang)) throw new Error("Unsupported language.");
    return { language: lang };
  })
  .handler(async ({ data, context }): Promise<{ language: string }> => {
    const { error } = await context.supabase
      .from("profiles")
      .update({ language: data.language })
      .eq("id", context.userId);
    if (error) throw new Error(error.message);
    return { language: data.language };
  });

export const getDashboardFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<DashboardData> => {
    const { supabase, userId } = context;

    const [profileRes, roleRes, accountsRes, campaignsRes, logsRes] = await Promise.all([
      supabase.from("profiles").select("*").eq("id", userId).single(),
      supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
      supabase
        .from("discord_accounts")
        .select(
          "id, discord_user_id, username, global_name, avatar_url, token_masked, status, auto_reply_enabled, auto_reply_message, auto_reply_cooldown_min, auto_reply_mode, auto_reply_whitelist, auto_reply_first_only, auto_reply_once, dm_webhook_url, notify_only, notify_mode, notify_whitelist, notify_ping, notify_ping_role_id, notify_ping_everyone, notify_ping_here, notify_ping_user_id, notify_ping, notify_ping_role_id",
        )
        .eq("user_id", userId)
        .order("created_at", { ascending: false }),
      supabase
        .from("campaigns")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false }),
      supabase
        .from("activity_logs")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(80),
    ]);

    if (profileRes.error || !profileRes.data) {
      throw new Error("Unauthorized: Profile unavailable.");
    }
    const profile = profileRes.data;
    const isAdmin = Boolean(roleRes.data);


    const today = new Date().toISOString().slice(0, 10);
    const dailySent = profile.daily_sent_date === today ? profile.daily_sent : 0;

    const accounts: DiscordAccountItem[] = (accountsRes.data ?? []).map((a) => ({
      id: a.id,
      discordUserId: a.discord_user_id,
      username: a.username,
      globalName: a.global_name || a.username,
      avatarUrl: a.avatar_url || defaultAvatarDataUri(a.username),
      token: a.token_masked,
      status: a.status as DiscordAccountItem["status"],
      autoReplyEnabled: Boolean(a.auto_reply_enabled),
      autoReplyMessage: a.auto_reply_message,
      autoReplyCooldownMin: a.auto_reply_cooldown_min,
      autoReplyMode: (a.auto_reply_mode === "new_user" || a.auto_reply_mode === "whitelist" ? a.auto_reply_mode : "all") as DiscordAccountItem["autoReplyMode"],
      autoReplyWhitelist: Array.isArray(a.auto_reply_whitelist)
        ? a.auto_reply_whitelist
        : (() => { try { return JSON.parse(a.auto_reply_whitelist || "[]"); } catch { return []; } })(),
      autoReplyFirstOnly: Boolean(a.auto_reply_first_only),
      autoReplyOnce: Boolean(a.auto_reply_once),
      dmWebhookUrl: String(a.dm_webhook_url ?? ""),
      notifyOnly: Boolean(a.notify_only),
      notifyPing: String(a.notify_ping ?? "none"),
      notifyPingRoleId: String(a.notify_ping_role_id ?? ""),
      notifyPingEveryone: Boolean(a.notify_ping_everyone),
      notifyPingHere: Boolean(a.notify_ping_here),
      notifyPingUserId: String(a.notify_ping_user_id ?? ""),
      notifyMode: (a.notify_mode === "new_user" || a.notify_mode === "whitelist" ? a.notify_mode : "all"),
      notifyPing: String(a.notify_ping ?? "none"),
      notifyPingRoleId: String(a.notify_ping_role_id ?? ""),
      notifyWhitelist: Array.isArray(a.notify_whitelist)
        ? a.notify_whitelist
        : (() => { try { return JSON.parse(a.notify_whitelist || "[]"); } catch { return []; } })(),
    }));

    const accountMap = new Map(accounts.map((a) => [a.id, a]));

    const campaigns: CampaignItem[] = (campaignsRes.data ?? []).map((c) => {
      const acc = accountMap.get(c.account_id);
      const item: CampaignItem = {
        id: c.id,
        accountId: c.account_id,
        name: c.name,
        deliveryMode: c.delivery_mode,
        contentMode: c.content_mode === "sequence" ? "sequence" : "rotation",
        messages: c.messages ?? [],
        delayValue: c.delay_value,
        delayUnit:
          c.delay_unit === "seconds" || c.delay_unit === "hours" ? c.delay_unit : "minutes",
        jitterPercent: c.jitter_percent,
        typingSimulation: c.typing_simulation,
        autoPauseOnError: c.auto_pause_on_error,
        dailyWindowEnabled: c.daily_window_enabled,
        windowStart: c.window_start,
        windowEnd: c.window_end,
        targetChannels: c.target_channels ?? [],
        dmWebhookUrl: c.dm_webhook_url,
        status: c.status as CampaignItem["status"],
        sentCount: c.sent_count,
        failedCount: c.failed_count,
        lastError: c.last_error,
        nextRunAt: c.next_run_at,
      };
      if (acc) {
        item.accountUsername = acc.username;
        item.autoReplyEnabled = acc.autoReplyEnabled;
      }
      return item;
    });

    const logs: ActivityLogItem[] = (logsRes.data ?? []).map((l) => ({
      id: l.id,
      campaignId: l.campaign_id,
      campaignName: l.campaign_name,
      accountUsername: l.account_username,
      channelId: l.channel_id,
      status: l.status as ActivityLogItem["status"],
      detail: l.detail,
      timestamp: l.created_at,
    }));

    const totalSent = campaigns.reduce((sum, c) => sum + (c.sentCount || 0), 0);

    const user: OwlUser = {
      id: profile.id,
      email: profile.email,
      name: profile.name || profile.email.split("@")[0] || "Member",
      avatar: profile.avatar || defaultAvatarDataUri(profile.name || profile.email),
      role: isAdmin ? "admin" : "user",
      plan: isAdmin ? "ADMIN" : profile.plan,
      language: profile.language || "en",
      dailyLimit: profile.daily_limit,
      dailySent,
      boundIp: profile.bound_ip,
      expiresAt: profile.expires_at,
      revoked: profile.revoked,
    };

    return {
      user,
      accounts,
      campaigns,
      logs,
      totalSent,
      dailySent,
      dailyLimit: profile.daily_limit,
    };
  });

export const addAccountFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { token: string }) => {
    const token = String(input.token ?? "").trim().replace(/^["']|["']$/g, "");
    if (token.length < 20) throw new Error("Please paste a valid Discord authorization token.");
    return { token };
  })
  .handler(async ({ data, context }): Promise<{ account: DiscordAccountItem }> => {
    const { encryptVaultValue } = await import("@/lib/vault.server");
    const discord = await fetchDiscordProfile(data.token);
    const tokenEncrypted = await encryptVaultValue(data.token);
    const tokenMasked = maskToken(data.token);

    const { data: row, error } = await context.supabase
      .from("discord_accounts")
      .insert({
        user_id: context.userId,
        discord_user_id: discord.id,
        username: discord.username,
        global_name: discord.globalName,
        avatar_url: discord.avatarUrl,
        token_encrypted: tokenEncrypted,
        token_masked: tokenMasked,
        status: "active",
      })
      .select(
        "id, discord_user_id, username, global_name, avatar_url, token_masked, status, auto_reply_enabled, auto_reply_message, auto_reply_cooldown_min, auto_reply_mode, auto_reply_whitelist, auto_reply_first_only, auto_reply_once, dm_webhook_url, notify_only, notify_mode, notify_whitelist, notify_ping, notify_ping_role_id, notify_ping_everyone, notify_ping_here, notify_ping_user_id, notify_ping, notify_ping_role_id",
      )
      .single();

    if (error || !row) throw new Error(error?.message || "Failed to save Discord account.");

    return {
      account: {
        id: row.id,
        discordUserId: row.discord_user_id,
        username: row.username,
        globalName: row.global_name || row.username,
        avatarUrl: row.avatar_url || defaultAvatarDataUri(row.username),
        token: row.token_masked,
        status: row.status as DiscordAccountItem["status"],
        autoReplyEnabled: Boolean(row.auto_reply_enabled),
        autoReplyMessage: row.auto_reply_message,
        autoReplyCooldownMin: row.auto_reply_cooldown_min,
        autoReplyMode: (row.auto_reply_mode === "new_user" || row.auto_reply_mode === "whitelist" ? row.auto_reply_mode : "all") as DiscordAccountItem["autoReplyMode"],
        autoReplyWhitelist: Array.isArray(row.auto_reply_whitelist)
          ? row.auto_reply_whitelist
          : (() => { try { return JSON.parse(row.auto_reply_whitelist || "[]"); } catch { return []; } })(),
        autoReplyFirstOnly: Boolean(row.auto_reply_first_only),
        autoReplyOnce: Boolean(row.auto_reply_once),
        dmWebhookUrl: String(row.dm_webhook_url ?? ""),
        notifyOnly: Boolean(row.notify_only),
        notifyPing: String(row.notify_ping ?? "none"),
        notifyPingRoleId: String(row.notify_ping_role_id ?? ""),
        notifyPingEveryone: Boolean(row.notify_ping_everyone),
        notifyPingHere: Boolean(row.notify_ping_here),
        notifyPingUserId: String(row.notify_ping_user_id ?? ""),
        notifyMode: (row.notify_mode === "new_user" || row.notify_mode === "whitelist" ? row.notify_mode : "all"),
        notifyPing: String(row.notify_ping ?? "none"),
        notifyPingRoleId: String(row.notify_ping_role_id ?? ""),
        notifyWhitelist: Array.isArray(row.notify_whitelist)
          ? row.notify_whitelist
          : (() => { try { return JSON.parse(row.notify_whitelist || "[]"); } catch { return []; } })(),
      },
    };
  });

export const verifyAccountFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { accountId: string }) => ({
    accountId: String(input.accountId ?? "").trim(),
  }))
  .handler(async ({ data, context }): Promise<{ ok: boolean; error?: string }> => {
    const { decryptVaultValue } = await import("@/lib/vault.server");
    const { data: acc, error } = await context.supabase
      .from("discord_accounts")
      .select("id, token_encrypted")
      .eq("id", data.accountId)
      .eq("user_id", context.userId)
      .single();

    if (error || !acc) throw new Error("Discord account not found.");

    try {
      const rawToken = await decryptVaultValue(acc.token_encrypted);
      const discord = await fetchDiscordProfile(rawToken);
      await context.supabase
        .from("discord_accounts")
        .update({
          username: discord.username,
          global_name: discord.globalName,
          avatar_url: discord.avatarUrl,
          status: "active",
          updated_at: new Date().toISOString(),
        })
        .eq("id", acc.id)
        .eq("user_id", context.userId);
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Token verification failed";
      const nextStatus = msg.includes("429") ? "rate_limited" : "invalid";
      await context.supabase
        .from("discord_accounts")
        .update({ status: nextStatus, updated_at: new Date().toISOString() })
        .eq("id", acc.id)
        .eq("user_id", context.userId);
      return { ok: false, error: msg };
    }
  });

export const updateAccountAutoReplyFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      accountId: string;
      enabled: boolean;
      message: string;
      mode?: "all" | "new_user" | "whitelist";
      whitelist?: string[];
      firstOnly?: boolean;
      replyOnce?: boolean;
    }) => {
      let mode: "all" | "new_user" | "whitelist" = "all";
      if (input.mode === "new_user" || input.mode === "whitelist") mode = input.mode;
      const whitelist = Array.isArray(input.whitelist)
        ? input.whitelist.map((w) => String(w ?? "").trim()).filter(Boolean).slice(0, 30)
        : [];
      let replyOnce = Boolean(input.replyOnce);
      let firstOnly = Boolean(input.firstOnly);
      // Mutual exclusion: replyOnce cannot share with new_user / whitelist
      if (replyOnce && (mode === "new_user" || mode === "whitelist")) {
        replyOnce = false;
      }
      // firstOnly only meaningful with whitelist
      if (mode !== "whitelist") firstOnly = false;
      return {
        accountId: String(input.accountId ?? "").trim(),
        enabled: Boolean(input.enabled),
        message: String(input.message ?? "").trim().slice(0, 1000),
        mode,
        whitelist,
        firstOnly,
        replyOnce,
      };
    },
  )
  .handler(async ({ data, context }): Promise<{ ok: boolean }> => {
    if (data.enabled && !data.message) {
      throw new Error("Please enter an auto-reply message before enabling.");
    }
    if (data.enabled && data.mode === "whitelist" && data.whitelist.length === 0) {
      throw new Error("Add at least one whitelist word/phrase, or turn whitelist off.");
    }

    // Auto-reply is independent of webhook notify. Enabling auto only clears the
    // legacy notify_only flag so runtime no longer blocks replies.
    const patch: Record<string, unknown> = {
      auto_reply_enabled: data.enabled,
      auto_reply_message: data.message,
      auto_reply_mode: data.mode,
      auto_reply_whitelist: data.whitelist,
      auto_reply_first_only: data.firstOnly ? 1 : 0,
      auto_reply_once: data.replyOnce ? 1 : 0,
      updated_at: new Date().toISOString(),
    };
    if (data.enabled) {
      patch.notify_only = 0;
    }
    const { error } = await context.supabase
      .from("discord_accounts")
      .update(patch)
      .eq("id", data.accountId)
      .eq("user_id", context.userId);
    if (error) throw new Error(error.message);
    // Reconcile now instead of waiting for the next poll, so the switch takes effect immediately.
    void import("./dm-responder-engine.server")
      .then((m) => m.requestDmResponderSync())
      .catch(() => {});
    return { ok: true };
  });

export const getDmResponderStatusFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(
    async ({
      context,
    }): Promise<{
      available: boolean;
      reason: string;
      accounts: Record<string, { state: string; lastError: string }>;
    }> => {
      const engine = await import("./dm-responder-engine.server");
      return await engine.dmResponderStatus(context.userId);
    },
  );

export const deleteAccountFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { accountId: string }) => ({
    accountId: String(input.accountId ?? "").trim(),
  }))
  .handler(async ({ data, context }): Promise<{ ok: boolean }> => {
    const { error } = await context.supabase
      .from("discord_accounts")
      .delete()
      .eq("id", data.accountId)
      .eq("user_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const createCampaignFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(validateCampaignInput)
  .handler(async ({ data, context }): Promise<{ id: string }> => {
    const { data: acc } = await context.supabase
      .from("discord_accounts")
      .select("id")
      .eq("id", data.accountId)
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!acc) throw new Error("Selected Discord account not found.");

    const status = data.startImmediately ? "running" : "paused";
    // First cast runs immediately; delay applies between subsequent runs.
    const nextRunAt = status === "running" ? new Date().toISOString() : null;

    const { data: row, error } = await context.supabase
      .from("campaigns")
      .insert({
        user_id: context.userId,
        account_id: data.accountId,
        name: data.name,
        delivery_mode: "message",
        content_mode: data.contentMode,
        messages: data.messages,
        delay_value: data.delayValue,
        delay_unit: data.delayUnit,
        jitter_percent: data.jitterPercent,
        typing_simulation: data.typingSimulation,
        auto_pause_on_error: data.autoPauseOnError,
        daily_window_enabled: data.dailyWindowEnabled,
        window_start: data.windowStart,
        window_end: data.windowEnd,
        target_channels: data.targetChannels,
        dm_webhook_url: data.dmWebhookUrl,
        status,
        next_run_at: nextRunAt,
      })
      .select("id")
      .single();

    if (error || !row) throw new Error(error?.message || "Failed to create campaign.");
    return { id: row.id };
  });

export const editCampaignFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: CampaignPayload & { id: string }) => {
    const id = String(input.id ?? "").trim();
    if (!id) throw new Error("Campaign ID is required.");
    return { ...validateCampaignInput(input), id };
  })
  .handler(async ({ data, context }): Promise<{ id: string }> => {
    const nextRunAt = computeNextRunIso(data.delayValue, data.delayUnit, data.jitterPercent);
    const { error } = await context.supabase
      .from("campaigns")
      .update({
        account_id: data.accountId,
        name: data.name,
        content_mode: data.contentMode,
        messages: data.messages,
        delay_value: data.delayValue,
        delay_unit: data.delayUnit,
        jitter_percent: data.jitterPercent,
        typing_simulation: data.typingSimulation,
        auto_pause_on_error: data.autoPauseOnError,
        daily_window_enabled: data.dailyWindowEnabled,
        window_start: data.windowStart,
        window_end: data.windowEnd,
        target_channels: data.targetChannels,
        dm_webhook_url: data.dmWebhookUrl,
        last_error: "",
        next_run_at: nextRunAt,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.id)
      .eq("user_id", context.userId);

    if (error) throw new Error(error.message);
    return { id: data.id };
  });

export const updateCampaignStatusFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string; status: "running" | "paused" }) => ({
    id: String(input.id ?? "").trim(),
    status: input.status === "running" ? "running" : "paused",
  }))
  .handler(async ({ data, context }): Promise<{ ok: boolean }> => {
    const { data: camp } = await context.supabase
      .from("campaigns")
      .select("delay_value, delay_unit, jitter_percent")
      .eq("id", data.id)
      .eq("user_id", context.userId)
      .single();

    if (!camp) throw new Error("Campaign not found.");

    // On start, schedule first cast immediately so the loop is not stuck at "Casting…".
    // Subsequent runs use delay via runCampaignNowFn.
    const nextRunAt = data.status === "running" ? new Date().toISOString() : null;

    const { error } = await context.supabase
      .from("campaigns")
      .update({
        status: data.status,
        next_run_at: nextRunAt,
        ...(data.status === "running" ? { last_error: "" } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.id)
      .eq("user_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const bulkCampaignStatusFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { status: "running" | "paused" }) => ({
    status: input.status === "running" ? "running" : "paused",
  }))
  .handler(async ({ data, context }): Promise<{ updated: number }> => {
    const { data: rows, error } = await context.supabase
      .from("campaigns")
      .update({
        status: data.status,
        next_run_at: data.status === "running" ? new Date().toISOString() : null,
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", context.userId)
      .select("id");
    if (error) throw new Error(error.message);
    return { updated: rows?.length ?? 0 };
  });

export const deleteCampaignFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => ({ id: String(input.id ?? "").trim() }))
  .handler(async ({ data, context }): Promise<{ ok: boolean }> => {
    const { error } = await context.supabase
      .from("campaigns")
      .delete()
      .eq("id", data.id)
      .eq("user_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const runCampaignNowFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => ({ id: String(input.id ?? "").trim() }))
  .handler(async ({ data, context }): Promise<{ sent: number; failed: number }> => {
    const { executeCampaign } = await import("@/server/campaign-engine.server");
    return executeCampaign(context.supabase, context.userId, data.id);
  });

export const clearLogsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ ok: boolean }> => {
    const { error } = await context.supabase
      .from("activity_logs")
      .delete()
      .eq("user_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export type { LiveQuestItem, QuestListResult, QuestUiStatus } from "@/lib/quest-types";

async function loadAccountToken(context: { supabase: any; userId: string }, accountId: string) {
  const { decryptVaultValue } = await import("@/lib/vault.server");
  const { data: account } = await context.supabase
    .from("discord_accounts")
    .select("id, token_encrypted, username")
    .eq("id", accountId)
    .eq("user_id", context.userId)
    .single();
  if (!account) throw new Error("Discord account not found.");
  const rawToken = await decryptVaultValue(account.token_encrypted);
  if (!rawToken) throw new Error("Unable to decrypt stored Discord token.");
  return { account, token: rawToken };
}

async function assertOwnsAccount(context: { supabase: any; userId: string }, accountId: string) {
  const { data: account } = await context.supabase
    .from("discord_accounts")
    .select("id, username")
    .eq("id", accountId)
    .eq("user_id", context.userId)
    .maybeSingle();
  if (!account) throw new Error("Discord account not found.");
  return account as { id: string; username: string };
}

/**
 * Live view of the quests. Progress comes from Discord (via the server worker's cache) merged with
 * what the background worker has stored. This call never starts or advances anything: opening or
 * refreshing the page only READS the real state.
 */
export const listDiscordQuestsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { accountId: string; force?: boolean }) => ({
    accountId: String(input.accountId ?? "").trim(),
    force: Boolean(input.force),
  }))
  .handler(async ({ data, context }): Promise<QuestListResult> => {
    const { token } = await loadAccountToken(context, data.accountId);
    const engine = await import("@/server/quest-engine.server");
    engine.bootQuestEngine();

    const { data: rows } = await context.supabase
      .from("quest_tasks")
      .select("*")
      .eq("account_id", data.accountId)
      .eq("user_id", context.userId);
    const byId = new Map<string, any>((rows || []).filter((r: any) => r.external_id).map((r: any) => [String(r.external_id), r]));

    let discord: Awaited<ReturnType<typeof engine.fetchQuests>>["quests"] | null = null;
    let discordError: string | null = null;
    try {
      discord = (await engine.fetchQuests(data.accountId, token, data.force ? 2500 : 20000)).quests;
    } catch (e) {
      discordError = e instanceof Error ? e.message : "Could not reach Discord.";
    }

    const nowMs = Date.now();
    const derive = (row: any, completed: boolean, questId: string): LiveQuestItem["status"] => {
      if (completed || row?.status === "completed") return "completed";
      if (row?.status === "running") {
        if (row.retry_until && Date.parse(row.retry_until) > nowMs) return "waiting";
        return engine.isRunnerActive(data.accountId, questId) ? "running" : "stalled";
      }
      if (row?.status === "paused") return "paused";
      return "available";
    };

    const quests: LiveQuestItem[] = [];
    if (discord) {
      for (const dq of discord) {
        const row = byId.get(dq.id);
        const done = !!dq.completedAt;
        if (done) continue; // completed quests are hidden (kept in history only)
        if (dq.expiresAt && Date.parse(dq.expiresAt) <= nowMs) continue; // expired quests are hidden
        const stored = Math.max(0, Number(row?.progress_seconds ?? 0) || 0);
        const progress = done ? dq.targetSeconds : Math.min(dq.targetSeconds, Math.max(dq.progressSeconds, stored));
        quests.push({
          id: dq.id,
          name: dq.name,
          taskName: dq.taskName,
          targetSeconds: dq.targetSeconds,
          progressSeconds: progress,
          applicationId: dq.applicationId,
          expiresAt: dq.expiresAt,
          status: derive(row, done, dq.id),
          enrolled: !!(dq.enrolledAt || row?.enrolled_at),
          lastActivityAt: row?.last_heartbeat_at || null,
          retryUntil: row?.retry_until || null,
          lastError: row?.last_error || "",
          source: "discord",
        });
      }
    } else {
      // Discord unreachable (e.g. rate limited): fall back to the worker's stored, Discord-sourced values.
      for (const [id, row] of byId) {
        const target = Number(row.target_seconds) || 0;
        if (target <= 0 || row.status === "completed" || row.status === "expired") continue;
        quests.push({
          id,
          name: row.name || id,
          taskName: row.task_name || "",
          targetSeconds: target,
          progressSeconds: Math.min(target, Math.max(0, Number(row.progress_seconds) || 0)),
          applicationId: row.application_id || null,
          expiresAt: null,
          status: derive(row, false, id),
          enrolled: !!row.enrolled_at,
          lastActivityAt: row.last_heartbeat_at || null,
          retryUntil: row.retry_until || null,
          lastError: row.last_error || "",
          source: "db",
        });
      }
    }
    return { quests, engine: engine.engineStatus(), discordError, serverTime: new Date().toISOString() };
  });

/** Marks a quest "running". The background worker (server) does the rest, browser or not. */
export const startDiscordQuestFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      accountId: string;
      questId: string;
      questName?: string;
      taskName?: string;
      applicationId?: string | null;
      targetSeconds?: number;
      progressSeconds?: number;
    }) => ({
      accountId: String(input.accountId ?? "").trim(),
      questId: String(input.questId ?? "").trim(),
      questName: String(input.questName ?? "").slice(0, 120),
      taskName: String(input.taskName ?? "").slice(0, 60),
      applicationId: input.applicationId ? String(input.applicationId) : "",
      targetSeconds: Math.max(0, Math.round(Number(input.targetSeconds) || 0)),
      progressSeconds: Math.max(0, Math.round(Number(input.progressSeconds) || 0)),
    }),
  )
  .handler(async ({ data, context }): Promise<{ ok: boolean }> => {
    const account = await assertOwnsAccount(context, data.accountId);
    if (!data.questId) throw new Error("Missing quest id.");
    const { data: existing } = await context.supabase
      .from("quest_tasks")
      .select("id,status")
      .eq("account_id", account.id)
      .eq("user_id", context.userId)
      .eq("external_id", data.questId)
      .maybeSingle();
    const stamp = new Date().toISOString();
    const patch = {
      status: "running",
      started_at: stamp,
      last_error: "",
      retry_until: null,
    };
    if (existing?.id) {
      const { error } = await context.supabase.from("quest_tasks").update(patch).eq("id", existing.id);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await context.supabase.from("quest_tasks").insert({
        id: crypto.randomUUID(),
        account_id: account.id,
        user_id: context.userId,
        name: data.questName || data.questId,
        external_id: data.questId,
        task_name: data.taskName,
        application_id: data.applicationId,
        target_seconds: data.targetSeconds,
        remaining_seconds: Math.max(0, data.targetSeconds - data.progressSeconds),
        progress_seconds: data.progressSeconds,
        created_at: stamp,
        ...patch,
      });
      if (error) throw new Error(error.message);
    }
    const engine = await import("@/server/quest-engine.server");
    engine.kickEngine();
    return { ok: true };
  });

export const stopDiscordQuestFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { accountId: string; questId: string }) => ({
    accountId: String(input.accountId ?? "").trim(),
    questId: String(input.questId ?? "").trim(),
  }))
  .handler(async ({ data, context }): Promise<{ ok: boolean }> => {
    const account = await assertOwnsAccount(context, data.accountId);
    const { data: existing } = await context.supabase
      .from("quest_tasks")
      .select("id,name")
      .eq("account_id", account.id)
      .eq("user_id", context.userId)
      .eq("external_id", data.questId)
      .maybeSingle();
    if (existing?.id) {
      await context.supabase
        .from("quest_tasks")
        .update({ status: "paused", started_at: null, retry_until: null })
        .eq("id", existing.id);
    } else {
      await context.supabase.from("quest_tasks").insert({
        id: crypto.randomUUID(),
        account_id: account.id,
        user_id: context.userId,
        name: data.questId,
        external_id: data.questId,
        status: "paused",
        target_seconds: 0,
        remaining_seconds: 0,
        progress_seconds: 0,
        started_at: null,
        created_at: new Date().toISOString(),
      });
    }
    await context.supabase.from("quest_logs").insert({
      id: crypto.randomUUID(),
      user_id: context.userId,
      account_id: account.id,
      quest_id: data.questId,
      quest_name: existing?.name || data.questId,
      status: "paused",
      detail: "Quest stopped by user",
      created_at: new Date().toISOString(),
    });
    const engine = await import("@/server/quest-engine.server");
    engine.kickEngine();
    return { ok: true };
  });

export const stopAllDiscordQuestsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { accountId: string }) => ({
    accountId: String(input.accountId ?? "").trim(),
  }))
  .handler(async ({ data, context }): Promise<{ ok: boolean; stopped: number }> => {
    const account = await assertOwnsAccount(context, data.accountId);
    const { data: rows } = await context.supabase
      .from("quest_tasks")
      .select("id, external_id, name")
      .eq("account_id", account.id)
      .eq("user_id", context.userId)
      .eq("status", "running");
    const ids = (rows || []).map((r: any) => r.id);
    if (ids.length) {
      await context.supabase
        .from("quest_tasks")
        .update({ status: "paused", started_at: null, retry_until: null })
        .in("id", ids);
    }
    for (const r of rows || []) {
      await context.supabase.from("quest_logs").insert({
        id: crypto.randomUUID(),
        user_id: context.userId,
        account_id: account.id,
        quest_id: String(r.external_id || ""),
        quest_name: String(r.name || r.external_id || ""),
        status: "paused",
        detail: "Stopped via Stop All",
        created_at: new Date().toISOString(),
      });
    }
    const engine = await import("@/server/quest-engine.server");
    engine.kickEngine();
    return { ok: true, stopped: ids.length };
  });

export const listQuestLogsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { accountId?: string }) => ({
    accountId: String(input.accountId ?? "").trim(),
  }))
  .handler(async ({ data, context }) => {
    let q = context.supabase
      .from("quest_logs")
      .select("*")
      .eq("user_id", context.userId)
      .order("created_at", { ascending: false })
      .limit(100);
    if (data.accountId) q = q.eq("account_id", data.accountId);
    const { data: rows, error } = await q;
    if (error) throw new Error(error.message);
    return { logs: rows || [] };
  });

export const clearQuestLogsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { error } = await context.supabase.from("quest_logs").delete().eq("user_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const updateAccountNotifyFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      accountId: string;
      url?: string;
      notifyOnly?: boolean;
      mode?: "all" | "new_user" | "whitelist";
      whitelist?: string[];
      pingEveryone?: boolean;
      pingHere?: boolean;
      pingUserId?: string;
      pingRoleId?: string;
      // legacy single still accepted
      ping?: string;
    }) => {
      const mode: "all" | "new_user" | "whitelist" =
        input.mode === "new_user" || input.mode === "whitelist" ? input.mode : "all";
      const whitelist = Array.isArray(input.whitelist)
        ? input.whitelist.map((w) => String(w ?? "").trim()).filter(Boolean).slice(0, 30)
        : [];
      const pingUserId = String(input.pingUserId ?? "").replace(/\D/g, "").slice(0, 32);
      const pingRoleId = String(input.pingRoleId ?? "").replace(/\D/g, "").slice(0, 32);
      const pingEveryone = Boolean(input.pingEveryone);
      const pingHere = Boolean(input.pingHere);
      // derive legacy single for old readers
      let ping = "none";
      if (pingEveryone && !pingHere && !pingUserId && !pingRoleId) ping = "everyone";
      else if (pingHere && !pingEveryone && !pingUserId && !pingRoleId) ping = "here";
      else if (pingRoleId && !pingEveryone && !pingHere && !pingUserId) ping = "role";
      return {
        accountId: String(input.accountId ?? "").trim(),
        url: String(input.url ?? "").trim(),
        notifyOnly: Boolean(input.notifyOnly),
        mode,
        whitelist,
        pingEveryone,
        pingHere,
        pingUserId,
        pingRoleId,
        ping,
      };
    },
  )
  .handler(async ({ data, context }): Promise<{ ok: boolean }> => {
    // `__OFF__` prefix keeps the URL while the notifier is disabled (no schema change).
    // Python only fires when the stored value starts with "http".
    const OFF = "__OFF__";
    const storedUrl = String(data.url ?? "").trim();
    const activeUrl = storedUrl.startsWith(OFF) ? storedUrl.slice(OFF.length).trim() : storedUrl;
    if (
      activeUrl &&
      !/^https:\/\/(discord|canary\.discord|ptb\.discord|discordapp)\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+/.test(activeUrl)
    ) {
      throw new Error("Webhook URL must be a valid Discord webhook URL.");
    }
    if (activeUrl && data.mode === "whitelist" && data.whitelist.length === 0) {
      throw new Error("Add at least one whitelist word for notifications, or choose another notify filter.");
    }
    if (data.url && data.pingRoleId === undefined) {
      /* ok */
    }
    // Notify settings are stored on the same account row but do NOT share auto-reply mode/whitelist.
    // notifyOnly means "I only want webhook, turn auto-reply off for this account".
    const patch: Record<string, unknown> = {
      dm_webhook_url: storedUrl,
      notify_only: data.notifyOnly ? 1 : 0,
      notify_mode: data.mode,
      notify_whitelist: data.whitelist,
      notify_ping: data.ping,
      notify_ping_role_id: data.pingRoleId,
      notify_ping_everyone: data.pingEveryone ? 1 : 0,
      notify_ping_here: data.pingHere ? 1 : 0,
      notify_ping_user_id: data.pingUserId,
      updated_at: new Date().toISOString(),
    };
    if (data.notifyOnly && activeUrl) {
      patch.auto_reply_enabled = 0;
    }
    const { error } = await context.supabase
      .from("discord_accounts")
      .update(patch)
      .eq("id", data.accountId)
      .eq("user_id", context.userId);
    if (error) throw new Error(error.message);
    void import("./dm-responder-engine.server")
      .then((m) => m.requestDmResponderSync())
      .catch(() => {});
    return { ok: true };
  });
