import type { CSSProperties, ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { usePublicAccessState, useIsSignedIn, usePublicSiteBranding } from "./PublicNavbar";

type Props = {
  /** Extra links (e.g. dashboard-only: Quest Completer, Admin) */
  extraLinks?: ReactNode;
  /** Optional trailing content under the copyright line (e.g. language switcher) */
  afterCopyright?: ReactNode;
};

/**
 * Shared footer for every route.
 * Links: Docs · FAQ · Changelog · Discord · Sign In / Dashboard (+ optional extras).
 * Discord URL comes from site_settings.discord_invite_url.
 */
export function SiteFooter({ extraLinks, afterCopyright }: Props) {
  const access = usePublicAccessState();
  const isSignedIn = useIsSignedIn();
  const branding = usePublicSiteBranding();
  const discord = access.discordInvite || "https://discord.gg/";

  return (
    <footer className="footer">
      <div
        style={{
          display: "flex",
          justifyContent: "center",
          gap: 18,
          flexWrap: "wrap",
          marginBottom: 8,
        }}
      >
        <Link to="/docs" style={linkStyle}>
          Docs
        </Link>
        <Link to="/faq" style={linkStyle}>
          FAQ
        </Link>
        <Link to="/changelog" style={linkStyle}>
          Changelog
        </Link>
        <a href={discord} target="_blank" rel="noreferrer" style={linkStyle}>
          Discord
        </a>
        {extraLinks}
        <Link to={isSignedIn ? "/dashboard" : "/login"} style={linkStyle}>
          {isSignedIn ? "Dashboard" : "Sign In"}
        </Link>
      </div>
      <div style={{ marginBottom: afterCopyright ? 10 : 0 }}>
        © {new Date().getFullYear()} {branding.name}. All rights reserved.
      </div>
      {afterCopyright}
    </footer>
  );
}

const linkStyle: CSSProperties = {
  color: "var(--text-secondary)",
  textDecoration: "none",
};
