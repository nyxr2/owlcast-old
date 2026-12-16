import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Copy, KeyRound, Shield } from "lucide-react";
import { AppShellHeader } from "@/components/owlcast/AppShellHeader";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated/account")({ component: AccountPage });

function AccountPage() {
  const [userId, setUserId] = useState("");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [createdAt, setCreatedAt] = useState("");
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [plan, setPlan] = useState("FREE");
  const [expiresAt, setExpiresAt] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;
      setUserId(user.id);
      setEmail(user.email || "");
      setCreatedAt(user.created_at || "");
      const metaName = (user.user_metadata as { name?: string } | undefined)?.name;
      const { data: profile } = await (supabase as any)
        .from("profiles")
        .select("name,email,created_at,plan,expires_at")
        .eq("id", user.id)
        .maybeSingle();
      setName(profile?.name || metaName || user.email?.split("@")[0] || "User");
      if (profile?.email) setEmail(profile.email);
      if (profile?.created_at) setCreatedAt(profile.created_at);
      if (profile?.plan) setPlan(String(profile.plan).toUpperCase());
      setExpiresAt(profile?.expires_at || null);
    })();
  }, []);

  async function changePassword() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (!oldPassword || !newPassword) throw new Error("Enter current and new password.");
      if (newPassword.length < 8) throw new Error("New password must be at least 8 characters.");
      if (newPassword !== confirmPassword) throw new Error("New password and confirmation do not match.");
      const { error: signErr } = await supabase.auth.signInWithPassword({
        email,
        password: oldPassword,
      });
      if (signErr) throw new Error("Current password is incorrect.");
      const { error: updErr } = await supabase.auth.updateUser({ password: newPassword });
      if (updErr) throw new Error(updErr.message || "Could not update password.");
      setOldPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setMessage("Password updated.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Password change failed.");
    } finally {
      setBusy(false);
    }
  }

  async function copySecurityCode() {
    if (!userId) return;
    await navigator.clipboard.writeText(userId);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="app-shell">
      <AppShellHeader />
      <main className="main-container" style={{ paddingBottom: 40 }}>
        <section className="card" style={{ padding: 22, marginBottom: 14 }}>
          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:10,flexWrap:"wrap"}}>
            <h2 style={{ marginTop: 0, fontSize: 17, marginBottom: 0 }}>Profile</h2>
            <span className="pill-tag" style={{
              background: plan !== "FREE" ? "rgba(245,158,11,0.16)" : "rgba(148,163,184,0.12)",
              color: plan !== "FREE" ? "#fbbf24" : "var(--text-secondary)",
              borderColor: plan !== "FREE" ? "rgba(245,158,11,0.4)" : "var(--border-subtle)",
            }}>{plan === "FREE" || !plan ? "Free user" : `Paid · ${plan}`}{expiresAt ? ` · until ${new Date(expiresAt).toLocaleDateString()}` : ""}</span>
          </div>
          <div className="form-group">
            <label className="form-label">Name</label>
            <input className="input" value={name} readOnly />
          </div>
          <div className="form-group">
            <label className="form-label">Email</label>
            <input className="input" value={email} readOnly />
          </div>
          <div className="form-group">
            <label className="form-label">Account created</label>
            <input
              className="input"
              value={createdAt ? new Date(createdAt).toLocaleString() : "—"}
              readOnly
            />
          </div>
        </section>

        <section className="card" style={{ padding: 22, marginBottom: 14 }}>
          <h2 style={{ marginTop: 0, fontSize: 17 }}>
            <KeyRound size={16} style={{ verticalAlign: "-3px" }} /> Change password
          </h2>
          <div className="form-group">
            <label className="form-label">Current password</label>
            <input
              className="input"
              type="password"
              autoComplete="current-password"
              value={oldPassword}
              onChange={(e) => setOldPassword(e.target.value)}
            />
          </div>
          <div className="form-group">
            <label className="form-label">New password</label>
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>
          <div className="form-group">
            <label className="form-label">Confirm new password</label>
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </div>
          {error && <div className="error-banner">{error}</div>}
          {message && <div className="success-banner">{message}</div>}
          <button className="btn btn-primary" disabled={busy} onClick={() => void changePassword()}>
            {busy ? "Saving…" : "Update password"}
          </button>
        </section>

        <section className="card" style={{ padding: 22 }}>
          <h2 style={{ marginTop: 0, fontSize: 17 }}>
            <Shield size={16} style={{ verticalAlign: "-3px" }} /> Security code
          </h2>
          <p style={{ color: "var(--text-secondary)", fontSize: 13, marginTop: 0 }}>
            Use this code in support tickets or Discord so staff can identify your account. It is
            your user id.
          </p>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              flexWrap: "wrap",
              padding: "12px 14px",
              borderRadius: 10,
              background: "var(--bg-input)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <code className="mono" style={{ fontSize: 13, wordBreak: "break-all", flex: 1 }}>
              {userId || "Loading…"}
            </code>
            <button
              className="btn btn-secondary btn-sm"
              disabled={!userId}
              onClick={() => void copySecurityCode()}
            >
              <Copy size={13} /> {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}
