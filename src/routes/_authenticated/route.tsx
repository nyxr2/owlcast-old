import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { CircuitLoader } from "@/components/owlcast/OwlBrand";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      throw redirect({ to: "/login" });
    }
    return { authUserId: user.id, suspended: Boolean(user.user_metadata?.account_suspended), suspendedUntil: String(user.user_metadata?.suspended_until || ""), suspensionReason: String(user.user_metadata?.suspension_reason || "") };
  },
  pendingComponent: () => (
    <div className="login-page" style={{ flexDirection: "column", gap: 8 }}>
      <CircuitLoader label="Loading" maxWidth={440} />
    </div>
  ),
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const state = Route.useRouteContext();
  if (state.suspended) return <main className="login-page" style={{padding:24}}><section className="card" style={{maxWidth:560,padding:28}}><div className="pill-tag" style={{color:"#f87171"}}>ACCOUNT SUSPENDED</div><h1 style={{fontSize:26,marginBottom:8}}>Access unavailable</h1><p style={{color:"var(--text-secondary)"}}>{state.suspensionReason || "This account has been suspended."}</p><p style={{color:"var(--text-muted)",fontSize:13}}>{state.suspendedUntil.startsWith("9999") ? "Suspension: permanent" : `Suspended until ${new Date(state.suspendedUntil).toLocaleString()}`}</p><p style={{fontSize:12,color:"var(--text-muted)"}}>The public homepage remains available.</p></section></main>;
  return <Outlet />;
}