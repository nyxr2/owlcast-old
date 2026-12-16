import { createFileRoute } from "@tanstack/react-router";
import { Crown, Lock, MessageSquare, ShieldCheck, Sparkles, Ticket, Zap } from "lucide-react";
import { WandIcon, useSiteBranding } from "@/components/owlcast/OwlBrand";
import { PublicNavbar } from "@/components/owlcast/PublicNavbar"
import { SiteFooter } from "@/components/owlcast/SiteFooter";

const RELEASES = [
  {
    version: "v1.8",
    tag: "Fixes & UI",
    icon: ShieldCheck,
    color: "#38bdf8",
    title: "Webhook Persistence, Admin Ticket Workspace & UI Polish",
    summary:
      "Fixed campaign DM webhook persistence across restarts, upgraded the admin ticket console, and polished dashboard ergonomics.",
    items: [
      "Flushed campaign and auto-responder saves immediately to storage and synced DM Gateway listeners on startup so webhook URLs survive restarts.",
      "Added support for canary.discord.com and ptb.discord.com webhook URLs.",
      "Rebuilt the /banana Admin Tickets tab into a split-pane workspace with search, filters, multi-ticket selection, bulk close/delete, and quick reply templates.",
      "Upgrading or granting access to an existing user via tickets now preserves their current password instead of issuing a new one.",
      "Moved Nyxhost Campaigns above a smooth collapsible DM Auto-Responder dropdown and replaced all unicode emojis with crisp Lucide icons.",
    ],
  },
  {
    version: "v1.7",
    tag: "Premium",
    icon: Crown,
    color: "#fbbf24",
    title: "Discord DM Auto-Responder ($4.99 / 2 Weeks)",
    summary:
      "Launched a standalone Premium DM Auto-Responder with natural delays, per-user cooldowns, and live landing page previews.",
    items: [
      "Added per-account DM Auto-Responder for Premium users that replies only to incoming Direct Messages (never server pings).",
      "Added configurable custom auto-reply message, per-user cooldown (minimum 5 minutes), and natural typing delay.",
      "Added Premium badge on the dashboard, live animated DM preview on the landing page, and 1-click upgrade ticket flow.",
      "Lowered minimum campaign interval to 10 seconds with an explicit account-risk warning when choosing under 30 seconds.",
    ],
  },
  {
    version: "v1.6",
    tag: "Security",
    icon: ShieldCheck,
    color: "#4ade80",
    title: "Discord Account Safety & Session Hardening",
    summary: "Hardened Discord REST and Gateway requests so continuous campaigns and DM Logging stay safe.",
    items: [
      "Added full browser-matched headers and unique snowflake nonces on every message.",
      "Enforced a 30-second minimum safe interval floor and realistic 1.2s–2.8s typing simulation.",
      "Added a 3-consecutive-error circuit breaker that auto-pauses failing campaigns.",
      "Upgraded DM Gateway Identify payloads with fatal close-code stops and exponential backoff.",
    ],
  },
  {
    version: "v1.5",
    tag: "Tickets",
    icon: Ticket,
    color: "#60a5fa",
    title: "Dedicated /tickets Portal & Instant Credentials",
    summary: "Replaced external Discord DM requests with an on-site Ask Access & Support ticket system.",
    items: [
      "Added /tickets page to view all your tickets by email with automatic live refresh.",
      "Approved access tickets now display your generated email and password right in the ticket with 1-click Copy and Go to Login.",
      "Added an Admin Tickets tab in the vault with inline replies and 1-click Approve & Grant Access.",
    ],
  },
  {
    version: "v1.4",
    tag: "Feature",
    icon: MessageSquare,
    color: "#a5b4fc",
    title: "Real-Time DM & Ping Logging",
    summary: "Optional Discord webhook logging for incoming Direct Messages and direct server pings.",
    items: [
      "Added optional DM Logging Webhook URL field when creating or editing campaigns.",
      "Forwards incoming DMs (New DM) and direct @user pings (You Were Pinged) with Jump links.",
      "Automatically ignores @everyone and @here pings and includes a step-by-step Webhook guide popup.",
    ],
  },
  {
    version: "v1.3",
    tag: "Admin & Limits",
    icon: Lock,
    color: "#fbbf24",
    title: "Invite Durations & Per-User Daily Limits",
    summary: "Removed the fixed 500 daily cap in favor of Unlimited (∞) sending by default and granular admin controls.",
    items: [
      "Added time-limited invite durations (1d, 7d, 30d, Custom, or Lifetime) with automatic expiry revocation.",
      "Added per-user daily message limits configurable by the admin, with live remaining/unlimited indicators on the dashboard.",
    ],
  },
  {
    version: "v1.2",
    tag: "Performance",
    icon: Zap,
    color: "#38bdf8",
    title: "Sub-10ms Dashboard & Full Campaign Controls",
    summary: "Eliminated database roundtrip lag and wired every action on the dashboard.",
    items: [
      "Consolidated polling into a single dashboard endpoint with optimistic UI button states.",
      "Added Edit Campaign, Run Now (test send), Re-verify Account, Clear Logs, and an interactive onboarding tutorial.",
    ],
  },
  {
    version: "v1.1",
    tag: "Launch",
    icon: Sparkles,
    color: "#818cf8",
    title: "Nyxhost Core, Encryption & Multi-Language UI",
    summary: "Initial Nyxhost release with AES-256-GCM token encryption and invite-only security.",
    items: [
      "Encrypted Discord tokens at rest with AES-256-GCM and protected sessions.",
      "Launched 8-language dashboard support, mobile navigation, Docs, and FAQ pages.",
    ],
  },
] as const;

export const Route = createFileRoute("/changelog")({
  head: () => ({
    meta: [
      { title: "Changelog — Nyxhost" },
      {
        name: "description",
        content: "Release notes for Nyxhost: security upgrades, DM auto-responder, ticket portal, and dashboard updates.",
      },
      { property: "og:title", content: "Nyxhost Changelog" },
      {
        property: "og:description",
        content: "Security upgrades, performance improvements, and new features shipped to Nyxhost.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ChangelogPage,
});

function ChangelogPage() {
  const branding = useSiteBranding();
  return (
    <div className="app-shell">
      <PublicNavbar page="changelog" />
      <main className="main-container" style={{ maxWidth: 880 }}>
        <section className="card card-highlight anim-fade-up">
          <div className="pill-tag">
            <WandIcon size={13} />
            Release Notes
          </div>
          <h1 className="card-title" style={{ fontSize: 26, marginBottom: 6 }}>
            Nyxhost Changelog
          </h1>
          <p className="card-subtitle">
            Security upgrades, performance improvements, and new features shipped to Nyxhost.
          </p>
        </section>

        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {RELEASES.map((rel) => {
            const Icon = rel.icon;
            return (
              <section key={rel.version} className="card anim-fade-up">
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    flexWrap: "wrap",
                    marginBottom: 10,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <Icon size={18} color={rel.color} />
                    <h2 className="card-title" style={{ fontSize: 18 }}>
                      {rel.title}
                    </h2>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span className="pill-tag" style={{ marginBottom: 0 }}>
                      {rel.tag}
                    </span>
                    <span className="stat-chip mono" style={{ fontSize: 12 }}>
                      {rel.version}
                    </span>
                  </div>
                </div>
                <p className="card-subtitle" style={{ marginBottom: 12 }}>
                  {rel.summary}
                </p>
                <ul style={{ margin: 0, paddingLeft: 18, color: "var(--text-secondary)", fontSize: 13.5, lineHeight: 1.75 }}>
                  {rel.items.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}