import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type {
  ActivityLogItem,
  AdminOverviewData,
  CampaignItem,
  OwlUser,
  TicketItem,
} from "@/lib/owlcast-types";
import { defaultAvatarDataUri } from "@/lib/spintax";

async function assertAdmin(
  supabase: {
    rpc: (fn: "has_role", args: { _user_id: string; _role: "admin" | "user" }) => PromiseLike<{ data: boolean | null }>;
  },
  userId: string,
) {
  const { data: isAdmin } = await supabase.rpc("has_role", {
    _user_id: userId,
    _role: "admin",
  });
  if (!isAdmin) {
    throw new Error("Forbidden: Admin access required.");
  }
}

function expiresAtFromDays(days: number): string | null {
  if (days <= 0) return null;
  return new Date(Date.now() + days * 86_400_000).toISOString();
}

export const adminGetOverviewFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<AdminOverviewData> => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const req = getRequest();
    const adminIp =
      req?.headers?.get("cf-connecting-ip") ||
      req?.headers?.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      "127.0.0.1";

    const [profilesRes, rolesRes, ticketsRes, campaignsRes, accountsRes, logsRes] =
      await Promise.all([
        supabaseAdmin.from("profiles").select("*").order("created_at", { ascending: false }),
        supabaseAdmin.from("user_roles").select("user_id, role"),
        supabaseAdmin
          .from("tickets")
          .select("id, email, category, subject, message, status, admin_reply, created_at")
          .order("created_at", { ascending: false }),
        supabaseAdmin.from("campaigns").select("*").order("created_at", { ascending: false }),
        supabaseAdmin.from("discord_accounts").select("id, username"),
        supabaseAdmin
          .from("activity_logs")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(40),
      ]);

    const adminUserIds = new Set(
      (rolesRes.data ?? []).filter((r) => r.role === "admin").map((r) => r.user_id),
    );
    const today = new Date().toISOString().slice(0, 10);

    const users: OwlUser[] = (profilesRes.data ?? []).map((p) => ({
      id: p.id,
      email: p.email,
      name: p.name || p.email.split("@")[0] || "Member",
      avatar: p.avatar || defaultAvatarDataUri(p.name || p.email),
      role: adminUserIds.has(p.id) ? "admin" : "user",
      plan: adminUserIds.has(p.id) ? "ADMIN" : p.plan,
      language: p.language,
      dailyLimit: p.daily_limit,
      dailySent: p.daily_sent_date === today ? p.daily_sent : 0,
      boundIp: p.bound_ip,
      expiresAt: p.expires_at,
      revoked: p.revoked,
      createdAt: p.created_at,
      referralCode: p.referral_code || "",
      referredBy: p.referred_by || "",
      suspendedUntil: p.suspended_until || null,
    }));

    const emailByUserId = new Map(users.map((u) => [u.id, u.email]));
    const usernameByAccountId = new Map((accountsRes.data ?? []).map((a) => [a.id, a.username]));

    const campaigns: CampaignItem[] = (campaignsRes.data ?? []).map((c) => {
      const item: CampaignItem = {
        id: c.id,
        userId: c.user_id,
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
      const userEmail = emailByUserId.get(c.user_id);
      if (userEmail) item.userEmail = userEmail;
      const accountUsername = usernameByAccountId.get(c.account_id);
      if (accountUsername) item.accountUsername = accountUsername;
      return item;
    });

    const tickets: TicketItem[] = (ticketsRes.data ?? []).map((t) => ({
      id: t.id,
      email: t.email,
      category: t.category === "support" ? "support" : "access",
      subject: t.subject,
      message: t.message,
      status: t.status as TicketItem["status"],
      adminReply: t.admin_reply,
      createdAt: t.created_at,
    }));

    const recentLogs: ActivityLogItem[] = (logsRes.data ?? []).map((l) => ({
      id: l.id,
      campaignId: l.campaign_id,
      campaignName: l.campaign_name,
      accountUsername: l.account_username,
      channelId: l.channel_id,
      status: l.status as ActivityLogItem["status"],
      detail: l.detail,
      timestamp: l.created_at,
    }));

    const adminUser = users.find((u) => u.id === context.userId);

    return {
      users,
      tickets,
      campaigns,
      recentLogs,
      adminIp,
      adminEmail: adminUser?.email ?? "",
      stats: {
        premiumUsers: 0,
        activeCampaigns: campaigns.filter((c) => c.status === "running").length,
        totalCampaigns: campaigns.length,
        totalMessagesSent: campaigns.reduce((sum, c) => sum + (c.sentCount || 0), 0),
      },
    };
  });

