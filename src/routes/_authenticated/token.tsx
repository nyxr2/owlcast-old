import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  KeyRound,
  Monitor,
  MousePointer,
  Pause,
  Play,
  Puzzle,
  ShieldCheck,
  Smartphone,
  Terminal,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { SiteLogo, useSiteBranding } from "@/components/owlcast/OwlBrand";
import type { DiscordAccountItem } from "@/lib/owlcast-types";
import { addAccountFn } from "@/server/dashboard.functions";

const EXTENSION_URL =
  "https://chromewebstore.google.com/detail/discord-get-user-token/accgjfooejbpdchkfpngkjjdekkcbnfd";

const CONSOLE_SNIPPET =
  "(webpackChunkdiscord_app.push([[''],{},e=>{m=[];for(let c in e.c)m.push(e.c[c])}]),m).find(m=>m?.exports?.default?.getToken!==void 0).exports.default.getToken()";

const DESKTOP_STEPS = [
  {
    id: 1,
    title: "Install the Chrome Extension",
    points: [
      "Open the Discord Get User Token extension in Chrome Web Store.",
      'Click "Add to Chrome" and pin the puzzle/extension icon to your toolbar.',
    ],
    badge: "Step 1 · Install",
  },
  {
    id: 2,
    title: "Open & Log In to discord.com",
    points: [
      "Make sure you are signed in to your account on discord.com.",
      "Keep the discord.com tab open, then click the Extension icon in your top-right toolbar.",
    ],
    badge: "Step 2 · Open Discord",
  },
  {
    id: 3,
    title: 'Click "Get Token" & Copy',
    points: [
      'Inside the extension popup, click the blue "Get Token" button.',
      "Your token appears in the box — copy it and paste it below. (If it shows NULL, reload discord.com and click again.)",
    ],
    badge: "Step 3 · Copy Token",
  },
] as const;

