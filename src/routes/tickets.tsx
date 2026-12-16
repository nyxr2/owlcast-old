import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowRight,
  Check,
  Copy,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  Ticket,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { PublicNavbar } from "@/components/owlcast/PublicNavbar"
import { SiteFooter } from "@/components/owlcast/SiteFooter";
import { useSiteBranding } from "@/components/owlcast/OwlBrand";
import { TicketModal } from "@/components/owlcast/TicketModal";
import { supabase } from "@/integrations/supabase/client";
import type { TicketItem } from "@/lib/owlcast-types";
import { listTicketsByEmailFn, lookupTicketFn } from "@/server/tickets.functions";

export const Route = createFileRoute("/tickets")({
  head: () => ({
    meta: [
      { title: "Access & Support Tickets — Nyxhost" },
      {
        name: "description",
        content: "View your support tickets and admin replies.",
      },
      { property: "og:title", content: "Access & Support Tickets — Nyxhost" },
      {
        property: "og:description",
        content: "View all your support tickets and admin replies in one place.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: TicketsPage,
});

function TicketsPage() {
  const branding = useSiteBranding();
  const [activeEmail, setActiveEmail] = useState("");
  const [inputEmail, setInputEmail] = useState("");
  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [copiedId, setCopiedId] = useState("");
  const [revealed, setRevealed] = useState<Record<string, TicketItem>>({});
  const [revealingId, setRevealingId] = useState("");

  const listByEmail = useServerFn(listTicketsByEmailFn);
  const lookupTicket = useServerFn(lookupTicketFn);

  useEffect(() => {
    let initial = "";
    try {
      initial = localStorage.getItem("owlcast_ticket_email") || "";
    } catch {
      // ignore
    }
    if (initial) {
      setInputEmail(initial);
      setActiveEmail(initial);
      return;
    }
    void supabase.auth.getUser().then(({ data }) => {
      const email = data.user?.email;
      if (email) {
        setInputEmail(email);
        setActiveEmail(email);
      }
    });
  }, []);

  const loadTickets = useCallback(
    async (rawEmail: string) => {
      const email = rawEmail.trim().toLowerCase();
      if (!email) return;
      setLoading(true);
      setError("");
      try {
        const res = await listByEmail({ data: { email } });
        setTickets(res.tickets);
        try {
          localStorage.setItem("owlcast_ticket_email", email);
        } catch {
          // ignore
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load tickets.");
      } finally {
        setLoading(false);
      }
    },
    [listByEmail],
  );

  useEffect(() => {
    if (!activeEmail) return;
    void loadTickets(activeEmail);
    const interval = setInterval(() => void loadTickets(activeEmail), 6000);
    return () => clearInterval(interval);
  }, [activeEmail, loadTickets]);

  async function handleReveal(ticket: TicketItem) {
    if (revealingId) return;
    setRevealingId(ticket.id);
    setError("");
    try {
      const res = await lookupTicket({ data: { id: ticket.id, email: ticket.email } });
      setRevealed((prev) => ({ ...prev, [ticket.id]: res.ticket }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to reveal credentials.");
    } finally {
      setRevealingId("");
    }
  }

  function handleSearch(e: FormEvent) {
    e.preventDefault();
    const normalized = inputEmail.trim().toLowerCase();
    if (normalized) setActiveEmail(normalized);
  }

  function copyCreds(ticket: TicketItem) {
    const text = `Nyxhost Login\nEmail: ${ticket.email}\nPassword: ${ticket.grantedPassword ?? ""}`;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(ticket.id);
    setTimeout(() => setCopiedId(""), 2000);
  }

  return (
    <div className="app-shell">
      <PublicNavbar page="tickets" />
      <main className="main-container" style={{ maxWidth: 880 }}>
        <section className="card card-highlight anim-fade-up">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 14 }}>
            <div>
              <div className="pill-tag" style={{ marginBottom: 8 }}>
                <Ticket size={12} />
                My Tickets
              </div>
              <h1 className="card-title" style={{ fontSize: 24, marginBottom: 4 }}>
                Support Tickets
              </h1>
              <p className="card-subtitle">
                View all your support tickets and admin replies in one place.
              </p>
            </div>
            <button type="button" className="btn btn-primary" onClick={() => setModalOpen(true)}>
              <Plus size={15} />
              New Ticket
            </button>
          </div>
        </section>

        <section className="card anim-fade-up">
          <form
            onSubmit={handleSearch}
            style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 16 }}
          >
            <div style={{ position: "relative", flex: "1 1 260px" }}>
              <Search
                size={14}
                color="#71717a"
                style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)" }}
              />
              <input
                type="email"
                className="input"
                placeholder="Enter your email to load all your tickets…"
                value={inputEmail}
                onChange={(e) => setInputEmail(e.target.value)}
                style={{ paddingLeft: 32 }}
                required
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? "Loading…" : "Load My Tickets"}
            </button>
            {activeEmail && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void loadTickets(activeEmail)}
                title="Refresh"
              >
                <RefreshCw size={14} />
              </button>
            )}
          </form>

          {error && <div className="error-banner">{error}</div>}

          {activeEmail ? (
            tickets.length === 0 ? (
              <div className="empty-box">
                No tickets found for <span className="mono">{activeEmail}</span>.
              </div>
            ) : (
              <div className="campaign-list">
                {tickets.map((t) => {
                  const rev = revealed[t.id];
                  return (
                    <div key={t.id} className="campaign-item">
                      <div className="campaign-top">
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <span className="stat-chip mono" style={{ fontSize: 11.5 }}>
                            {t.id}
                          </span>
                          <span className="pill-tag" style={{ marginBottom: 0 }}>
                            {t.category === "support" ? "Support" : "General"}
                          </span>
                          <span
                            className={`status-dot ${
                              t.status === "approved"
                                ? "status-active"
                                : t.status === "open" || t.status === "replied"
                                  ? "status-paused"
                                  : "status-idle"
                            }`}
                          >
                            {t.status.toUpperCase()}
                          </span>
                          <strong style={{ fontSize: 15 }}>{t.subject}</strong>
                        </div>
                        <span className="mono" style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                          {new Date(t.createdAt).toLocaleString()}
                        </span>
                      </div>

                      <div
                        style={{
                          padding: "10px 12px",
                          borderRadius: 8,
                          background: "#0e0e13",
                          border: "1px solid #202029",
                          fontSize: 13,
                          color: "var(--text-secondary)",
                          whiteSpace: "pre-wrap",
                          wordBreak: "break-word",
                        }}
                      >
                        {t.message}
                      </div>

                      {t.status === "approved" &&
                        (rev?.grantedPassword ? (
                          <div
                            style={{
                              padding: "14px 16px",
                              borderRadius: 10,
                              background: "rgba(34, 197, 94, 0.09)",
                              border: "1px solid rgba(34, 197, 94, 0.35)",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 12,
                              flexWrap: "wrap",
                            }}
                          >
                            <div style={{ fontSize: 13 }}>
                              <div style={{ fontWeight: 700, color: "#4ade80", marginBottom: 4 }}>
                                Access Approved — Your Login Credentials
                              </div>
                              <div className="mono">Email: {t.email}</div>
                              <div className="mono">Password: {rev.grantedPassword}</div>
                            </div>
                            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => copyCreds(rev)}
                              >
                                {copiedId === t.id ? <Check size={13} color="#4ade80" /> : <Copy size={13} />}
                                {copiedId === t.id ? "Copied" : "Copy"}
                              </button>
                              <Link to="/login" className="btn btn-primary btn-sm">
                                Go to Login
                                <ArrowRight size={13} />
                              </Link>
                            </div>
                          </div>
                        ) : t.adminReply.includes("[Lookup with Ticket ID to reveal]") ? (
                          <div
                            style={{
                              padding: "12px 14px",
                              borderRadius: 10,
                              background: "rgba(34, 197, 94, 0.08)",
                              border: "1px solid rgba(34, 197, 94, 0.3)",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 10,
                              flexWrap: "wrap",
                            }}
                          >
                            <span style={{ fontSize: 13, color: "#86efac", fontWeight: 600 }}>
                              Access approved! Reveal your generated login password or go to Login.
                            </span>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={revealingId === t.id}
                              onClick={() => void handleReveal(t)}
                            >
                              <KeyRound size={13} />
                              {revealingId === t.id ? "Revealing…" : "Reveal Credentials"}
                            </button>
                          </div>
                        ) : null)}

                      {t.adminReply ? (
                        <div
                          style={{
                            padding: "10px 12px",
                            borderRadius: 8,
                            background: "rgba(59, 130, 246, 0.08)",
                            border: "1px solid rgba(59, 130, 246, 0.25)",
                            fontSize: 13,
                            color: "#bfdbfe",
                            whiteSpace: "pre-wrap",
                            wordBreak: "break-word",
                          }}
                        >
                          <strong>Admin Reply:</strong>
                          <div style={{ marginTop: 4 }}>{t.adminReply}</div>
                        </div>
                      ) : (
                        <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                          Waiting for admin review…
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <div className="empty-box">
              Enter your email above or click <strong>New Ticket</strong> to submit an access or
              support request.
            </div>
          )}
        </section>
      </main>
      <SiteFooter />

      {modalOpen && (
        <TicketModal
          defaultEmail={activeEmail}
          onClose={() => {
            setModalOpen(false);
            try {
              const saved = localStorage.getItem("owlcast_ticket_email");
              if (saved) {
                setInputEmail(saved);
                setActiveEmail(saved);
                void loadTickets(saved);
              }
            } catch {
              // ignore
            }
          }}
        />
      )}
    </div>
  );
}