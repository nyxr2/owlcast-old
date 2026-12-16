import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Copy, Users, Gift } from "lucide-react";
import { AppShellHeader } from "@/components/owlcast/AppShellHeader";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated/refer")({ component: ReferPage });

function maskEmail(email: string): string {
  const e = (email || "").trim().toLowerCase();
  const at = e.indexOf("@");
  if (at <= 0) return "•••@unknown";
  const local = e.slice(0, at);
  const domain = e.slice(at + 1);
  const head = local.slice(0, 3);
  return `${head}•••@${domain || "unknown"}`;
}

function ReferPage() {
  const [code, setCode] = useState("");
  const [rows, setRows] = useState<{ id: string; email: string; reward_days: number; created_at: string }[]>([]);
  const [reward, setReward] = useState("—");
  const [error, setError] = useState("");

  useEffect(() => {
    void (async () => {
      const db = supabase as any;
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;
      const [p, r, s] = await Promise.all([
        db.from("profiles").select("referral_code").eq("id", user.id).single(),
        db
          .from("referral_transactions")
          .select("id,referred_user_id,reward_days,created_at")
          .eq("user_id", user.id)
          .order("created_at", { ascending: false }),
        db.from("site_settings").select("value").eq("key", "referral_reward_days").maybeSingle(),
      ]);
      if (p.error) throw p.error;
      if (r.error) throw r.error;
      setCode(p.data?.referral_code || "");
      setReward(s.data?.value || "0");
      const txs = r.data || [];
      const ids = txs.map((x: any) => x.referred_user_id).filter(Boolean);
      let emailMap = new Map<string, string>();
      if (ids.length) {
        const { data: profiles } = await db.from("profiles").select("id,email").in("id", ids);
        for (const pr of profiles || []) emailMap.set(pr.id, pr.email || "");
      }
      setRows(
        txs.map((x: any) => ({
          id: x.id,
          email: emailMap.get(x.referred_user_id) || "",
          reward_days: x.reward_days,
          created_at: x.created_at,
        })),
      );
    })().catch((e) => setError(e.message || "Could not load referral information."));
  }, []);

  const url =
    typeof window !== "undefined" ? `${window.location.origin}/login?ref=${code}` : "";

  return (
    <div className="app-shell">
      <AppShellHeader />
      <main className="main-container" style={{ paddingBottom: 40 }}>
        <p style={{ color: "var(--text-secondary)" }}>
          Share your code. When someone registers with it, the configured dashboard-access reward is
          credited to your account.
        </p>
        {error && <div className="error-banner">{error}</div>}
        <section className="card" style={{ padding: 22, marginBottom: 14 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Gift size={20} />
            <b>Your referral code</b>
          </div>
          <div style={{ fontSize: 30, fontWeight: 800, letterSpacing: 3, margin: "18px 0" }}>
            {code || "Loading…"}
          </div>
          <button
            className="btn btn-primary"
            disabled={!code}
            onClick={() => void navigator.clipboard.writeText(code)}
          >
            <Copy size={14} /> Copy code
          </button>
          <button
            className="btn btn-secondary"
            style={{ marginLeft: 8 }}
            disabled={!code}
            onClick={() => void navigator.clipboard.writeText(url)}
          >
            <Copy size={14} /> Copy invite link
          </button>
          <p style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 0 }}>
            Current reward: {reward} dashboard-access days per successful registration.
          </p>
        </section>
        <section className="card" style={{ padding: 22 }}>
          <h2 style={{ marginTop: 0, fontSize: 18 }}>
            <Users size={17} style={{ verticalAlign: "-3px" }} /> People referred ({rows.length})
          </h2>
          {rows.length ? (
            rows.map((r) => (
              <div
                key={r.id}
                style={{
                  padding: "12px 0",
                  borderTop: "1px solid var(--border-subtle)",
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 12,
                  flexWrap: "wrap",
                }}
              >
                <span className="mono">{maskEmail(r.email)}</span>
                <span style={{ color: "var(--text-muted)", fontSize: 13 }}>
                  {r.reward_days} days · {new Date(r.created_at).toLocaleDateString()}
                </span>
              </div>
            ))
          ) : (
            <p style={{ color: "var(--text-muted)" }}>No registrations have used your code yet.</p>
          )}
        </section>
      </main>
    </div>
  );
}