export const Route = createFileRoute("/_authenticated/token")({
  head: () => ({
    meta: [
      { title: "Token Guide — Nyxhost" },
      {
        name: "description",
        content: "Animated member-only guide to connecting your Discord token with AES-256-GCM encryption.",
      },
      { property: "og:title", content: "Discord Token Guide — Nyxhost" },
      {
        property: "og:description",
        content: "Connect your Discord account to Nyxhost in 10 seconds.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: TokenGuidePage,
});

function TokenGuidePage() {
  const branding = useSiteBranding();
  const [mode, setMode] = useState<"desktop" | "mobile">("desktop");
  const [step, setStep] = useState(0);
  const [autoPlay, setAutoPlay] = useState(true);
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [connected, setConnected] = useState<DiscordAccountItem | null>(null);

  const addAccount = useServerFn(addAccountFn);

  useEffect(() => {
    if (!autoPlay || mode !== "desktop") return;
    const timer = setInterval(() => setStep((s) => (s + 1) % DESKTOP_STEPS.length), 3200);
    return () => clearInterval(timer);
  }, [autoPlay, mode]);

  async function copySnippet() {
    try {
      await navigator.clipboard.writeText(CONSOLE_SNIPPET);
      setCopiedSnippet(true);
      setTimeout(() => setCopiedSnippet(false), 2000);
    } catch {
      // ignore
    }
  }

  async function handleConnect(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await addAccount({ data: { token: token.trim() } });
      setConnected(res.account);
      setToken("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to verify Discord token.");
    } finally {
      setBusy(false);
    }
  }

  const cursorPos =
    step === 0
      ? { top: "14%", left: "78%" }
      : step === 1
        ? { top: "12%", left: "89%" }
        : { top: "63%", left: "68%" };

  return (
    <div className="app-shell">
      <header className="navbar">
        <div className="navbar-inner">
          <div className="nav-left">
            <Link to="/dashboard" className="brand">
              <SiteLogo size={30} logo={branding.logo} />
              <span>{branding.name}</span>
            </Link>
            <span className="pill-tag" style={{ marginBottom: 0 }}>
              <KeyRound size={12} />
              Token Guide
            </span>
          </div>
          <div className="nav-right">
            <Link to="/dashboard" className="btn btn-secondary btn-sm">
              <ArrowLeft size={14} />
              Back to Dashboard
            </Link>
          </div>
        </div>
      </header>

      <main className="main-container" style={{ maxWidth: 1020 }}>
        <section className="card card-highlight anim-fade-up">
          <div className="card-header" style={{ marginBottom: 10 }}>
            <div>
              <div className="pill-tag" style={{ marginBottom: 8 }}>
                <ShieldCheck size={12} />
                Encrypted with AES-256-GCM · Member-Only Guide
              </div>
              <h1 className="card-title" style={{ fontSize: 22 }}>
                How to Get Your Discord Token in 10 Seconds
              </h1>
              <p className="card-subtitle">
                Use the 1-click Chrome extension on PC, or the Console snippet on mobile/Kiwi
                Browser, then paste your token below.
              </p>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className={`btn btn-sm ${mode === "desktop" ? "btn-primary" : "btn-secondary"}`}
                onClick={() => setMode("desktop")}
              >
                <Monitor size={14} />
                PC (Extension)
              </button>
              <button
                type="button"
                className={`btn btn-sm ${mode === "mobile" ? "btn-primary" : "btn-secondary"}`}
                onClick={() => setMode("mobile")}
              >
                <Smartphone size={14} />
                Phone / Console
              </button>
            </div>
          </div>
        </section>

        {mode === "desktop" ? (
          <section
            className="card anim-fade-up"
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(min(300px, 100%), 1fr))",
              gap: 22,
              alignItems: "center",
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8, marginBottom: 2 }}>
                <a
                  href={EXTENSION_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-primary btn-sm"
                >
                  <Puzzle size={13} />
                  Install Discord Get User Token
                  <ExternalLink size={12} />
                </a>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setAutoPlay((v) => !v)}
                >
                  {autoPlay ? <Pause size={12} /> : <Play size={12} />}
                  {autoPlay ? "Pause" : "Auto-Play"}
                </button>
              </div>
              {DESKTOP_STEPS.map((item, idx) => {
                const isCurrent = step === idx;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setAutoPlay(false);
                      setStep(idx);
                    }}
                    style={{
                      textAlign: "left",
                      padding: "13px 15px",
                      borderRadius: 11,
                      cursor: "pointer",
                      border: isCurrent
                        ? "1px solid rgba(96, 165, 250, 0.7)"
                        : "1px solid var(--border-subtle)",
                      background: isCurrent
                        ? "rgba(59, 130, 246, 0.1)"
                        : "rgba(255, 255, 255, 0.02)",
                      transition: "all 0.25s ease",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 6 }}>
                      <span style={{ fontWeight: 700, fontSize: 14, color: "var(--text-primary)" }}>
                        {item.id}. {item.title}
                      </span>
                      <span className="pill-tag" style={{ marginBottom: 0, fontSize: 10.5 }}>
                        {item.badge}
                      </span>
                    </div>
                    <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: "var(--text-secondary)", lineHeight: 1.55 }}>
                      {item.points.map((pt, pIdx) => (
                        <li key={pIdx}>{pt}</li>
                      ))}
                    </ul>
                  </button>
                );
              })}
            </div>

            <div
              style={{
                position: "relative",
                background: "#0b0c12",
                border: "1px solid #242636",
                borderRadius: 14,
                overflow: "hidden",
                boxShadow: "0 18px 40px rgba(0, 0, 0, 0.45)",
                minHeight: 300,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  padding: "9px 12px",
                  background: "#131520",
                  borderBottom: "1px solid #232535",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                  <span style={{ width: 9, height: 9, borderRadius: "50%", background: "#ef4444" }} />
                  <span style={{ width: 9, height: 9, borderRadius: "50%", background: "#f59e0b" }} />
                  <span style={{ width: 9, height: 9, borderRadius: "50%", background: "#22c55e" }} />
                </div>
                <div
                  className="mono"
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    fontSize: 11,
                    color: "#d4d4d8",
                    background: "#0b0c12",
                    padding: "3px 10px",
                    borderRadius: 6,
                    border: step === 0 ? "1px solid #60a5fa" : "1px solid #232535",
                  }}
                >
                  <Globe size={11} color="#60a5fa" />
                  {step === 0 ? "chromewebstore.google.com" : "discord.com/channels/@me"}
                </div>
                <div
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "4px 7px",
                    borderRadius: 6,
                    background: step >= 1 ? "rgba(88, 101, 242, 0.24)" : "rgba(255,255,255,0.04)",
                    border: step === 1 ? "1px solid #818cf8" : "1px solid #2a2d3d",
                    boxShadow: step === 1 ? "0 0 14px rgba(88, 101, 242, 0.55)" : "none",
                    transition: "all 0.3s ease",
                  }}
                >
                  <Puzzle size={13} color="#a5b4fc" />
                </div>
              </div>

              <div style={{ position: "relative", padding: 16, minHeight: 256, background: "#0e1018" }}>
                <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 10 }}>
                  {step === 0
                    ? 'Chrome Web Store -> Add "Discord Get User Token"'
                    : "Logged in as @your_account on discord.com"}
                </div>
                {step === 0 && (
                  <div
                    style={{
                      padding: 14,
                      borderRadius: 10,
                      background: "#141724",
                      border: "1px solid #262a3d",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13.5 }}>Discord Get User Token</div>
                      <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                        Chrome Web Store Extension
                      </div>
                    </div>
                    <span style={{ padding: "6px 12px", borderRadius: 8, background: "#2563eb", color: "#fff", fontSize: 12, fontWeight: 600 }}>
                      Add to Chrome
                    </span>
                  </div>
                )}
                {step >= 1 && (
                  <div
                    className="anim-fade-up"
                    style={{
                      marginLeft: "auto",
                      maxWidth: 250,
                      background: "#2b2d31",
                      border: "2px solid #5865F2",
                      borderRadius: 10,
                      padding: 14,
                      boxShadow: "0 16px 36px rgba(0, 0, 0, 0.6)",
                    }}
                  >
                    <div style={{ fontSize: 11, fontWeight: 700, color: "#dbdee1", marginBottom: 6, letterSpacing: "0.03em" }}>
                      DISCORD TOKEN
                    </div>
                    <div
                      className="mono"
                      style={{
                        height: 34,
                        borderRadius: 6,
                        background: "#1e1f22",
                        border: step === 2 ? "1px solid #4ade80" : "1px solid #141518",
                        display: "flex",
                        alignItems: "center",
                        padding: "0 10px",
                        fontSize: 11.5,
                        color: step === 2 ? "#4ade80" : "#71717a",
                        transition: "all 0.3s ease",
                        marginBottom: 10,
                      }}
                    >
                      {step === 2 ? "MTIzNDU2Nzg5MDEyMzQ1..." : "Click Get Token below"}
                    </div>
                    <div
                      style={{
                        width: "100%",
                        textAlign: "center",
                        padding: "8px 12px",
                        borderRadius: 6,
                        background: "#5865F2",
                        color: "#ffffff",
                        fontSize: 12.5,
                        fontWeight: 600,
                        boxShadow: step === 2 ? "0 0 18px rgba(88, 101, 242, 0.7)" : "none",
                        transform: step === 2 ? "scale(0.97)" : "scale(1)",
                        transition: "all 0.25s ease",
                      }}
                    >
                      Get Token
                    </div>
                    <div style={{ fontSize: 10, color: "#949ba4", marginTop: 8, lineHeight: 1.35 }}>
                      If it shows NULL, reload discord.com or open your Profile page.
                    </div>
                  </div>
                )}
              </div>

              <div
                aria-hidden="true"
                style={{
                  position: "absolute",
                  top: cursorPos.top,
                  left: cursorPos.left,
                  transition:
                    "top 0.55s cubic-bezier(0.22, 1, 0.36, 1), left 0.55s cubic-bezier(0.22, 1, 0.36, 1)",
                  pointerEvents: "none",
                  zIndex: 10,
                  filter: "drop-shadow(0 4px 10px rgba(0, 0, 0, 0.75))",
                }}
              >
                <MousePointer size={22} color="#ffffff" fill="#3b82f6" />
              </div>
            </div>
          </section>
        ) : (
          <section className="card anim-fade-up">
            <div className="card-header" style={{ marginBottom: 12 }}>
              <div>
                <h2 className="card-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <Terminal size={17} color="#60a5fa" />
                  1-Line Console Snippet (Phone / Kiwi Browser)
                </h2>
                <p className="card-subtitle">
                  On a phone, open Discord in <strong>Kiwi Browser</strong> (Android) or desktop
                  Chrome Console, paste this snippet, and press Enter to print your token immediately.
                </p>
              </div>
              <button type="button" className="btn btn-primary btn-sm" onClick={copySnippet}>
                {copiedSnippet ? <Check size={13} /> : <Copy size={13} />}
                {copiedSnippet ? "Copied!" : "Copy Snippet"}
              </button>
            </div>
            <pre
              className="mono"
              style={{
                background: "#0b0c12",
                border: "1px solid #242636",
                borderRadius: 10,
                padding: "12px 14px",
                fontSize: 11.5,
                color: "#93c5fd",
                overflowX: "auto",
                margin: 0,
              }}
            >
              {CONSOLE_SNIPPET}
            </pre>
          </section>
        )}

        <section className="card anim-fade-up">
          <div className="card-header" style={{ marginBottom: 12 }}>
            <div>
              <h2 className="card-title">Paste &amp; Connect Your Token</h2>
              <p className="card-subtitle">
                Once copied, paste your token below to verify it and connect directly to your
                Nyxhost dashboard.
              </p>
            </div>
          </div>
          {error && (
            <div className="error-banner" style={{ marginBottom: 12 }}>
              {error}
            </div>
          )}
          {connected ? (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                flexWrap: "wrap",
                padding: "14px 16px",
                borderRadius: 12,
                background: "rgba(34, 197, 94, 0.1)",
                border: "1px solid rgba(34, 197, 94, 0.35)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <CheckCircle2 size={20} color="#4ade80" />
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>
                    Connected {connected.globalName || connected.username} (@{connected.username})
                  </div>
                  <div style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
                    Your Discord account is encrypted and ready for campaigns.
                  </div>
                </div>
              </div>
              <Link to="/dashboard" className="btn btn-primary btn-sm">
                Go to Dashboard
                <ArrowRight size={14} />
              </Link>
            </div>
          ) : (
            <form onSubmit={handleConnect} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <textarea
                className="textarea mono"
                rows={3}
                placeholder="Paste your copied Discord authorization token here..."
                value={token}
                onChange={(e) => setToken(e.target.value)}
                required
              />
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button type="submit" className="btn btn-primary" disabled={busy || !token.trim()}>
                  {busy ? "Verifying…" : "Verify & Connect Account"}
                </button>
              </div>
            </form>
          )}
        </section>
      </main>
    </div>
  );
}