export const adminInviteUserFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      email: string;
      name?: string;
      boundIp?: string;
      durationDays: number;
      dailyLimit: number;
      plan?: string;
    }) => {
      const email = String(input.email ?? "").trim().toLowerCase();
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new Error("Please enter a valid email address.");
      }
      return {
        email,
        name: String(input.name ?? "").trim().slice(0, 80),
        boundIp: String(input.boundIp ?? "").trim().slice(0, 64),
        durationDays: Math.max(0, Math.min(3650, Math.round(Number(input.durationDays) || 0))),
        dailyLimit: Math.max(0, Math.round(Number(input.dailyLimit) || 0)),
        plan: ["NONE", "FREE", "PAID"].includes(String(input.plan ?? "").toUpperCase())
          ? String(input.plan).toUpperCase()
          : "NONE",
      };
    },
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { generateSecurePassword } = await import("@/lib/vault.server");

    const generatedPassword = generateSecurePassword(14);
    const displayName = data.name || data.email.split("@")[0] || "Member";
    const expiresAt = expiresAtFromDays(data.durationDays);

    const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
      email: data.email,
      password: generatedPassword,
      email_confirm: true,
      user_metadata: { name: displayName },
    });

    if (createErr || !created.user) {
      throw new Error(createErr?.message || "Failed to create invited user.");
    }

    await supabaseAdmin
      .from("profiles")
      .upsert({
        id: created.user.id,
        email: data.email,
        name: displayName,
        avatar: defaultAvatarDataUri(displayName),
        plan: data.plan,
        daily_limit: data.dailyLimit,
        bound_ip: data.boundIp,
        expires_at: expiresAt,
        revoked: false,
      })
      .eq("id", created.user.id);

    return {
      generatedPassword,
      user: {
        id: created.user.id,
        email: data.email,
        name: displayName,
        boundIp: data.boundIp,
        expiresAt,
        dailyLimit: data.dailyLimit,
      },
    };
  });

