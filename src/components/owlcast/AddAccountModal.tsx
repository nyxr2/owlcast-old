import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ChevronDown, ChevronUp, KeyRound, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { addAccountFn } from "@/server/dashboard.functions";

export function AddAccountModal({
  onClose,
  onAdded,
}: {
  onClose: () => void;
  onAdded: () => void;
}) {
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [openAcc, setOpenAcc] = useState<"why" | "how" | null>(null);
  const addAccount = useServerFn(addAccountFn);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await addAccount({ data: { token } });
      onAdded();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to verify Discord token.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2 className="modal-title">Add Discord Account</h2>
            <p className="modal-desc">Enter your Discord token.</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        {error && <div className="error-banner">{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label">Discord Token</label>
            <textarea
              className="textarea mono"
              placeholder="Enter your Discord token"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              rows={4}
              required
            />
            <div
              style={{
                marginTop: 8,
                display: "flex",
                alignItems: "center",
                gap: 6,
                fontSize: 12.5,
                color: "var(--text-secondary)",
              }}
            >
              <KeyRound size={13} color="#60a5fa" />
              <span>Don&apos;t got your token?</span>
              <Link
                to="/token"
                onClick={onClose}
                style={{
                  color: "#60a5fa",
                  fontWeight: 600,
                  textDecoration: "underline",
                  fontSize: 12.5,
                }}
              >
                Click here to get your token
              </Link>
            </div>
          </div>

          <div className="accordion">
            <button
              type="button"
              className="accordion-trigger"
              onClick={() => setOpenAcc(openAcc === "why" ? null : "why")}
            >
              <span>Why do we need your token?</span>
              {openAcc === "why" ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
            {openAcc === "why" && (
              <div className="accordion-body">
                Your token lets the campaign engine verify your account via Discord&apos;s API and
                send messages to your chosen channels on schedule, with automatic rate-limit backoff
                and typing simulation.
              </div>
            )}
          </div>

          <div className="accordion">
            <button
              type="button"
              className="accordion-trigger"
              onClick={() => setOpenAcc(openAcc === "how" ? null : "how")}
            >
              <span>How do I get my token?</span>
              {openAcc === "how" ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
            {openAcc === "how" && (
              <div className="accordion-body">
                1. Install the <strong>Discord Get User Token</strong> Chrome extension.
                <br />
                2. Open and log into <span className="mono">discord.com</span>.
                <br />
                3. Click the extension icon and press <strong>Get Token</strong> (or open the full
                visual guide above).
              </div>
            )}
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy || !token.trim()}>
              {busy ? "Verifying…" : "Add Account"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}