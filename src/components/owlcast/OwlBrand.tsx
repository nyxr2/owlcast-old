import { AlertTriangle, X } from "lucide-react";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export type SiteBranding = { name: string; logo: string; ready: boolean };

export function useSiteBranding(): SiteBranding {
  const [branding, setBranding] = useState<SiteBranding>({ name: "NyxCore", logo: "/logo.png", ready: false });
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        let settings: Record<string, string> = {};
        try {
          const res = await fetch("/site-branding.json", { cache: "no-store" });
          if (res.ok) {
            const j = await res.json();
            settings = {
              site_name: String(j.site_name || ""),
              site_logo: String(j.site_logo || ""),
              theme_color: String(j.theme_color || ""),
            };
          }
        } catch { /* use DB */ }
        if (!settings.site_name && !settings.site_logo) {
          const { data, error } = await (supabase as any).from("site_settings").select("key,value");
          if (!active) return;
          if (error) throw error;
          settings = Object.fromEntries((data || []).map((row: { key: string; value: string }) => [row.key, row.value]));
        }
        if (!active) return;
        // Logo comes only from DB site_logo — never fall back to a built-in mark.
        setBranding({
          name: settings.site_name || "NyxCore",
          logo: (settings.site_logo || "/logo.png").trim(),
          ready: true,
        });
      } catch {
        if (active) setBranding((b) => ({ ...b, ready: true, logo: "" }));
      }
    };
    void load();
    window.addEventListener("owlcast:site-settings-updated", load);
    return () => {
      active = false;
      window.removeEventListener("owlcast:site-settings-updated", load);
    };
  }, []);
  return branding;
}

export function SiteLogo({ size = 30, logo = "" }: { size?: number; logo?: string }) {
  // Only render the database logo. No built-in/old logo fallback.
  if (!logo) {
    return (
      <span
        aria-hidden="true"
        style={{
          width: size,
          height: size,
          borderRadius: Math.max(6, Math.round(size * 0.23)),
          flex: "0 0 auto",
          background: "var(--bg-input)",
          border: "1px solid var(--border-subtle)",
          display: "inline-block",
        }}
      />
    );
  }
  return (
    <img
      src={logo}
      alt=""
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        objectFit: "contain",
        borderRadius: Math.max(6, Math.round(size * 0.23)),
        flex: "0 0 auto",
      }}
    />
  );
}

export function OwlLogo({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <rect width="40" height="40" rx="10" fill="#14141d" stroke="#2d2b45" strokeWidth="1.2" />
      <path
        d="M11 16L20 5L29 16H11Z"
        fill="#4f46e5"
        stroke="#818cf8"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path d="M8 16.5H32" stroke="#a5b4fc" strokeWidth="1.8" strokeLinecap="round" />
      <path
        d="M12 18.5C12 25 15.5 31 20 33C24.5 31 28 25 28 18.5"
        fill="#1e1b2e"
        stroke="#6366f1"
        strokeWidth="1.5"
      />
      <circle cx="16.2" cy="22.5" r="2.7" fill="#0f172a" stroke="#60a5fa" strokeWidth="1.3" />
      <circle cx="23.8" cy="22.5" r="2.7" fill="#0f172a" stroke="#60a5fa" strokeWidth="1.3" />
      <circle cx="16.2" cy="22.5" r="1.1" fill="#93c5fd" />
      <circle cx="23.8" cy="22.5" r="1.1" fill="#93c5fd" />
      <path d="M18.5 25.5L20 28L21.5 25.5H18.5Z" fill="#f59e0b" />
    </svg>
  );
}

export function WandIcon({ size = 15 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M15 4V2" />
      <path d="M15 16v-2" />
      <path d="M8 9h2" />
      <path d="M20 9h2" />
      <path d="M17.8 11.8 19 13" />
      <path d="M15 9h0" />
      <path d="M17.8 6.2 19 5" />
      <path d="m3 21 9-9" />
      <path d="M12.2 6.2 11 5" />
    </svg>
  );
}

