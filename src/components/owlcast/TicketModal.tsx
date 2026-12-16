import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Check, Copy, Search, Send, Ticket, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import type { TicketItem } from "@/lib/owlcast-types";
import { createTicketFn, lookupTicketFn } from "@/server/tickets.functions";

export function TicketModal({
  defaultEmail = "",
  defaultCategory = "access",
  defaultSubject = "",
  onClose,
}: {
  defaultEmail?: string;
  defaultCategory?: "access" | "support";
  defaultSubject?: string;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"new" | "status">("new");
  const [category, setCategory] = useState<"access" | "support">(defaultCategory);
  const [email, setEmail] = useState(defaultEmail);
  const [subject, setSubject] = useState(
    defaultSubject || (defaultCategory === "access" ? "Nyxhost Support Request" : ""),
  );
  const [message, setMessage] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<TicketItem | null>(null);
  const [copied, setCopied] = useState(false);
  const [lookupId, setLookupId] = useState("");
  const [lookupEmail, setLookupEmail] = useState(defaultEmail);
  const [found, setFound] = useState<TicketItem | null>(null);

  const createTicket = useServerFn(createTicketFn);
  const lookupTicket = useServerFn(lookupTicketFn);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (!confirmed) {
      setError("Please confirm the required notice line first.");
      return;
    }
    setBusy(true);
    try {
      const res = await createTicket({ data: { email, subject, category, message } });
      try {
        localStorage.setItem("owlcast_ticket_email", res.ticket.email);
      } catch {
        // ignore storage restrictions
      }
      setCreated(res.ticket);
      setLookupId(res.ticket.id);
      setLookupEmail(res.ticket.email);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to submit ticket.");
    } finally {
      setBusy(false);
    }
  }

  async function handleLookup(e: FormEvent) {
    e.preventDefault();
    setError("");
    setFound(null);
    setBusy(true);
    try {
      const res = await lookupTicket({ data: { id: lookupId, email: lookupEmail } });
      setFound(res.ticket);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ticket lookup failed.");
    } finally {
      setBusy(false);
    }
  }

  function copyId() {
    if (!created) return;
    navigator.clipboard?.writeText(created.id).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel anim-fade-up" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <div className="pill-tag" style={{ marginBottom: 6 }}>
              <Ticket size={12} />
              Access &amp; Support Desk
            </div>
            <h2 className="modal-title">Support Ticket</h2>
            <p className="modal-desc">
              Submit a ticket for invite access or help—no Discord DM spam needed.
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="segmented" style={{ marginBottom: 16 }}>
          <button
            type="button"
            className={`segmented-btn ${tab === "new" ? "active" : ""}`}
            onClick={() => {
              setTab("new");
              setError("");
            }}
          >
            Create Ticket
          </button>
          <button
            type="button"
            className={`segmented-btn ${tab === "status" ? "active" : ""}`}
            onClick={() => {
              setTab("status");
              setError("");
            }}
          >
            Check Ticket Status
          </button>
        </div>

        {error && <div className="error-banner">{error}</div>}

        {tab === "new" ? (
          created ? (
            <div
              style={{
                padding: "18px 16px",
                borderRadius: 10,
                background: "rgba(34, 197, 94, 0.08)",
                border: "1px solid rgba(34, 197, 94, 0.3)",
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              <div style={{ fontWeight: 700, color: "#4ade80", fontSize: 15 }}>Ticket Submitted!</div>
              <div style={{ fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.5 }}>
                Save your Ticket ID to check for replies or approval status anytime:
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  background: "#0e0e13",
                  padding: "10px 12px",
                  borderRadius: 8,
                  border: "1px solid #24242d",
                }}
              >
                <span className="mono" style={{ fontWeight: 700, color: "#93c5fd", fontSize: 15 }}>
                  {created.id}
                </span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={copyId}>
                  {copied ? <Check size={13} color="#4ade80" /> : <Copy size={13} />}
                  {copied ? "Copied" : "Copy ID"}
                </button>
              </div>
              <div className="modal-footer" style={{ marginTop: 8 }}>
                <Link to="/tickets" className="btn btn-secondary btn-sm" onClick={onClose}>
                  Open /tickets Page
                </Link>
                <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
                  Done
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit}>
              <label
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 10,
                  padding: "10px 12px",
                  borderRadius: 9,
                  background: "#0d0d12",
                  border: "1px solid #262632",
                  marginBottom: 14,
                  cursor: "pointer",
                  fontSize: 12.5,
                  color: "var(--text-secondary)",
                  lineHeight: 1.5,
                }}
              >
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                  style={{ marginTop: 3 }}
                  required
                />
                <span>
                  <strong>Required:</strong> I understand Nyxhost is free to register and I will provide
                  a valid email and clear reason for access or support.
                </span>
              </label>

              <div className="form-group">
                <label className="form-label">Request Type</label>
                <div className="segmented">
                  <button
                    type="button"
                    className={`segmented-btn ${category === "access" ? "active" : ""}`}
                    onClick={() => {
                      setCategory("access");
                      if (!subject || subject.startsWith("Support:")) {
                        setSubject("Nyxhost Support Request");
                      }
                    }}
                  >
                    General
                  </button>
                  <button
                    type="button"
                    className={`segmented-btn ${category === "support" ? "active" : ""}`}
                    onClick={() => {
                      setCategory("support");
                      if (subject === "Nyxhost Support Request") setSubject("Support: ");
                    }}
                  >
                    Support
                  </button>
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Your Email</label>
                <input
                  type="email"
                  className="input"
                  placeholder="you@gmail.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label">Subject</label>
                <input
                  type="text"
                  className="input"
                  placeholder="e.g. Requesting access for my server"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label">Message</label>
                <textarea
                  className="textarea"
                  placeholder="Tell us how you plan to use Nyxhost or describe your issue..."
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  required
                />
              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={onClose}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  <Send size={14} />
                  {busy ? "Submitting…" : "Submit Ticket"}
                </button>
              </div>
            </form>
          )
        ) : (
          <form onSubmit={handleLookup}>
            <div className="form-row">
              <div className="form-group">
                <label className="form-label">Ticket ID</label>
                <input
                  type="text"
                  className="input mono"
                  placeholder="TCK-XXXXXX"
                  value={lookupId}
                  onChange={(e) => setLookupId(e.target.value)}
                  required
                />
              </div>
              <div className="form-group">
                <label className="form-label">Email</label>
                <input
                  type="email"
                  className="input"
                  placeholder="you@gmail.com"
                  value={lookupEmail}
                  onChange={(e) => setLookupEmail(e.target.value)}
                  required
                />
              </div>
            </div>
            <button
              type="submit"
              className="btn btn-primary"
              style={{ width: "100%", marginBottom: 14 }}
              disabled={busy}
            >
              <Search size={14} />
              {busy ? "Checking…" : "Check Ticket"}
            </button>
            {found && (
              <div
                style={{
                  padding: 14,
                  borderRadius: 10,
                  background: "#0e0e13",
                  border: "1px solid #262632",
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                  fontSize: 13,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong>{found.subject}</strong>
                  <span
                    className={`status-dot ${
                      found.status === "approved"
                        ? "status-active"
                        : found.status === "replied"
                          ? "status-paused"
                          : "status-idle"
                    }`}
                  >
                    {found.status.toUpperCase()}
                  </span>
                </div>
                <div style={{ color: "var(--text-secondary)" }}>{found.message}</div>
                {found.grantedPassword && (
                  <div
                    className="mono"
                    style={{
                      padding: "10px 12px",
                      borderRadius: 8,
                      background: "rgba(34, 197, 94, 0.1)",
                      border: "1px solid rgba(34, 197, 94, 0.3)",
                      color: "#86efac",
                    }}
                  >
                    <div>Email: {found.email}</div>
                    <div>Password: {found.grantedPassword}</div>
                  </div>
                )}
                {found.adminReply ? (
                  <div
                    style={{
                      marginTop: 4,
                      padding: "10px 12px",
                      borderRadius: 8,
                      background: "rgba(59, 130, 246, 0.1)",
                      border: "1px solid rgba(59, 130, 246, 0.25)",
                      color: "#bfdbfe",
                    }}
                  >
                    <strong>Admin Reply:</strong> {found.adminReply}
                  </div>
                ) : (
                  <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                    Waiting for admin review…
                  </div>
                )}
              </div>
            )}
          </form>
        )}
      </div>
    </div>
  );
}