export const adminUpdateUserFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      userId: string;
      action:
        | "reset_password"
        | "set_duration"
        | "set_daily_limit"
        | "set_plan"
        | "toggle_revoke"
        | "set_ip"
        | "suspend"
        | "unsuspend"
        | "edit_profile"
        | "set_role";
      durationDays?: number;
      dailyLimit?: number;
      plan?: string;
      boundIp?: string;
      name?: string;
      email?: string;
      password?: string;
      referralRewardDays?: number;
      role?: "admin" | "user";
    }) => ({
      userId: String(input.userId ?? "").trim(),
      action: input.action,
      durationDays: Math.max(0, Math.min(3650, Math.round(Number(input.durationDays) || 0))),
      dailyLimit: Math.max(0, Math.round(Number(input.dailyLimit) || 0)),
      plan: ["NONE", "FREE", "PAID"].includes(String(input.plan ?? "").toUpperCase())
        ? String(input.plan).toUpperCase()
        : "NONE",
      boundIp: String(input.boundIp ?? "").trim().slice(0, 64),
      name: String(input.name ?? "").trim().slice(0, 80),
      email: String(input.email ?? "").trim().toLowerCase().slice(0, 190),
      password: String(input.password ?? ""),
      referralRewardDays: Math.max(0, Math.min(3650, Math.round(Number(input.referralRewardDays) || 0))),
      role: input.role === "admin" ? "admin" : "user",
    }),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { generateSecurePassword } = await import("@/lib/vault.server");

    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("*")
      .eq("id", data.userId)
      .single();
    if (!profile) throw new Error("User not found.");

    if (data.action === "reset_password") {
      const generatedPassword = generateSecurePassword(14);
      const { error } = await supabaseAdmin.auth.admin.updateUserById(data.userId, {
        password: generatedPassword,
      });
      if (error) throw new Error(error.message);
      return {
        generatedPassword,
        user: {
          email: profile.email,
          boundIp: profile.bound_ip,
          expiresAt: profile.expires_at,
          dailyLimit: profile.daily_limit,
        },
      };
    }

    if (data.action === "set_duration") {
      const expiresAt = expiresAtFromDays(data.durationDays);
      await supabaseAdmin
        .from("profiles")
        .update({ expires_at: expiresAt })
        .eq("id", data.userId);
      return { ok: true };
    }

    if (data.action === "set_daily_limit") {
      await supabaseAdmin
        .from("profiles")
        .update({ daily_limit: data.dailyLimit })
        .eq("id", data.userId);
      return { ok: true };
    }

    if (data.action === "set_plan") {
      await supabaseAdmin
        .from("profiles")
        .update({ plan: data.plan })
        .eq("id", data.userId);
      return { ok: true };
    }

    if (data.action === "toggle_revoke") {
      const nextRevoked = !profile.revoked;
      await supabaseAdmin
        .from("profiles")
        .update({ revoked: nextRevoked })
        .eq("id", data.userId);
      if (nextRevoked) {
        await supabaseAdmin
          .from("campaigns")
          .update({ status: "paused", next_run_at: null })
          .eq("user_id", data.userId);
      }
      return { ok: true };
    }

    if (data.action === "set_ip") {
      await supabaseAdmin.from("profiles").update({ bound_ip: data.boundIp }).eq("id", data.userId);
      return { ok: true };
    }

    if (data.action === "suspend") {
      const suspendedUntil = data.durationDays > 0 ? new Date(Date.now() + data.durationDays * 86400000).toISOString() : "9999-12-31T23:59:59.000Z";
      const { error } = await supabaseAdmin.from("profiles").update({ suspended_until: suspendedUntil, suspension_reason: "Account suspended by administrator" }).eq("id", data.userId);
      if (error) throw new Error(error.message);
      await supabaseAdmin.from("campaigns").update({ status: "paused", next_run_at: null }).eq("user_id", data.userId);
      return { ok: true };
    }

    if (data.action === "unsuspend") {
      const { error } = await supabaseAdmin.from("profiles").update({ suspended_until: null, suspension_reason: "" }).eq("id", data.userId);
      if (error) throw new Error(error.message);
      return { ok: true };
    }

    if (data.action === "edit_profile") {
      const updates: Record<string, unknown> = {};
      if (data.name) updates.name = data.name;
      if (data.email) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) throw new Error("Invalid email.");
        updates.email = data.email;
        const { error: authEmailErr } = await supabaseAdmin.auth.admin.updateUserById(data.userId, {
          email: data.email,
          email_confirm: true,
        });
        if (authEmailErr) throw new Error(authEmailErr.message);
      }
      if (data.password) {
        if (data.password.length < 8) throw new Error("Password must be at least 8 characters.");
        const { error: authPwErr } = await supabaseAdmin.auth.admin.updateUserById(data.userId, {
          password: data.password,
        });
        if (authPwErr) throw new Error(authPwErr.message);
      }
      if (Object.keys(updates).length) {
        const { error } = await supabaseAdmin.from("profiles").update(updates).eq("id", data.userId);
        if (error) throw new Error(error.message);
      }
      if (data.role === "admin" || data.role === "user") {
        await supabaseAdmin.from("user_roles").delete().eq("user_id", data.userId).eq("role", "admin");
        if (data.role === "admin") {
          const { error: roleErr } = await supabaseAdmin.from("user_roles").insert({
            id: crypto.randomUUID(),
            user_id: data.userId,
            role: "admin",
          });
          if (roleErr) throw new Error(roleErr.message);
        }
      }
      if (data.durationDays > 0) {
        const expiresAt = expiresAtFromDays(data.durationDays);
        await supabaseAdmin.from("profiles").update({ expires_at: expiresAt }).eq("id", data.userId);
      }
      if (data.plan) {
        await supabaseAdmin.from("profiles").update({ plan: data.plan }).eq("id", data.userId);
      }
      return { ok: true };
    }

    if (data.action === "set_role") {
      const role = data.role === "admin" ? "admin" : "user";
      // clear existing admin role then set if needed
      await supabaseAdmin.from("user_roles").delete().eq("user_id", data.userId).eq("role", "admin");
      if (role === "admin") {
        const { error } = await supabaseAdmin.from("user_roles").insert({
          id: crypto.randomUUID(),
          user_id: data.userId,
          role: "admin",
        });
        if (error) throw new Error(error.message);
      }
      return { ok: true, role };
    }

    throw new Error("Unknown action.");
  });