export function CircuitLoader({
  label = "Loading",
  maxWidth = 460,
}: {
  label?: string;
  maxWidth?: number;
}) {
  return (
    <div className="cb-loader-wrap">
      <div className="cb-loader" style={{ maxWidth }}>
        <svg viewBox="0 0 800 500" xmlns="http://www.w3.org/2000/svg" role="img" aria-label={label}>
          <defs>
            <linearGradient id="cbChipGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2d2d2d" />
              <stop offset="100%" stopColor="#0f0f0f" />
            </linearGradient>
            <linearGradient id="cbTextGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#eeeeee" />
              <stop offset="100%" stopColor="#888888" />
            </linearGradient>
            <linearGradient id="cbPinGradient" x1="1" y1="0" x2="0" y2="0">
              <stop offset="0%" stopColor="#bbbbbb" />
              <stop offset="50%" stopColor="#888888" />
              <stop offset="100%" stopColor="#555555" />
            </linearGradient>
          </defs>
          <g>
            <path d="M100 100 H200 V210 H326" className="cb-trace-bg" />
            <path d="M100 100 H200 V210 H326" className="cb-trace-flow cb-purple" />
            <path d="M80 180 H180 V230 H326" className="cb-trace-bg" />
            <path d="M80 180 H180 V230 H326" className="cb-trace-flow cb-blue" />
            <path d="M60 260 H150 V250 H326" className="cb-trace-bg" />
            <path d="M60 260 H150 V250 H326" className="cb-trace-flow cb-yellow" />
            <path d="M100 350 H200 V270 H326" className="cb-trace-bg" />
            <path d="M100 350 H200 V270 H326" className="cb-trace-flow cb-green" />
            <path d="M700 90 H560 V210 H474" className="cb-trace-bg" />
            <path d="M700 90 H560 V210 H474" className="cb-trace-flow cb-blue" />
            <path d="M740 160 H580 V230 H474" className="cb-trace-bg" />
            <path d="M740 160 H580 V230 H474" className="cb-trace-flow cb-green" />
            <path d="M720 250 H590 V250 H474" className="cb-trace-bg" />
            <path d="M720 250 H590 V250 H474" className="cb-trace-flow cb-red" />
            <path d="M680 340 H570 V270 H474" className="cb-trace-bg" />
            <path d="M680 340 H570 V270 H474" className="cb-trace-flow cb-yellow" />
          </g>
          <rect
            x="330"
            y="190"
            width="140"
            height="100"
            rx="20"
            ry="20"
            fill="url(#cbChipGradient)"
            stroke="#222"
            strokeWidth="3"
            className="cb-chip-body"
          />
          <g>
            {[205, 225, 245, 265].map((y) => (
              <rect key={`l-${y}`} x="322" y={y} width="8" height="10" fill="url(#cbPinGradient)" rx="2" className="cb-chip-pin" />
            ))}
          </g>
          <g>
            {[205, 225, 245, 265].map((y) => (
              <rect key={`r-${y}`} x="470" y={y} width="8" height="10" fill="url(#cbPinGradient)" rx="2" className="cb-chip-pin" />
            ))}
          </g>
          <text
            x="400"
            y="240"
            fontFamily="Inter, sans-serif"
            fontSize="22"
            fill="url(#cbTextGradient)"
            textAnchor="middle"
            dominantBaseline="middle"
            className="cb-chip-text"
          >
            {label}
          </text>
          {[
            [100, 100],
            [80, 180],
            [60, 260],
            [100, 350],
            [700, 90],
            [740, 160],
            [720, 250],
            [680, 340],
          ].map(([cx, cy], idx) => (
            <circle key={idx} cx={cx} cy={cy} r="5" fill="#000" />
          ))}
        </svg>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title = "Confirm Action",
  message = "Are you sure you want to continue?",
  confirmLabel = "Confirm",
  danger = true,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title?: string;
  message?: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div
        className="modal-panel anim-fade-up"
        style={{ maxWidth: 420 }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="modal-header" style={{ marginBottom: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                background: danger ? "rgba(239, 68, 68, 0.14)" : "rgba(59, 130, 246, 0.14)",
                border: danger
                  ? "1px solid rgba(239, 68, 68, 0.35)"
                  : "1px solid rgba(59, 130, 246, 0.35)",
                color: danger ? "#f87171" : "#60a5fa",
                flexShrink: 0,
              }}
            >
              <AlertTriangle size={17} />
            </div>
            <h3 className="modal-title" style={{ margin: 0, fontSize: 17 }}>
              {title}
            </h3>
          </div>
          <button type="button" className="icon-btn" onClick={onCancel} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <p style={{ fontSize: 13.5, color: "var(--text-secondary)", lineHeight: 1.55, margin: "0 0 18px" }}>
          {message}
        </p>
        <div className="modal-footer" style={{ marginTop: 0 }}>
          <button type="button" className="btn btn-secondary" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className={`btn ${danger ? "btn-danger" : "btn-primary"}`} onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}