import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { WandIcon } from "./OwlBrand";

export type PublicPageId = "landing" | "docs" | "faq" | "tickets" | "changelog";

const NAV_ITEMS: Array<{ id: PublicPageId; label: string; to: "/" | "/docs" | "/faq" | "/tickets" | "/changelog" }> = [
  { id: "landing", label: "Home", to: "/" },
  { id: "docs", label: "Docs", to: "/docs" },
  { id: "faq", label: "FAQ", to: "/faq" },
  { id: "tickets", label: "Tickets", to: "/tickets" },
  { id: "changelog", label: "Changelog", to: "/changelog" },
];

export function useIsSignedIn(): boolean {
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (active) setSignedIn(Boolean(data.session));
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) setSignedIn(Boolean(session));
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  return signedIn;
}

export function usePublicAccessState() {
  const [state, setState] = useState({ paidEnabled: false, hasPaidAccess: false, discordInvite: "" });
  useEffect(() => {
    let active = true;
    const load = async (userId?: string) => {
      const { data: settings } = await (supabase as any).from("site_settings").select("key,value");
      if (!active) return;
      const values = Object.fromEntries((settings || []).map((row: {key:string;value:string}) => [row.key, row.value]));
      let hasPaidAccess = false;
      if (userId) {
        const { data: profile } = await (supabase as any).from("profiles").select("expires_at,revoked").eq("id", userId).maybeSingle();
        const until = profile?.expires_at;
        hasPaidAccess = Boolean(!profile?.revoked && until && new Date(until).getTime() > Date.now());
      }
      if (active) setState({ paidEnabled: values.paid_enabled === "true", hasPaidAccess, discordInvite: values.discord_invite_url || "" });
    };
    void supabase.auth.getSession().then(({ data }) => load(data.session?.user.id));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => { void load(session?.user.id); });
    window.addEventListener("owlcast:site-settings-updated", load);
    return () => { active = false; subscription.unsubscribe(); window.removeEventListener("owlcast:site-settings-updated", load); };
  }, []);
  return state;
}

export function usePublicSiteBranding() {
  const [branding, setBranding] = useState({ name: "NyxCore", logo: "/logo.png", dashboardDisplayUrl: "nyxcore/dashboard" });
  useEffect(() => {
    let active = true;
    const load = async () => {
      const { data, error } = await (supabase as any).from("site_settings").select("key,value");
      if (!active || error) return;
      const settings = Object.fromEntries((data || []).map((row: {key:string;value:string}) => [row.key, row.value]));
      setBranding({
        name: settings.site_name && settings.site_name !== "Nyxhost" ? settings.site_name : "NyxCore",
        logo: settings.site_logo || "/logo.png",
        dashboardDisplayUrl: settings.dashboard_display_url || "nyxcore/dashboard",
      });
    };
    void load();
    window.addEventListener("owlcast:site-settings-updated", load);
    return () => { active = false; window.removeEventListener("owlcast:site-settings-updated", load); };
  }, []);
  return branding;
}

export function PublicNavbar({ page }: { page: PublicPageId }) {
  const isAuthenticated = useIsSignedIn();
  const branding = usePublicSiteBranding();
  const access = usePublicAccessState();

  return (
    <>
      <header className="navbar">
        <div className="navbar-inner">
          <div className="nav-left">
            <Link to="/" className="brand">
              <span className="owlcast-brand-mark">{branding.logo ? <img src={branding.logo} alt="" style={{width:30,height:30,objectFit:"contain",borderRadius:7}} /> : <span style={{width:30,height:30,display:"inline-block",borderRadius:7,background:"var(--bg-input)",border:"1px solid var(--border-subtle)"}} />}</span>
              <span>{branding.name}</span>
            </Link>
            <nav className="nav-links" aria-label="Primary">
              {NAV_ITEMS.map((item) => (
                <Link
                  key={item.id}
                  to={item.to}
                  className={`nav-pill ${page === item.id ? "active" : ""}`}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          </div>
          <div className="nav-right" style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {isAuthenticated ? <Link to="/dashboard" className="btn btn-secondary btn-sm">Dashboard</Link> : access.paidEnabled ? <a href={access.discordInvite || "#"} className="btn btn-primary btn-sm" target="_blank" rel="noreferrer">Get Access</a> : <Link to="/login" className="btn btn-secondary btn-sm">Login</Link>}
            <a href={access.discordInvite || "https://discord.gg/"} className="btn btn-primary btn-sm" target="_blank" rel="noreferrer">
              <WandIcon size={14} />
              Support
            </a>
          </div>
        </div>
        <div className="mobile-nav">
          {NAV_ITEMS.map((item) => (
            <Link
              key={item.id}
              to={item.to}
              className={`nav-pill ${page === item.id ? "active" : ""}`}
            >
              {item.label}
            </Link>
          ))}
        </div>
      </header>
    </>
  );
}