import { createServerFn } from "@tanstack/react-start";
import type { TicketItem } from "@/lib/owlcast-types";

function normalizeEmail(raw: string): string {
  const email = raw.trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Please enter a valid email address.");
  }
  return email;
}

export const createTicketFn = createServerFn({ method: "POST" })
  .inputValidator(
    (input: { email: string; subject: string; category: string; message: string }) => {
      const email = normalizeEmail(input.email ?? "");
      const subject = String(input.subject ?? "").trim().slice(0, 160);
      const message = String(input.message ?? "").trim().slice(0, 3000);
      const category = input.category === "support" ? "support" : "access";
      if (!subject) throw new Error("Subject is required.");
      if (!message) throw new Error("Message is required.");
      return { email, subject, category, message };
    },
  )
  .handler(async ({ data }): Promise<{ ticket: TicketItem }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { generateTicketId } = await import("@/lib/vault.server");

    const id = generateTicketId();
    const { data: row, error } = await supabaseAdmin
      .from("tickets")
      .insert({
        id,
        email: data.email,
        category: data.category,
        subject: data.subject,
        message: data.message,
        status: "open",
        admin_reply: "",
        granted_password_encrypted: "",
      })
      .select("id, email, category, subject, message, status, admin_reply, created_at")
      .single();

    if (error || !row) {
      throw new Error(error?.message || "Failed to create ticket.");
    }

    return {
      ticket: {
        id: row.id,
        email: row.email,
        category: row.category === "support" ? "support" : "access",
        subject: row.subject,
        message: row.message,
        status: row.status as TicketItem["status"],
        adminReply: row.admin_reply,
        createdAt: row.created_at,
      },
    };
  });

export const listTicketsByEmailFn = createServerFn({ method: "POST" })
  .inputValidator((input: { email: string }) => ({
    email: normalizeEmail(input.email ?? ""),
  }))
  .handler(async ({ data }): Promise<{ tickets: TicketItem[] }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: rows, error } = await supabaseAdmin
      .from("tickets")
      .select("id, email, category, subject, message, status, admin_reply, created_at")
      .eq("email", data.email)
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      throw new Error(error.message || "Failed to load tickets.");
    }

    return {
      tickets: (rows ?? []).map((row) => ({
        id: row.id,
        email: row.email,
        category: row.category === "support" ? "support" : "access",
        subject: row.subject,
        message: row.message,
        status: row.status as TicketItem["status"],
        adminReply: row.admin_reply,
        createdAt: row.created_at,
      })),
    };
  });

export const lookupTicketFn = createServerFn({ method: "POST" })
  .inputValidator((input: { id: string; email: string }) => {
    const id = String(input.id ?? "").trim().toUpperCase();
    const email = normalizeEmail(input.email ?? "");
    if (!id) throw new Error("Ticket ID is required.");
    return { id, email };
  })
  .handler(async ({ data }): Promise<{ ticket: TicketItem }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { decryptVaultValue } = await import("@/lib/vault.server");

    const { data: row, error } = await supabaseAdmin
      .from("tickets")
      .select(
        "id, email, category, subject, message, status, admin_reply, granted_password_encrypted, created_at",
      )
      .eq("id", data.id)
      .eq("email", data.email)
      .maybeSingle();

    if (error) {
      throw new Error(error.message || "Lookup failed.");
    }
    if (!row) {
      throw new Error("Ticket not found. Check your Ticket ID and Email.");
    }

    let grantedPassword: string | undefined;
    if (row.granted_password_encrypted) {
      const decrypted = await decryptVaultValue(row.granted_password_encrypted).catch(() => "");
      if (decrypted) grantedPassword = decrypted;
    }

    const ticket: TicketItem = {
      id: row.id,
      email: row.email,
      category: row.category === "support" ? "support" : "access",
      subject: row.subject,
      message: row.message,
      status: row.status as TicketItem["status"],
      adminReply: row.admin_reply,
      createdAt: row.created_at,
    };
    if (grantedPassword) {
      ticket.grantedPassword = grantedPassword;
    }
    return { ticket };
  });