import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, KeyRound, Lock, ShieldCheck, UserPlus } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { SiteLogo, useSiteBranding } from "@/components/owlcast/OwlBrand";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "Sign In — Nyxhost" },
      {
        name: "description",
        content: "Create a free Nyxhost account or sign in to manage Discord campaigns.",
      },
      { property: "og:title", content: "Sign In — Nyxhost" },
      {
        property: "og:description",
        content: "Free registration for the Nyxhost Discord Campaign Bench.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: LoginPage,
});

function LoginPage() {
  const navigate = useNavigate();
  const branding = useSiteBranding();
  const [mode, setMode] = useState<"signin" | "signup">("signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [referralCode, setReferralCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get("ref");
    if (ref) setReferralCode(ref.toUpperCase());
    void supabase.auth.getUser().then(({ data }) => {
      if (data.user) {
        void navigate({ to: "/dashboard" });
      }
    });
  }, [navigate]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (mode === "signup") {
        const normalizedEmail = email.trim().toLowerCase();
        const [localPart = "", domain = ""] = normalizedEmail.split("@");
        const supportedDomain = domain === "gmail.com" || /^(outlook|hotmail|live|msn)\.[a-z.]+$/.test(domain);
        if (!supportedDomain || localPart.includes("+") || localPart.includes(".")) {
          setError("Use a supported Gmail or Microsoft email address. Plus aliases and dotted local-part aliases are not supported.");
          return;
        }
        if (password.length < 8) {
          setError("Password must be at least 8 characters.");
          return;
        }
        if (password !== confirmPassword) {
          setError("Passwords do not match.");
          return;
        }
        const { data, error: authError } = await supabase.auth.signUp({
          email: email.trim().toLowerCase(),
          password,
          options: { data: { name: email.trim().split("@")[0], referral_code: referralCode.trim().toUpperCase() } },
        });
        if (authError) {
          setError(authError.message || "Account creation failed.");
          return;
        }
        if (!data.session) {
          setError("Account created. Confirm your email if required, then sign in.");
          setMode("signin");
          return;
        }
      } else {
        const { error: authError } = await supabase.auth.signInWithPassword({
          email: email.trim().toLowerCase(),
          password,
        });
        if (authError) {
          setError(authError.message || "Invalid email or password.");
          return;
        }
      }
      await navigate({ to: "/dashboard" });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Sign in failed.";
      setError(message === "Failed to fetch" ? "Cannot reach Nyxhost local API. Keep app.py running and open the site using the same device/network address." : message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-card anim-fade-up">
        <Link to="/" className="btn btn-secondary btn-sm" style={{ marginBottom: 18 }}>
          <ArrowLeft size={13} />
          Back to Home
        </Link>

        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 18 }}>
          <SiteLogo size={40} logo={branding.logo} />
          <div>
            <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: "-0.02em" }}>{branding.name}</div>
            <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
              Automated Discord Campaign Bench
            </div>
          </div>
        </div>

        <div className="pill-tag" style={{ marginBottom: 14 }}>
          {mode === "signup" ? <UserPlus size={12} /> : <KeyRound size={12} />}
          {mode === "signup" ? "Free Account Registration" : "Account Sign In"}
        </div>
        <h1 style={{ fontSize: 22, fontWeight: 700, margin: "0 0 6px", letterSpacing: "-0.02em" }}>
          {mode === "signup" ? "Create Your Account" : "Welcome Back"}
        </h1>
        <p style={{ fontSize: 13.5, color: "var(--text-secondary)", margin: "0 0 20px", lineHeight: 1.5 }}>
          {mode === "signup"
            ? "Create a free account with your email and password. No invite required."
            : "Sign in with your email and password to open your dashboard."}
        </p>

        {error && <div className="error-banner">{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label">Email Address</label>
            <input
              type="email"
              className="input"
              placeholder="name@gmail.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div className="form-group">
            <label className="form-label">Password</label>
            <input
              type="password"
              className="input"
              placeholder="••••••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          {mode === "signup" && (
            <div className="form-group">
              <label className="form-label">Referral Code <span style={{color:"var(--text-muted)"}}>(optional)</span></label>
              <input className="input" placeholder="Enter referral code" value={referralCode} onChange={e=>setReferralCode(e.target.value.toUpperCase())} maxLength={16} autoCapitalize="characters" />
            </div>
          )}
          {mode === "signup" && (
            <div className="form-group">
              <label className="form-label">Confirm Password</label>
              <input type="password" className="input" placeholder="Re-enter your password"
                value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)}
                minLength={8} required />
            </div>
          )}
          <button
            type="submit"
            className="btn btn-primary"
            style={{ width: "100%", padding: "11px 16px" }}
            disabled={busy}
          >
            {busy ? (mode === "signup" ? "Creating account…" : "Signing in…") : (mode === "signup" ? "Create Free Account" : "Sign In")}
            <ArrowRight size={16} />
          </button>
        </form>

        <div
          style={{
            marginTop: 20,
            paddingTop: 16,
            borderTop: "1px solid var(--border-subtle)",
            display: "flex",
            flexDirection: "column",
            gap: 8,
            fontSize: 12,
            color: "var(--text-muted)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Lock size={14} color="#818cf8" />
            <span>Your Discord tokens stay encrypted and private.</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <ShieldCheck size={14} color="#4ade80" />
            <span>Your account and data are protected by authenticated access controls.</span>
          </div>
          <div style={{ marginTop: 4 }}>
            {mode === "signup" ? "Already have an account? " : "New to Nyxhost? "}
            <button type="button" onClick={() => { setMode(mode === "signup" ? "signin" : "signup"); setError(""); }}
              style={{ color: "#60a5fa", background: "none", border: 0, padding: 0, cursor: "pointer", textDecoration: "underline" }}>
              {mode === "signup" ? "Sign in" : "Create a free account"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}