export const adminDeleteUserFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { userId: string }) => ({
    userId: String(input.userId ?? "").trim(),
  }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    if (data.userId === context.userId) {
      throw new Error("You cannot delete your own admin account.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.auth.admin.deleteUser(data.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const adminUpdateTicketFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      ticketId: string;
      action: "reply" | "grant_access" | "close";
      reply?: string;
      durationDays?: number;
      dailyLimit?: number;
      plan?: string;
    }) => ({
      ticketId: String(input.ticketId ?? "").trim(),
      action: input.action,
      reply: String(input.reply ?? "").trim().slice(0, 2000),
      durationDays: Math.max(0, Math.min(3650, Math.round(Number(input.durationDays) || 0))),
      dailyLimit: Math.max(0, Math.round(Number(input.dailyLimit) || 0)),
      plan: "FREE",
    }),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { encryptVaultValue, generateSecurePassword } = await import("@/lib/vault.server");

    const { data: ticket } = await supabaseAdmin
      .from("tickets")
      .select("*")
      .eq("id", data.ticketId)
      .single();
    if (!ticket) throw new Error("Ticket not found.");

    if (data.action === "close") {
      await supabaseAdmin
        .from("tickets")
        .update({ status: "closed", updated_at: new Date().toISOString() })
        .eq("id", data.ticketId);
      return { ok: true };
    }

    if (data.action === "reply") {
      if (!data.reply) throw new Error("Reply message cannot be empty.");
      await supabaseAdmin
        .from("tickets")
        .update({
          status: "replied",
          admin_reply: data.reply,
          updated_at: new Date().toISOString(),
        })
        .eq("id", data.ticketId);
      return { ok: true };
    }

    if (data.action === "grant_access") {
      const email = ticket.email.trim().toLowerCase();
      const expiresAt = expiresAtFromDays(data.durationDays);

      const { data: existingProfile } = await supabaseAdmin
        .from("profiles")
        .select("*")
        .eq("email", email)
        .maybeSingle();

      if (existingProfile) {
        await supabaseAdmin
          .from("profiles")
          .update({
            plan: data.plan,
            daily_limit: data.dailyLimit,
            expires_at: expiresAt,
            revoked: false,
          })
          .eq("id", existingProfile.id);

        const replyText =
          data.reply ||
          `Access updated (${data.plan}). Sign in with your existing password on the Login page.`;

        await supabaseAdmin
          .from("tickets")
          .update({
            status: "approved",
            admin_reply: replyText,
            updated_at: new Date().toISOString(),
          })
          .eq("id", data.ticketId);

        return {
          ok: true,
          generatedPassword: null as string | null,
          user: {
            email,
            boundIp: existingProfile.bound_ip,
            expiresAt,
            dailyLimit: data.dailyLimit,
          },
        };
      }

      const generatedPassword = generateSecurePassword(14);
      const displayName = email.split("@")[0] || "Member";
      const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
        email,
        password: generatedPassword,
        email_confirm: true,
        user_metadata: { name: displayName },
      });
      if (createErr || !created.user) {
        throw new Error(createErr?.message || "Failed to provision user account.");
      }

      await supabaseAdmin.from("profiles").upsert({
        id: created.user.id,
        email,
        name: displayName,
        avatar: defaultAvatarDataUri(displayName),
        plan: data.plan,
        daily_limit: data.dailyLimit,
        expires_at: expiresAt,
        revoked: false,
      });

      const encryptedPw = await encryptVaultValue(generatedPassword);
      const replyText =
        (data.reply || "Approved! Use the credentials above on the Login page.") +
        "\n[Lookup with Ticket ID to reveal]";

      await supabaseAdmin
        .from("tickets")
        .update({
          status: "approved",
          admin_reply: replyText,
          granted_password_encrypted: encryptedPw,
          updated_at: new Date().toISOString(),
        })
        .eq("id", data.ticketId);

      return {
        ok: true,
        generatedPassword,
        user: {
          email,
          boundIp: "",
          expiresAt,
          dailyLimit: data.dailyLimit,
        },
      };
    }

    throw new Error("Unknown ticket action.");
  });

export const adminDeleteTicketFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { ticketId: string }) => ({
    ticketId: String(input.ticketId ?? "").trim(),
  }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("tickets").delete().eq("id", data.ticketId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const adminUpdateCampaignFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { campaignId: string; status: "running" | "paused" }) => ({
    campaignId: String(input.campaignId ?? "").trim(),
    status: input.status === "running" ? "running" : "paused",
  }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("campaigns")
      .update({
        status: data.status,
        next_run_at: data.status === "running" ? new Date(Date.now() + 60_000).toISOString() : null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.campaignId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// Admin route gate: returns false for missing/invalid sessions so /admin can
// render only the generic 404 page, never the administration interface.
export const adminCanAccessFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    return Boolean(data);
  });

export const adminGetSiteSettingsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.from("site_settings").select("key,value");
    if (error) throw new Error(error.message);
    return Object.fromEntries((data ?? []).map((row) => [row.key, row.value]));
  });

