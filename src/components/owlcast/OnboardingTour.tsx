import { ArrowLeft, ArrowRight, Check, Sparkles, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

const TOUR_STEPS = [
  {
    selector: '[data-tour="stats"]',
    badge: "Step 1 of 6 · Overview",
    title: "Track Campaigns & Daily Quota",
    description:
      "Monitor your active campaigns, total messages sent, and daily sending limit in real time.",
    tip: "Your daily counter resets automatically at midnight.",
  },
  {
    selector: '[data-tour="add-account"]',
    badge: "Step 2 of 6 · Discord Token",
    title: "Connect Your Discord Account",
    description:
      'Click "Add Discord Account" and paste your Discord token. Nyxhost verifies your profile and encrypts the token with AES-256-GCM.',
    tip: 'Don\'t have your token? Click "Click here to get your token" inside the popup to open the 10-second extension guide.',
  },
  {
    selector: '[data-tour="create-campaign"]',
    badge: "Step 3 of 6 · Automation",
    title: "Create Your First Campaign",
    description:
      'Click "Create Campaign" to choose your account, write rotating messages, paste Channel IDs, and set your send interval.',
    tip: "Enable Developer Mode in Discord (Settings → Advanced) to right-click any channel and Copy Channel ID.",
  },
  {
    selector: '[data-tour="campaigns-section"]',
    badge: "Step 4 of 6 · DM Logging",
    title: "Manage & Log Incoming DMs",
    description:
      'Start, pause, or test any campaign with "Run Now". Paste an optional Discord Webhook URL in a campaign to forward DMs and direct pings.',
    tip: "Webhook logs include a 1-click Jump link and ignore @everyone / @here spam.",
  },
  {
    selector: '[data-tour="auto-responder"]',
    badge: "Step 5 of 6 · Included",
    title: "DM Auto-Responder Dropdown",
    description:
      "Use the switch on this card to turn automatic replies to incoming Direct Messages on or off, and open the dropdown to set your message. Replies come after a human typing delay.",
    tip: "Replies only to DMs (never server pings) so your account never loops.",
  },
  {
    selector: '[data-tour="nav-tabs"]',
    badge: "Step 6 of 6 · Monitoring",
    title: "Logs, Safety & Replay Tour",
    description:
      "Switch between Dashboard, Activity Logs, and Account Safety anytime. You can replay this walkthrough anytime from the Tutorial button.",
    tip: "Use intervals of 30s+ for maximum account safety.",
  },
] as const;

interface SpotRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function OnboardingTour({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [stepIdx, setStepIdx] = useState(0);
  const [rect, setRect] = useState<SpotRect | null>(null);
  const step = TOUR_STEPS[stepIdx] ?? TOUR_STEPS[0];

  const measure = useCallback(() => {
    if (!open || typeof window === "undefined") return;
    const el = Array.from(document.querySelectorAll(step.selector)).find((node) => {
      const r = node.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    if (!el) {
      setRect(null);
      return;
    }
    const r = el.getBoundingClientRect();
    const pad = 8;
    setRect({
      top: Math.max(4, r.top - pad),
      left: Math.max(4, r.left - pad),
      width: Math.min(window.innerWidth - 8, r.width + pad * 2),
      height: r.height + pad * 2,
    });
  }, [open, step.selector]);

  useEffect(() => {
    if (!open) {
      setStepIdx(0);
      return;
    }
    const el = Array.from(document.querySelectorAll(step.selector)).find((node) => {
      const r = node.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    el?.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
    const t1 = setTimeout(measure, 60);
    const t2 = setTimeout(measure, 360);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [open, stepIdx, step.selector, measure]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") {
        if (stepIdx < TOUR_STEPS.length - 1) setStepIdx((i) => i + 1);
        else onClose();
      }
      if (e.key === "ArrowLeft" && stepIdx > 0) setStepIdx((i) => i - 1);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, stepIdx, onClose]);

  if (!open) return null;

  const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const cardW = Math.min(360, vw - 24);
  let placeAbove = false;
  let top = Math.max(16, vh / 2 - 120);
  let left = Math.max(12, (vw - cardW) / 2);
  let arrowLeft = cardW / 2 - 10;

  if (rect) {
    const spaceBelow = vh - (rect.top + rect.height);
    const spaceAbove = rect.top;
    placeAbove = spaceBelow < 250 && spaceAbove > spaceBelow;
    top = placeAbove ? Math.max(12, rect.top - 228) : Math.min(vh - 235, rect.top + rect.height + 16);
    const centerX = rect.left + rect.width / 2;
    left = Math.max(12, Math.min(vw - cardW - 12, centerX - cardW / 2));
    arrowLeft = Math.max(20, Math.min(cardW - 36, centerX - left - 10));
  }

  return (
    <div className="tour-root" role="dialog" aria-modal="true" aria-label="Onboarding Walkthrough">
      {rect ? (
        <>
          <div className="tour-blur-pane" style={{ top: 0, left: 0, right: 0, height: rect.top }} onClick={onClose} />
          <div className="tour-blur-pane" style={{ top: rect.top + rect.height, left: 0, right: 0, bottom: 0 }} onClick={onClose} />
          <div className="tour-blur-pane" style={{ top: rect.top, left: 0, width: rect.left, height: rect.height }} onClick={onClose} />
          <div className="tour-blur-pane" style={{ top: rect.top, left: rect.left + rect.width, right: 0, height: rect.height }} onClick={onClose} />
          <div className="tour-spotlight-box" style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }} />
        </>
      ) : (
        <div className="tour-blur-pane" style={{ inset: 0 }} onClick={onClose} />
      )}
      <div className="tour-card" style={{ top, left, width: cardW }}>
        {rect && (
          <div
            className={`tour-arrow ${placeAbove ? "tour-arrow-bottom" : "tour-arrow-top"}`}
            style={{ left: arrowLeft }}
          />
        )}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 8 }}>
          <span className="pill-tag" style={{ marginBottom: 0 }}>
            <Sparkles size={11} />
            {step.badge}
          </span>
          <button type="button" className="icon-btn" style={{ width: 26, height: 26 }} onClick={onClose} aria-label="Close tutorial">
            <X size={14} />
          </button>
        </div>
        <h3 style={{ fontSize: 16, fontWeight: 700, margin: "0 0 6px", color: "var(--text-primary)" }}>
          {step.title}
        </h3>
        <p style={{ fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.5, margin: "0 0 10px" }}>
          {step.description}
        </p>
        <div
          style={{
            fontSize: 12,
            color: "#93c5fd",
            background: "rgba(59, 130, 246, 0.1)",
            border: "1px solid rgba(59, 130, 246, 0.25)",
            borderRadius: 8,
            padding: "7px 10px",
            lineHeight: 1.45,
            marginBottom: 14,
          }}
        >
          {step.tip}
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
            {TOUR_STEPS.map((_, idx) => (
              <button
                key={idx}
                type="button"
                aria-label={`Go to step ${idx + 1}`}
                onClick={() => setStepIdx(idx)}
                style={{
                  width: idx === stepIdx ? 18 : 7,
                  height: 7,
                  borderRadius: 999,
                  border: "none",
                  padding: 0,
                  cursor: "pointer",
                  background: idx === stepIdx ? "#3b82f6" : "rgba(255,255,255,0.2)",
                  transition: "all 0.25s ease",
                }}
              />
            ))}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            {stepIdx > 0 ? (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setStepIdx((i) => i - 1)}>
                <ArrowLeft size={13} />
                Back
              </button>
            ) : (
              <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
                Skip
              </button>
            )}
            {stepIdx < TOUR_STEPS.length - 1 ? (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setStepIdx((i) => i + 1)}>
                Next
                <ArrowRight size={13} />
              </button>
            ) : (
              <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
                <Check size={13} />
                Finish
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}