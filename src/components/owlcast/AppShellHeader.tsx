import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { SiteLogo, useSiteBranding } from "@/components/owlcast/OwlBrand";
import { UserMenu } from "@/components/owlcast/UserMenu";
import { supabase } from "@/integrations/supabase/client";

type Props = {
  /** Optional page label; not shown in the compact dashboard-style bar */
  title?: string;
};

export function AppShellHeader(_props: Props) {
  const branding = useSiteBranding();
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user || !active) return;
        const { data } = await (supabase as any).rpc("has_role", {
          _user_id: user.id,
          _role: "admin",
        });
        if (active) setIsAdmin(Boolean(data));
      } catch {
        // local backends without the RPC: ignore
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  return (
    <header className="navbar">
      <div className="navbar-inner">
        <div className="nav-left">
          <Link to="/" className="brand">
            <SiteLogo size={30} logo={branding.logo} />
            <span>{branding.name}</span>
          </Link>
        </div>
        <div className="nav-right" style={{ position: "relative", display: "flex", alignItems: "center", gap: 8 }}>
          {isAdmin && (
            <Link to="/admin" className="btn btn-secondary btn-sm">
              Admin
            </Link>
          )}
          <UserMenu showBackToDashboard={false} />
        </div>
      </div>
    </header>
  );
}