export const adminSaveSiteSettingsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: {
    site_name: string;
    site_description: string;
    currency: string;
    currency_icon?: string;
    paid_enabled: boolean;
    theme_color: string;
    site_logo: string;
    dashboard_display_url: string;
    discord_invite_url?: string;
    plan_price?: string;
    plan_name?: string;
    plan_days?: string;
  }) => {
    const color = String(input.theme_color ?? "");
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw new Error("Invalid theme colour.");
    const logo = String(input.site_logo ?? "");
    if (logo.length > 1_500_000) throw new Error("Logo is too large.");
    return {
      site_name: String(input.site_name ?? "").trim().slice(0, 80) || "Nyxhost",
      site_description: String(input.site_description ?? "").trim().slice(0, 240),
      currency: String(input.currency ?? "USD").trim().slice(0, 8) || "USD",
      currency_icon: String(input.currency_icon ?? "$").trim().slice(0, 8) || "$",
      paid_enabled: String(Boolean(input.paid_enabled)),
      theme_color: color,
      site_logo: logo,
      dashboard_display_url: String(input.dashboard_display_url ?? "").trim().slice(0, 120),
      discord_invite_url: String(input.discord_invite_url ?? "").trim().slice(0, 500),
      plan_price: String(input.plan_price ?? "").trim().slice(0, 32),
      plan_name: String(input.plan_name ?? "").trim().slice(0, 80),
      plan_days: String(input.plan_days ?? "").trim().slice(0, 16),
    };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const rows = Object.entries(data).map(([key, value]) => ({ key, value }));
    const { error } = await supabaseAdmin.from("site_settings").upsert(rows, { onConflict: "key" });
    if (error) throw new Error(error.message);

    // Persist branding to a static JSON the shell + public traffic can read without waiting on React state.
    try {
      const { writeFile, mkdir } = await import("node:fs/promises");
      const { join } = await import("node:path");
      const dir = join(process.cwd(), "public");
      await mkdir(dir, { recursive: true });
      const brand = {
        site_name: data.site_name,
        site_logo: data.site_logo,
        site_description: data.site_description,
        theme_color: data.theme_color,
        updated_at: new Date().toISOString(),
      };
      await writeFile(join(dir, "site-branding.json"), JSON.stringify(brand, null, 2), "utf8");
      // Optional: data-URL logo → also mirror as public/site-logo (best-effort for favicon)
      if (typeof data.site_logo === "string" && data.site_logo.startsWith("data:image/")) {
        const m = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(data.site_logo);
        if (m) {
          const ext = m[1].includes("png") ? "png" : m[1].includes("webp") ? "webp" : m[1].includes("gif") ? "gif" : "jpg";
          await writeFile(join(dir, `site-logo.${ext}`), Buffer.from(m[2], "base64"));
          await writeFile(join(dir, "site-logo.meta.json"), JSON.stringify({ ext, updated_at: brand.updated_at }), "utf8");
        }
      }
    } catch (e) {
      console.warn("[admin] site-branding.json write skipped:", e);
    }

    // Enforce the plan invariant unconditionally on every save - never diffed against whatever
    // paid_enabled happened to be before. A diff missed the very first save on an install that
    // never had a site_settings row yet (no previous value reads as "already free", so flipping
    // the toggle for the first time looked like a no-op and nobody got swept). Re-running this on
    // every save is harmless: it only ever moves NONE<->FREE, so an already-correct row is a no-op.
    // PAID users (and admins) are never touched either direction.
    const nowPaidOnly = data.paid_enabled === "true";
    if (!nowPaidOnly) {
      // Free: everyone with no plan rides the free access.
      await supabaseAdmin.from("profiles").update({ plan: "FREE" }).eq("plan", "NONE");
    } else {
      // Paid-only: the auto-granted free plan means nothing now - revert it to NONE so the user
      // list reflects reality (they need an explicit PAID grant to get back in).
      await supabaseAdmin.from("profiles").update({ plan: "NONE" }).eq("plan", "FREE");
    }

    return { ok: true };
  });
