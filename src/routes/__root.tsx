import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { supabase } from "@/integrations/supabase/client";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Not authorized</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          This page is unavailable. Check the address or return to the homepage.
        </p>
        <p className="mt-3 text-xs text-muted-foreground">Error ID: 404</p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "NyxCore — Discord Automation" },
      {
        name: "description",
        content:
          "Connect your Discord account, paste your channel IDs, and automate scheduled messages around the clock with natural timing and AES-256-GCM vault encryption.",
      },
      { name: "author", content: "NyxCore" },
      { property: "og:title", content: "NyxCore — Discord Automation" },
      {
        property: "og:description",
        content:
          "Free Discord campaign automation with AES-256-GCM vault encryption, spintax variations, DM webhook logging, and DM auto-responder.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600;700&display=swap",
      },
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();
  const pathname = useRouterState({ select: state => state.location.pathname });
  const [accountGate, setAccountGate] = useState<{kind:"suspended"|"expired";until:string;reason:string}|null>(null);

  useEffect(() => {
    let active = true;
    if (pathname === "/") setAccountGate(null);
    else void supabase.auth.getUser().then(({data}) => {
      if (!active) return;
      const meta = data.user?.user_metadata || {};
      if (meta.account_suspended) setAccountGate({kind:"suspended",until:String(meta.suspended_until||""),reason:String(meta.suspension_reason||"")});
      else if (["/dashboard","/quests","/token"].includes(pathname) && meta.expires_at && new Date(String(meta.expires_at)).getTime() <= Date.now()) setAccountGate({kind:"expired",until:String(meta.expires_at),reason:"Your dashboard access period has ended."});
      else setAccountGate(null);
    }).catch(()=>{ if(active)setAccountGate(null); });
    let currentSiteName = "";
    let previousSiteName = "";
    try {
      previousSiteName = sessionStorage.getItem("owl_site_name") || "";
    } catch { /* ignore */ }
    const applyTitle = (name: string) => {
      if (!name) return;
      let t = document.title;
      if (previousSiteName && previousSiteName !== name) {
        t = t.split(previousSiteName).join(name);
      }
      t = t.replace(/Nyxhost/gi, name);
      if (t !== document.title) document.title = t;
    };
    const titleObserver = new MutationObserver(() => {
      if (!currentSiteName) return;
      applyTitle(currentSiteName);
    });
    const titleElement = document.querySelector("title");
    if (titleElement) titleObserver.observe(titleElement, { childList: true, characterData: true, subtree: true });
    const loadBranding = async () => {
      try {
        // Prefer static file written on admin save (works for public traffic without auth race)
        let settings: Record<string, string> = {};
        try {
          const res = await fetch("/site-branding.json", { cache: "no-store" });
          if (res.ok) {
            const j = await res.json();
            settings = {
              site_name: String(j.site_name || ""),
              site_logo: String(j.site_logo || ""),
              site_description: String(j.site_description || ""),
              theme_color: String(j.theme_color || ""),
            };
          }
        } catch { /* fall through to DB */ }
        if (!settings.site_name) {
          const { data, error } = await (supabase as any).from("site_settings").select("key,value");
          if (!active || error) return;
          settings = Object.fromEntries((data || []).map((x: {key:string;value:string}) => [x.key,x.value]));
        }
        if (!active) return;
        currentSiteName = String(settings.site_name || "").trim();
        if (currentSiteName) {
          applyTitle(currentSiteName);
          try { sessionStorage.setItem("owl_site_name", currentSiteName); } catch { /* ignore */ }
          previousSiteName = currentSiteName;
        }
        const logo = (settings.site_logo || "").trim();
        const icon = document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
        if (icon) {
          if (logo) {
            icon.href = logo;
            if (logo.startsWith("data:image/png")) icon.type = "image/png";
            else if (logo.startsWith("data:image/webp")) icon.type = "image/webp";
            else if (logo.startsWith("data:image/")) icon.type = "image/x-icon";
          } else {
            icon.href = "/favicon.ico";
            icon.type = "image/x-icon";
          }
        }
        // Also update meta description / og:title when present
        const desc = String(settings.site_description || "").trim();
        if (desc) {
          const md = document.querySelector('meta[name="description"]');
          if (md) md.setAttribute("content", desc);
          const ogd = document.querySelector('meta[property="og:description"]');
          if (ogd) ogd.setAttribute("content", desc);
        }
        if (currentSiteName) {
          const ogt = document.querySelector('meta[property="og:title"]');
          if (ogt) ogt.setAttribute("content", currentSiteName);
          const auth = document.querySelector('meta[name="author"]');
          if (auth) auth.setAttribute("content", currentSiteName);
        }
        const hex = /^#[0-9a-fA-F]{6}$/.test(settings.theme_color || "") ? settings.theme_color : "#3b82f6";
        const n=hex.slice(1), lin=(v:number)=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;};
        const [r,g,b]=[0,2,4].map(i=>lin(parseInt(n.slice(i,i+2),16)));
        const l=.4122214708*r+.5363325363*g+.0514459929*b, m=.2119034982*r+.6806995451*g+.1073969566*b, q=.0883024619*r+.2817188376*g+.6299787005*b;
        const L=.2104542553*Math.cbrt(l)+.793617785*Math.cbrt(m)-.0040720468*Math.cbrt(q);
        const A=1.9779984951*(Math.cbrt(l)-Math.cbrt(m)), B=1.0259040371*(Math.cbrt(m)-Math.cbrt(q));
        const H=(Math.atan2(B,A)*180/Math.PI+360)%360, color=`oklch(${(L*100).toFixed(2)}% ${Math.hypot(A,B).toFixed(4)} ${H.toFixed(1)})`;
        for (const name of ["--primary","--ring","--accent-blue"]) document.documentElement.style.setProperty(name,color);
        document.documentElement.style.setProperty("--accent-blue-hover",`oklch(${Math.max(0,L*100-8).toFixed(2)}% ${Math.hypot(A,B).toFixed(4)} ${H.toFixed(1)})`);
        if (settings.site_logo) document.documentElement.style.setProperty("--owlcast-site-logo",`url("${settings.site_logo}")`);
        else document.documentElement.style.removeProperty("--owlcast-site-logo");
      } catch { /* Preserve default blue branding if settings are unavailable. */ }
    };
    void loadBranding();
    const onSettings = () => { void loadBranding(); };
    window.addEventListener("owlcast:site-settings-updated", onSettings);
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") {
        void router.invalidate();
        if (event !== "SIGNED_OUT") void queryClient.invalidateQueries();
        void loadBranding();
      }
    });
    return () => { active = false; titleObserver.disconnect(); subscription.unsubscribe(); window.removeEventListener("owlcast:site-settings-updated", onSettings); };
  }, [queryClient, router, pathname]);

  if (accountGate && pathname !== "/") return <main className="login-page" style={{padding:24}}><section className="card" style={{maxWidth:560,padding:28}}><div className="pill-tag" style={{color:"#f87171"}}>{accountGate.kind === "suspended" ? "ACCOUNT SUSPENDED" : "ACCESS EXPIRED"}</div><h1 style={{fontSize:26,marginBottom:8}}>{accountGate.kind === "suspended" ? "Access unavailable" : "Dashboard access expired"}</h1><p style={{color:"var(--text-secondary)"}}>{accountGate.reason || "This account is currently unavailable."}</p>{accountGate.until && <p style={{fontSize:12,color:"var(--text-muted)"}}>{accountGate.until.startsWith("9999") ? "Permanent suspension" : accountGate.kind === "suspended" ? `Until ${new Date(accountGate.until).toLocaleString()}` : `Expired ${new Date(accountGate.until).toLocaleString()}`}</p>}<p style={{fontSize:12,color:"var(--text-muted)"}}>The public homepage remains available.</p></section></main>;

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
    </QueryClientProvider>
  );
}
