import { Link, useNavigate } from "@tanstack/react-router";
import { Check, ChevronRight, Globe, LogOut, MoreHorizontal, MessageCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { LANGUAGES, tr } from "@/lib/owlcast-i18n";
import { usePublicAccessState } from "./PublicNavbar";

type Props = {
  userName?: string;
  userEmail?: string;
  showBackToDashboard?: boolean;
};

export function UserMenu({ userName, userEmail, showBackToDashboard = false }: Props) {
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [lang, setLang] = useState("en");
  const [name, setName] = useState(userName || "");
  const [email, setEmail] = useState(userEmail || "");
  const menuRef = useRef<HTMLDivElement | null>(null);
  const access = usePublicAccessState();
  const discordInvite = access.discordInvite || "https://discord.gg/";

  useEffect(() => {
    const saved = localStorage.getItem("owlcast_lang");
    if (saved) setLang(saved);
    if (!userName || !userEmail) {
      void (async () => {
        const { data } = await supabase.auth.getUser();
        if (data.user) {
          setEmail(data.user.email || "");
          setName(
            (data.user.user_metadata as { name?: string } | undefined)?.name ||
              data.user.email?.split("@")[0] ||
              "User",
          );
        }
      })();
    }
  }, [userName, userEmail]);

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
        setLangMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  async function handleLanguageChange(code: string) {
    setLang(code);
    localStorage.setItem("owlcast_lang", code);
    setLangMenuOpen(false);
    setMenuOpen(false);
  }

  async function handleSignOut() {
    await supabase.auth.signOut();
    await navigate({ to: "/login" });
  }

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
      {showBackToDashboard && (
        <Link to="/dashboard" className="btn btn-secondary btn-sm">
          Back to dashboard
        </Link>
      )}
      <div ref={menuRef} style={{ position: "relative" }}>
        <button
          type="button"
          className="user-pill"
          onClick={() => {
            setMenuOpen((o) => !o);
            setLangMenuOpen(false);
          }}
          title={email}
        >
          <MoreHorizontal size={18} />
          <span>Menu</span>
        </button>
        {menuOpen && (
          <div className={`user-dropdown${menuOpen ? " menu-slide-in" : ""}`}>
            <div className="dropdown-header">
              <div style={{ fontWeight: 600, fontSize: 13 }}>{name || "User"}</div>
              <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{email}</div>
            </div>
            <div
              className="dropdown-header"
              style={{
                fontSize: 10,
                letterSpacing: 1,
                textTransform: "uppercase",
                color: "var(--text-muted)",
              }}
            >
              Features
            </div>
            <Link to="/" className="dropdown-item" onClick={() => setMenuOpen(false)}>
              Home
            </Link>
            <Link to="/dashboard" className="dropdown-item" onClick={() => setMenuOpen(false)}>
              Dashboard
            </Link>
            <Link to="/refer" className="dropdown-item" onClick={() => setMenuOpen(false)}>
              Refer
            </Link>
            <Link to="/quests" className="dropdown-item" onClick={() => setMenuOpen(false)}>
              Quest Completer
            </Link>
            <div
              className="dropdown-header"
              style={{
                fontSize: 10,
                letterSpacing: 1,
                textTransform: "uppercase",
                color: "var(--text-muted)",
              }}
            >
              Others
            </div>
            <Link to="/account" className="dropdown-item" onClick={() => setMenuOpen(false)}>
              Account
            </Link>
            <Link to="/redeem" className="dropdown-item" onClick={() => setMenuOpen(false)}>
              Redeem
            </Link>
            <a
              href={discordInvite}
              target="_blank"
              rel="noreferrer"
              className="dropdown-item"
              onClick={() => setMenuOpen(false)}
            >
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <MessageCircle size={14} />
                Discord
              </span>
            </a>
            <button
              type="button"
              className="dropdown-item"
              onClick={() => setLangMenuOpen((o) => !o)}
            >
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Globe size={14} />
                {tr(lang, "language")}
              </span>
              <ChevronRight size={14} />
            </button>
            <button
              type="button"
              className="dropdown-item danger"
              style={{ color: "#f87171", borderTop: "1px solid var(--border-subtle)", marginTop: 6 }}
              onClick={() => void handleSignOut()}
            >
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <LogOut size={14} />
                {tr(lang, "signOut")}
              </span>
            </button>
            {langMenuOpen && (
              <div className="lang-submenu">
                <div className="dropdown-header" style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                  {tr(lang, "language")}
                </div>
                {LANGUAGES.map((l) => (
                  <button
                    key={l.code}
                    type="button"
                    className={`dropdown-item ${lang === l.code ? "selected" : ""}`}
                    onClick={() => void handleLanguageChange(l.code)}
                  >
                    <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span
                        className="mono"
                        style={{ fontSize: 11, color: "var(--text-muted)", minWidth: 36 }}
                      >
                        {l.short}
                      </span>
                      <span>{l.label}</span>
                    </span>
                    {lang === l.code && <Check size={13} color="#60a5fa" />}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
