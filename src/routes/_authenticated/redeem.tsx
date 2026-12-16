import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Gift, TicketCheck } from "lucide-react";
import { AppShellHeader } from "@/components/owlcast/AppShellHeader";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated/redeem")({ component: RedeemPage });

function RedeemPage() {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function redeem() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) throw new Error("Sign in again to redeem a code.");
      const url = (supabase as any).supabaseUrl;
      const res = await fetch(`${url}/api/redeem`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ code }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.message || "Could not redeem code.");
      setMessage(`Code accepted. ${body.days} dashboard-access days added.`);
      setCode("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Redeem failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="app-shell">
      <AppShellHeader />
      <main className="main-container" style={{ paddingBottom: 40 }}>
        <p style={{ color: "var(--text-secondary)" }}>
          Enter a code to add dashboard access to your account.
        </p>
        <section className="card" style={{ padding: 24, maxWidth: 560 }}>
          <Gift size={24} />
          <div className="form-group" style={{ marginTop: 16 }}>
            <label className="form-label">Redeem code</label>
            <input
              className="input"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="ENTER-CODE"
              maxLength={64}
            />
          </div>
          {error && <div className="error-banner">{error}</div>}
          {message && <div className="success-banner">{message}</div>}
          <button
            className="btn btn-primary"
            disabled={busy || !code.trim()}
            onClick={() => void redeem()}
          >
            <TicketCheck size={15} />
            {busy ? "Redeeming…" : "Redeem"}
          </button>
        </section>
      </main>
    </div>
  );
}
