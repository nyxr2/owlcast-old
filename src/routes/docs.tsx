import { createFileRoute } from "@tanstack/react-router";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Hash,
  KeyRound,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import { useState } from "react";
import { WandIcon, useSiteBranding } from "@/components/owlcast/OwlBrand";
import { PublicNavbar } from "@/components/owlcast/PublicNavbar"
import { SiteFooter } from "@/components/owlcast/SiteFooter";

const DOC_SECTIONS = [
  { id: "overview", label: "Overview" },
  { id: "token", label: "Discord Token" },
  { id: "channels", label: "Channel IDs" },
  { id: "campaigns", label: "Campaigns" },
  { id: "safety", label: "Account Safety" },
  { id: "telemetry", label: "Logs & Telemetry" },
] as const;

export const Route = createFileRoute("/docs")({
  head: () => ({
    meta: [
      { title: "Documentation — Nyxhost" },
      {
        name: "description",
        content:
          "Official Nyxhost guide: connect your Discord token safely, find target channel IDs, configure spintax campaigns, and monitor telemetry.",
      },
      { property: "og:title", content: "Nyxhost Documentation" },
      {
        property: "og:description",
        content:
          "Everything you need to connect your Discord account, target channels, configure safe delays, and monitor live campaign telemetry.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: DocsPage,
});

function DocsPage() {
  const branding = useSiteBranding();
  const [active, setActive] = useState("overview");

  function scrollToSection(id: string) {
    setActive(id);
    const el = document.getElementById(`doc-${id}`);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className="app-shell">
      <PublicNavbar page="docs" />
      <main className="main-container" style={{ maxWidth: 920 }}>
        <section className="card card-highlight">
          <div className="pill-tag">
            <WandIcon size={13} />
            Official Guide
          </div>
          <h1 className="card-title" style={{ fontSize: 26, marginBottom: 6 }}>
            Nyxhost Documentation
          </h1>
          <p className="card-subtitle" style={{ marginBottom: 16 }}>
            Everything you need to connect your Discord account, target channels, configure safe
            delays, and monitor live campaign telemetry.
          </p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {DOC_SECTIONS.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`nav-pill ${active === s.id ? "active" : ""}`}
                style={{ border: "1px solid var(--border-subtle)", fontSize: 12.5, padding: "6px 12px" }}
                onClick={() => scrollToSection(s.id)}
              >
                {s.label}
              </button>
            ))}
          </div>
        </section>

        <section id="doc-overview" className="card">
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
            <Sparkles size={18} color="#818cf8" />
            <h2 className="card-title">1. Overview &amp; Free Registration</h2>
          </div>
          <p className="card-subtitle" style={{ marginBottom: 12 }}>
            Nyxhost is a free automated Discord campaign tool powered by encrypted local/self-hosted
            storage and live campaign controls.
          </p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10 }}>
            <div className="account-item" style={{ flexDirection: "column", alignItems: "flex-start", gap: 4 }}>
              <strong style={{ fontSize: 13.5 }}>Free Account Registration</strong>
              <span className="account-sub" style={{ whiteSpace: "normal" }}>
                Create an account using your email address and password. No invite is required.
              </span>
            </div>
            <div className="account-item" style={{ flexDirection: "column", alignItems: "flex-start", gap: 4 }}>
              <strong style={{ fontSize: 13.5 }}>Account Access</strong>
              <span className="account-sub" style={{ whiteSpace: "normal" }}>
                Every registered account receives the free feature set with no expiration date.
              </span>
            </div>
            <div className="account-item" style={{ flexDirection: "column", alignItems: "flex-start", gap: 4 }}>
              <strong style={{ fontSize: 13.5 }}>Encrypted Vault</strong>
              <span className="account-sub" style={{ whiteSpace: "normal" }}>
                All Discord tokens are encrypted with AES-256-GCM before storage and masked in the UI.
              </span>
            </div>
          </div>
        </section>

        <section id="doc-token" className="card">
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
            <KeyRound size={18} color="#60a5fa" />
            <h2 className="card-title">2. Adding Your Discord Account</h2>
          </div>
          <p className="card-subtitle" style={{ marginBottom: 12 }}>
            Click <strong>Add Discord Account</strong> on your dashboard and paste your Discord
            token. Nyxhost immediately validates it via Discord&apos;s{" "}
            <span className="mono">/users/@me</span> endpoint.
          </p>
          <ol style={{ margin: "0 0 12px", paddingLeft: 20, color: "var(--text-secondary)", fontSize: 13.5, lineHeight: 1.75 }}>
            <li>Open Discord in your desktop browser (Chrome, Edge, or Brave).</li>
            <li>Press <span className="mono">F12</span> (or <span className="mono">Ctrl+Shift+I</span>) and open the <strong>Network</strong> tab.</li>
            <li>Switch channels or send a test message, then click any <span className="mono">messages</span> or <span className="mono">@me</span> request.</li>
            <li>Under <strong>Request Headers</strong>, copy the <span className="mono">authorization</span> value and paste it into Nyxhost.</li>
          </ol>
          <div
            style={{
              padding: "10px 12px",
              borderRadius: 8,
              background: "rgba(245, 158, 11, 0.08)",
              border: "1px solid rgba(245, 158, 11, 0.25)",
              color: "#fcd34d",
              fontSize: 12.5,
              display: "flex",
              alignItems: "center",
              gap: 8,
            }}
          >
            <AlertTriangle size={15} style={{ flexShrink: 0 }} />
            <span>
              Never share your Discord token with anyone. If you change your Discord password, your
              old token expires—use the Re-verify button or re-add the new token.
            </span>
          </div>
        </section>

        <section id="doc-channels" className="card">
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
            <Hash size={18} color="#4ade80" />
            <h2 className="card-title">3. Finding Target Channel IDs</h2>
          </div>
          <ol style={{ margin: "0 0 12px", paddingLeft: 20, color: "var(--text-secondary)", fontSize: 13.5, lineHeight: 1.75 }}>
            <li>Open Discord → <strong>User Settings → Advanced</strong> and turn on <strong>Developer Mode</strong>.</li>
            <li>Right-click any text channel you want to target and select <strong>Copy Channel ID</strong>.</li>
            <li>Paste one channel ID per line inside <strong>Create Campaign → Target Channels</strong>.</li>
          </ol>
          <div className="account-item" style={{ flexDirection: "column", alignItems: "flex-start", gap: 4 }}>
            <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Example Target Channels input:</span>
            <code className="mono" style={{ fontSize: 12.5, color: "#93c5fd" }}>
              123456789012345678
              <br />
              987654321098765432
            </code>
          </div>
        </section>

        <section id="doc-campaigns" className="card">
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
            <Zap size={18} color="#fbbf24" />
            <h2 className="card-title">4. Creating &amp; Controlling Campaigns</h2>
          </div>
          <ul style={{ margin: 0, paddingLeft: 20, color: "var(--text-secondary)", fontSize: 13.5, lineHeight: 1.8 }}>
            <li>
              <strong>Rotation vs. Sequence:</strong> Add up to 10 message variations.{" "}
              <em>Rotation</em> picks a random variation each run; <em>Sequence</em> cycles through them in order.
            </li>
            <li>
              <strong>Delay &amp; Daily Send Window:</strong> Set your interval in Seconds, Minutes,
              or Hours, and optionally restrict sending to specific hours of the day.
            </li>
            <li>
              <strong>Live Controls:</strong> Use <strong>Start / Pause</strong> to toggle the loop,{" "}
              <strong>Run Now</strong> to fire an immediate test send, or <strong>Edit</strong> to
              update messages, channels, or timing without losing your sent count.
            </li>
          </ul>
        </section>

        <section id="doc-safety" className="card">
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
            <ShieldCheck size={18} color="#4ade80" />
            <h2 className="card-title">5. Account Safety &amp; Best Practices</h2>
          </div>
          <div style={{ display: "grid", gap: 10 }}>
            <div className="account-item">
              <div>
                <div className="account-name">Per-Account Rate Gate</div>
                <div className="account-sub" style={{ whiteSpace: "normal" }}>
                  Even if you run multiple campaigns on one Discord account, Nyxhost spaces requests
                  sequentially so sends never collide.
                </div>
              </div>
              <CheckCircle2 size={16} color="#4ade80" />
            </div>
            <div className="account-item">
              <div>
                <div className="account-name">Interval Jitter (±20% default) &amp; Typing Pulse</div>
                <div className="account-sub" style={{ whiteSpace: "normal" }}>
                  Randomizes wait times and triggers a realistic typing indicator before every message.
                </div>
              </div>
              <CheckCircle2 size={16} color="#4ade80" />
            </div>
            <div className="account-item">
              <div>
                <div className="account-name">429 Backoff &amp; Captcha Circuit Breaker</div>
                <div className="account-sub" style={{ whiteSpace: "normal" }}>
                  Honors Discord&apos;s <span className="mono">Retry-After</span> cooldowns
                  automatically, and pauses the campaign immediately if a{" "}
                  <span className="mono">401</span> or captcha challenge appears.
                </div>
              </div>
              <CheckCircle2 size={16} color="#4ade80" />
            </div>
          </div>
          <p className="card-subtitle" style={{ marginTop: 12 }}>
            <strong>Recommended intervals:</strong> Use <strong>2–5 minutes</strong> or longer in
            active public servers, and enable multiple message variations to avoid duplicate-spam
            detection.
          </p>
        </section>

        <section id="doc-telemetry" className="card">
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
            <Activity size={18} color="#818cf8" />
            <h2 className="card-title">6. Live Telemetry &amp; Activity Logs</h2>
          </div>
          <p className="card-subtitle" style={{ marginBottom: 0 }}>
            Every campaign card tracks total <strong>Sent</strong> messages and a live{" "}
            <strong>Next</strong> run countdown. Open the <strong>Activity Logs</strong> tab to
            inspect per-channel delivery timestamps, rate-limit backoffs, or clear old logs.
          </p>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}