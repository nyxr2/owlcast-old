import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, BarChart3, ClipboardList, Crown, LayoutDashboard, Pencil, Settings, Shield, Trash2, Users } from "lucide-react";
import { adminCanAccessFn, adminDeleteTicketFn, adminDeleteUserFn, adminGetOverviewFn, adminGetSiteSettingsFn, adminSaveSiteSettingsFn, adminUpdateTicketFn, adminUpdateUserFn } from "@/server/admin.functions";
import type { AdminOverviewData } from "@/lib/owlcast-types";
import { SiteLogo, useSiteBranding } from "@/components/owlcast/OwlBrand";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/admin")({
  loader: async () => {
    try {
      if (await adminCanAccessFn()) return null;
    } catch { /* all unauthorized cases deliberately look identical */ }
    throw notFound();
  },
  component: AdminPage,
});

type Tab = "overview" | "users" | "referrals" | "redeem" | "tickets" | "plans" | "settings";
function hexToOklch(hex: string, lightnessOffset = 0): string {
  const n=hex.replace("#","");
  const lin=(v:number)=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;};
  const [r,g,b]=[0,2,4].map(i=>lin(parseInt(n.slice(i,i+2),16)));
  const l=.4122214708*r+.5363325363*g+.0514459929*b;
  const m=.2119034982*r+.6806995451*g+.1073969566*b;
  const q=.0883024619*r+.2817188376*g+.6299787005*b;
  const L=.2104542553*Math.cbrt(l)+.793617785*Math.cbrt(m)-.0040720468*Math.cbrt(q);
  const A=1.9779984951*(Math.cbrt(l)-Math.cbrt(m));
  const B=1.0259040371*(Math.cbrt(m)-Math.cbrt(q));
  const H=(Math.atan2(B,A)*180/Math.PI+360)%360;
  return `oklch(${Math.max(0,Math.min(100,L*100-lightnessOffset)).toFixed(2)}% ${Math.hypot(A,B).toFixed(4)} ${H.toFixed(1)})`;
}
function AdminPage() {
  const branding = useSiteBranding();
  const [tab, setTab] = useState<Tab>("overview");
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [siteName, setSiteName] = useState("Nyxhost");
  const [siteDescription, setSiteDescription] = useState("Discord campaign workspace");
  const [currency, setCurrency] = useState("USD");
  const [currencyIcon, setCurrencyIcon] = useState("$");
  const [themeColor, setThemeColor] = useState("#3b82f6");
  const [siteLogo, setSiteLogo] = useState("");
  const [dashboardDisplayUrl, setDashboardDisplayUrl] = useState("nyxhost/dashboard");
  const [discordInviteUrl, setDiscordInviteUrl] = useState("");
  const [paidEnabled, setPaidEnabled] = useState(false);
  const [newPlan, setNewPlan] = useState("Monthly");
  const [editUser, setEditUser] = useState<null | {id:string;name:string;email:string;referCount:number}>(null);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editPassword, setEditPassword] = useState("");
  const [editReferAmount, setEditReferAmount] = useState("0");
  const [editRole, setEditRole] = useState<"admin" | "user">("user");
  const [editPlan, setEditPlan] = useState<"NONE" | "FREE" | "PAID">("NONE");
  const [planPrice, setPlanPrice] = useState("0");
  const [planDays, setPlanDays] = useState("30");
  const [referralRewardDays, setReferralRewardDays] = useState("7");
  const [referralRows, setReferralRows] = useState<any[]>([]);
  const [redeemRows, setRedeemRows] = useState<any[]>([]);
  const [newRedeemCode, setNewRedeemCode] = useState("");
  const [redeemMaxUses, setRedeemMaxUses] = useState("1");
  const [redeemDays, setRedeemDays] = useState("7");
  const overview = useServerFn(adminGetOverviewFn);
  const getSiteSettings = useServerFn(adminGetSiteSettingsFn);
  const saveSiteSettings = useServerFn(adminSaveSiteSettingsFn);
  const updateUser = useServerFn(adminUpdateUserFn);
  const deleteUser = useServerFn(adminDeleteUserFn);
  const updateTicket = useServerFn(adminUpdateTicketFn);
  const deleteTicket = useServerFn(adminDeleteTicketFn);
  async function load() {
    try { setData(await overview()); setError(""); }
    catch (e) { setError(e instanceof Error ? e.message : "Admin access required."); }
  }
  useEffect(() => { void load(); }, []);
  useEffect(() => {
    let active = true;
    void getSiteSettings().then((settings) => {
      if (!active) return;
      setSiteName(settings.site_name || "Nyxhost");
      setSiteDescription(settings.site_description || "Discord campaign workspace");
      setCurrency(settings.currency || "USD");
      setCurrencyIcon(settings.currency_icon || "$");
      setPaidEnabled(settings.paid_enabled === "true");
      setReferralRewardDays(settings.referral_reward_days || "7");
      setThemeColor(/^#[0-9a-fA-F]{6}$/.test(settings.theme_color || "") ? settings.theme_color : "#3b82f6");
      setSiteLogo(settings.site_logo || "");
      setDashboardDisplayUrl(settings.dashboard_display_url || "nyxhost/dashboard");
      setDiscordInviteUrl(settings.discord_invite_url || "");
      setPlanPrice(settings.plan_price != null && settings.plan_price !== "" ? String(settings.plan_price) : "0");
      setNewPlan(settings.plan_name || "Monthly");
      setPlanDays(settings.plan_days || "30");
    }).catch((e) => {
      if (active) setError(e instanceof Error ? e.message : "Could not load site settings.");
    });
    return () => { active = false; };
  }, []);
  async function loadReferralData() {
    const db = supabase as any;
    const [refs, codes] = await Promise.all([
      db.from("referral_transactions").select("*").order("created_at", { ascending: false }),
      db.from("redeem_codes").select("*").order("created_at", { ascending: false }),
    ]);
    if (refs.error) throw refs.error;
    if (codes.error) throw codes.error;
    setReferralRows(refs.data || []); setRedeemRows(codes.data || []);
  }
  useEffect(() => { void loadReferralData().catch(e => setError(e instanceof Error ? e.message : "Could not load referral data.")); }, []);
  async function saveReferralReward() {
    const db = supabase as any;
    const { error } = await db.from("site_settings").upsert({ key: "referral_reward_days", value: String(Math.max(0, Math.min(3650, Number(referralRewardDays) || 0))) }, { onConflict: "key" });
    if (error) throw error;
    setError("Referral reward saved.");
  }
  async function createRedeemCode() {
    const db = supabase as any;
    const code = newRedeemCode.trim().toUpperCase() || crypto.randomUUID().replace(/-/g, "").slice(0, 10);
    const { error } = await db.from("redeem_codes").insert({ code, max_uses: Math.max(1, Number(redeemMaxUses) || 1), used_count: 0, days: Math.max(1, Number(redeemDays) || 1), created_by: (await supabase.auth.getUser()).data.user?.id });
    if (error) throw error;
    setNewRedeemCode(""); await loadReferralData(); setError(`Redeem code ${code} created.`);
  }
  async function deleteRedeemCode(code: string) {
    const db = supabase as any; const { error } = await db.from("redeem_codes").delete().eq("code", code);
    if (error) throw error; await loadReferralData();
  }
  const monthCounts = useMemo(() => {
    const months = Array.from({ length: 6 }, (_, i) => { const d = new Date(); d.setMonth(d.getMonth() - (5 - i)); return { label: d.toLocaleString("en", { month: "short" }), users: 0, messages: 0 }; });
    for (const u of data?.users || []) { const d = new Date(u.createdAt || Date.now()); const m = months.find(x => x.label === d.toLocaleString("en", { month: "short" })); if (m) m.users++; }
    for (const l of data?.recentLogs || []) { const d = new Date(l.timestamp); const m = months.find(x => x.label === d.toLocaleString("en", { month: "short" })); if (m && l.status === "sent") m.messages++; }
    return months;
  }, [data]);
  const max = Math.max(1, ...monthCounts.flatMap(x => [x.users, x.messages]));
  async function act(id: string, fn: () => Promise<unknown>) { setBusy(id); try { await fn(); await load(); } catch (e) { setError(e instanceof Error ? e.message : "Action failed"); } finally { setBusy(""); } }
  async function saveSettings() {
    try {
      await saveSiteSettings({ data: {
        site_name: siteName.trim() || "Nyxhost",
        site_description: siteDescription,
        currency,
        currency_icon: currencyIcon,
        paid_enabled: paidEnabled,
        theme_color: themeColor,
        site_logo: siteLogo,
        dashboard_display_url: dashboardDisplayUrl,
        discord_invite_url: discordInviteUrl,
      }});
      const color = hexToOklch(themeColor);
      for (const name of ["--primary", "--ring", "--accent-blue"]) document.documentElement.style.setProperty(name, color);
      document.documentElement.style.setProperty("--accent-blue-hover", hexToOklch(themeColor, 8));
      window.dispatchEvent(new CustomEvent("owlcast:site-settings-updated"));
      setError("Settings saved successfully.");
    } catch (e) {
      const detail = (e && typeof e === "object" && "message" in e) ? String((e as {message:unknown}).message) : String(e);
      console.error("Nyxhost settings save failed:", e);
      setError(`Could not save settings: ${detail || "Unknown API error"}`);
    }
  }
  return <main className="login-page" style={{ display: "block", padding: 24, overflowY: "auto" }}>
    <div style={{ maxWidth: 1180, margin: "0 auto" }}>
      <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, marginBottom: 24 }}>
        <div><Link to="/" className="btn btn-secondary btn-sm"><ArrowLeft size={14}/> Site</Link><div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 16 }}><SiteLogo size={34} logo={siteLogo || branding.logo} /><h1 style={{ fontSize: 28, margin: 0 }}>{siteName || branding.name} Admin Panel</h1></div><p style={{ color: "var(--text-secondary)", margin: 0 }}>Administration workspace</p></div>
        <div className="pill-tag"><Shield size={13}/> Admin</div>
      </header>
      {error && <div className="error-banner" style={{ marginBottom: 16 }}>{error}</div>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(145px,1fr))", gap: 10, marginBottom: 18 }}>
        {([{id:"overview",label:"Overview",icon:LayoutDashboard},{id:"users",label:"Users",icon:Users},{id:"referrals",label:"Referrals",icon:Users},{id:"redeem",label:"Redeem Codes",icon:ClipboardList},{id:"tickets",label:"Tickets",icon:ClipboardList},{id:"plans",label:"Plans",icon:Crown},{id:"settings",label:"Settings",icon:Settings}] as const).map(x => <button key={x.id} className={`btn ${tab===x.id?"btn-primary":"btn-secondary"}`} onClick={()=>setTab(x.id)}><x.icon size={15}/>{x.label}</button>)}
      </div>
      {!data ? <div className="card" style={{ padding: 24 }}>Loading admin data…</div> : <>
        {tab === "overview" && <>
          <div style={{ display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(180px,1fr))",gap:12,marginBottom:18 }}>
            {[{label:"Total users",value:data.users.length},{label:"Users today",value:data.users.filter(u=>(u.createdAt || "").slice(0,10)===new Date().toISOString().slice(0,10)).length},{label:"Total messages",value:data.stats.totalMessagesSent},{label:"Quest completions",value:0}].map(x=><section className="card" style={{padding:18}} key={x.label}><div style={{color:"var(--text-secondary)",fontSize:13}}>{x.label}</div><div style={{fontSize:28,fontWeight:750,marginTop:8}}>{x.value.toLocaleString()}</div></section>)}
          </div>
          <section className="card" style={{padding:20,marginBottom:14}}><h2 style={{fontSize:17,marginTop:0}}><BarChart3 size={16} style={{verticalAlign:"-3px"}}/> Monthly activity</h2><div style={{display:"grid",gridTemplateColumns:"repeat(6,minmax(0,1fr))",gap:12,alignItems:"end",height:190}}>{monthCounts.map(m=><div key={m.label} style={{height:"100%",display:"flex",flexDirection:"column",justifyContent:"end",gap:6,textAlign:"center"}}><div style={{height:150,display:"flex",alignItems:"end",justifyContent:"center",gap:4}}><div title={`${m.users} users`} style={{width:"34%",height:`${Math.max(3,m.users/max*100)}%`,background:"#818cf8",borderRadius:"5px 5px 0 0"}}/><div title={`${m.messages} messages`} style={{width:"34%",height:`${Math.max(3,m.messages/max*100)}%`,background:"#34d399",borderRadius:"5px 5px 0 0"}}/></div><small>{m.label}</small></div>)}</div><p style={{fontSize:12,color:"var(--text-muted)"}}>Purple: new users · Green: sent-message activity in available recent logs. Quest completion is not connected; no completions are claimed.</p></section>
        </>}
        {tab === "users" && <section className="card" style={{padding:20}}><h2 style={{marginTop:0}}>Users ({data.users.length})</h2><p style={{color:"var(--text-secondary)",marginBottom:14}}>Today: {data.users.filter(u=>(u.createdAt || "").slice(0,10)===new Date().toISOString().slice(0,10)).length} · This month: {data.users.filter(u=>(u.createdAt || "").slice(0,7)===new Date().toISOString().slice(0,7)).length}</p><div style={{display:"flex",flexDirection:"column",gap:8}}>{data.users.map(u=>{const suspended=!!(u.suspendedUntil&&new Date(u.suspendedUntil)>new Date());const roleLabel=u.role==="admin"?"Admin":"Member";return <div key={u.id} style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:10,padding:"12px 14px",border:"1px solid var(--border-subtle)",borderRadius:12,flexWrap:"nowrap"}}><div style={{minWidth:0,flex:1,overflow:"hidden"}}><div style={{fontWeight:700,fontSize:14,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{u.name}</div><div style={{color:"var(--text-muted)",fontSize:12,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{u.email}</div></div><span className="pill-tag" style={{flexShrink:0}}>{roleLabel}</span><div style={{display:"flex",gap:6,flexShrink:0}}><button type="button" className="btn btn-secondary btn-sm" disabled={!!busy} onClick={()=>{setEditUser({id:u.id,name:u.name,email:u.email,referCount:0});setEditName(u.name);setEditEmail(u.email);setEditPassword("");setEditReferAmount("0");setEditRole(u.role==="admin"?"admin":"user");setEditPlan((["NONE","FREE","PAID"].includes(String((u as any).plan).toUpperCase())?String((u as any).plan).toUpperCase():"NONE") as any);}}><Pencil size={13}/> Edit</button></div></div>})}</div>{editUser&&<div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.55)",zIndex:80,display:"flex",alignItems:"center",justifyContent:"center",padding:16}} onClick={()=>setEditUser(null)}><div className="card" style={{width:"min(480px,100%)",padding:20,maxHeight:"90vh",overflowY:"auto"}} onClick={e=>e.stopPropagation()}><h2 style={{marginTop:0,fontSize:18}}>Edit user</h2><div className="form-group"><label className="form-label">Name</label><input className="input" value={editName} onChange={e=>setEditName(e.target.value)}/></div><div className="form-group"><label className="form-label">Email</label><input className="input" type="email" value={editEmail} onChange={e=>setEditEmail(e.target.value)}/></div><div className="form-group"><label className="form-label">New password (leave blank to keep)</label><input className="input" type="password" value={editPassword} onChange={e=>setEditPassword(e.target.value)} placeholder="••••••••" autoComplete="new-password"/></div><div className="form-group"><label className="form-label">Role</label><select className="select" value={editRole} onChange={e=>setEditRole(e.target.value==="admin"?"admin":"user")}><option value="user">Member</option><option value="admin">Admin</option></select><p style={{fontSize:12,color:"var(--text-muted)",margin:"6px 0 0"}}>Admins can open the Admin panel.</p></div><div className="form-group"><label className="form-label">Plan</label><select className="select" value={editPlan} onChange={e=>setEditPlan(e.target.value as any)}><option value="NONE">No Access</option><option value="FREE">Free</option><option value="PAID">Paid</option></select><p style={{fontSize:12,color:"var(--text-muted)",margin:"6px 0 0"}}>No Access blocks the dashboard outright. Free only works while paid mode (Plans tab) is off - once paid mode is on, only Paid gets in. Admins always get in regardless of plan.</p></div><div className="form-group"><label className="form-label">Access days (0 = leave unchanged)</label><input className="input" type="number" min="0" value={editReferAmount} onChange={e=>setEditReferAmount(e.target.value)}/></div><div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:8}}><button className="btn btn-primary" disabled={!!busy} onClick={()=>void act(editUser.id,async()=>{await updateUser({data:{userId:editUser.id,action:"edit_profile",name:editName,email:editEmail,password:editPassword,role:editRole,plan:editPlan,durationDays:Number(editReferAmount)||0}});setEditUser(null);})}>Save</button><button className="btn btn-secondary" disabled={!!busy} onClick={()=>void act(editUser.id,()=>updateUser({data:{userId:editUser.id,action:"reset_password"}}))}>Reset password</button>{data.users.find(x=>x.id===editUser.id)?.role!=="admin"&&<button className="btn btn-secondary" disabled={!!busy} onClick={()=>{const u=data.users.find(x=>x.id===editUser.id);const suspended=u&&u.suspendedUntil&&new Date(u.suspendedUntil)>new Date();if(suspended)void act(editUser.id,()=>updateUser({data:{userId:editUser.id,action:"unsuspend"}}));else{const d=prompt("Suspension duration in days. Enter 0 for permanent:","7");if(d!==null)void act(editUser.id,()=>updateUser({data:{userId:editUser.id,action:"suspend",durationDays:Number(d)||0}}));}}}>Suspend / Unsuspend</button>}{data.users.find(x=>x.id===editUser.id)?.role!=="admin"&&<button className="btn btn-secondary" disabled={!!busy} onClick={()=>{if(confirm(`Delete ${editUser.email}?`))void act(editUser.id,async()=>{await deleteUser({data:{userId:editUser.id}});setEditUser(null);})}}>Delete</button>}<button className="btn btn-secondary" onClick={()=>setEditUser(null)}>Cancel</button></div></div></div>}</section>}
{tab === "referrals" && <>
          <section className="card" style={{padding:20,marginBottom:14}}><h2 style={{marginTop:0}}>Referral rewards</h2><p style={{color:"var(--text-secondary)"}}>Set how many dashboard-access days the referrer receives when a new account registers with their code. Set 0 to disable the reward.</p><div className="form-group"><label className="form-label">Reward duration (days)</label><input className="input" type="number" min="0" max="3650" value={referralRewardDays} onChange={e=>setReferralRewardDays(e.target.value)}/></div><button className="btn btn-primary" onClick={()=>void saveReferralReward().catch(e=>setError(e.message))}>Save reward</button></section>
          <section className="card" style={{padding:20}}><h2 style={{marginTop:0}}>Referral transactions ({referralRows.length})</h2><div style={{overflowX:"auto"}}><table style={{width:"100%",fontSize:13}}><thead><tr><th align="left">Referrer email</th><th align="left">Registered account</th><th align="left">Code</th><th align="left">Reward</th><th align="left">Date</th></tr></thead><tbody>{referralRows.map(r=><tr key={r.id}><td>{data.users.find(u=>u.id===r.user_id)?.email || r.user_id}</td><td>{data.users.find(u=>u.id===r.referred_user_id)?.email || r.referred_user_id}</td><td><b>{r.referral_code}</b></td><td>{r.reward_days} days</td><td>{new Date(r.created_at).toLocaleString()}</td></tr>)}</tbody></table>{!referralRows.length&&<p style={{color:"var(--text-muted)"}}>No referral registrations yet.</p>}</div></section>
        </>}
        {tab === "redeem" && <>
          <section className="card" style={{padding:20,marginBottom:14}}><h2 style={{marginTop:0}}>Create redeem code</h2><div className="form-group"><label className="form-label">Code (blank generates one)</label><input className="input" value={newRedeemCode} onChange={e=>setNewRedeemCode(e.target.value.toUpperCase())} placeholder="NYX-ACCESS-01"/></div><div className="form-group"><label className="form-label">Maximum users</label><input className="input" type="number" min="1" value={redeemMaxUses} onChange={e=>setRedeemMaxUses(e.target.value)}/></div><div className="form-group"><label className="form-label">Dashboard access (days)</label><input className="input" type="number" min="1" value={redeemDays} onChange={e=>setRedeemDays(e.target.value)}/></div><button className="btn btn-primary" onClick={()=>void createRedeemCode().catch(e=>setError(e.message))}>Create code</button></section>
          <section className="card" style={{padding:20}}><h2 style={{marginTop:0}}>Redeem codes ({redeemRows.length})</h2>{redeemRows.map(r=><div key={r.code} style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,padding:"12px 0",borderTop:"1px solid var(--border-subtle)"}}><div><b className="mono">{r.code}</b><div style={{fontSize:12,color:"var(--text-muted)"}}>{r.used_count}/{r.max_uses} uses · {r.days} access days</div></div><button className="btn btn-secondary btn-sm" onClick={()=>void deleteRedeemCode(r.code).catch(e=>setError(e.message))}>Delete</button></div>)}</section>
        </>}
        {tab === "tickets" && <section className="card" style={{padding:20}}><h2 style={{marginTop:0}}>Tickets ({data.tickets.length})</h2>{data.tickets.map(t=><article key={t.id} style={{padding:"14px 0",borderTop:"1px solid var(--border-subtle)"}}><b>{t.subject}</b><div style={{fontSize:12,color:"var(--text-muted)"}}>{t.id} · {t.email} · {t.status}</div><p>{t.message}</p><div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn btn-primary btn-sm" disabled={!!busy} onClick={()=>void act(t.id,()=>updateTicket({data:{ticketId:t.id,action:"grant_access",durationDays:30}}))}>Approve</button><button className="btn btn-secondary btn-sm" disabled={!!busy} onClick={()=>void act(t.id,()=>updateTicket({data:{ticketId:t.id,action:"close",reply:"Declined"}}))}>Decline</button><button className="btn btn-secondary btn-sm" disabled={!!busy} onClick={()=>{if(confirm("Delete this ticket?"))void act(t.id,()=>deleteTicket({data:{ticketId:t.id}}));}}>Delete</button></div></article>)}</section>}
        {tab === "plans" && <section className="card" style={{padding:20}}>
          <h2 style={{marginTop:0}}>Plans</h2>
          <label className="form-label">Paid plans</label>
          <button className={`btn ${paidEnabled?"btn-primary":"btn-secondary"}`} disabled={!!busy} onClick={async()=>{
            const next=!paidEnabled;setBusy("paid-mode");
            try{
              await saveSiteSettings({data:{site_name:siteName.trim()||"Nyxhost",site_description:siteDescription,currency,currency_icon:currencyIcon,paid_enabled:next,theme_color:themeColor,site_logo:siteLogo,dashboard_display_url:dashboardDisplayUrl,discord_invite_url:discordInviteUrl,plan_price:planPrice,plan_name:newPlan,plan_days:planDays}});
              setPaidEnabled(next);
              window.dispatchEvent(new CustomEvent("owlcast:site-settings-updated"));
              setError(next?"Paid mode saved and enabled.":"Free mode saved and enabled.");
            }catch(e){setError(e instanceof Error?`Could not save paid mode: ${e.message}`:"Could not save paid mode.");}
            finally{setBusy("");}
          }}>{paidEnabled?"Paid plans enabled":"Free registration enabled"}</button>
          <p style={{color:"var(--text-secondary)"}}>Changes are saved immediately to site settings and applied across the public site. The price below is written to both site settings and the plans table so the homepage paid box shows it.</p>
          <div className="form-group"><label className="form-label">Plan name</label><input className="input" value={newPlan} onChange={e=>setNewPlan(e.target.value)}/></div>
          <div className="form-group"><label className="form-label">Price ({currencyIcon}{currency})</label>
            <input className="input" type="number" inputMode="decimal" step="0.01" min="0" value={planPrice} onChange={e=>{
              const v = e.target.value;
              if (v === "" || /^\d*\.?\d*$/.test(v)) setPlanPrice(v);
            }}/>
          </div>
          <div className="form-group"><label className="form-label">Duration in days</label>
            <input className="input" type="number" min="1" step="1" value={planDays} onChange={e=>{
              const v = e.target.value;
              if (v === "" || /^\d+$/.test(v)) setPlanDays(v);
            }}/>
          </div>
          <div style={{display:"flex",gap:10,flexWrap:"wrap",marginTop:8}}>
            <button className="btn btn-primary" disabled={!!busy} onClick={async()=>{
              setBusy("add-plan");
              try{
                const price = Number.parseFloat(String(planPrice).trim());
                const days = Number.parseInt(String(planDays).trim(), 10);
                if (!Number.isFinite(price) || price < 0) throw new Error("Enter a valid price (0 or higher).");
                if (!Number.isFinite(days) || days < 1) throw new Error("Duration must be at least 1 day.");
                const name = (newPlan || "Monthly").trim() || "Monthly";
                const db = supabase as any;
                const { error: e } = await db.from("plans").insert({
                  id: crypto.randomUUID(),
                  name,
                  price,
                  period: "custom",
                  days,
                  enabled: 1,
                  created_at: new Date().toISOString(),
                });
                if (e) throw e;
                await saveSiteSettings({data:{site_name:siteName.trim()||"Nyxhost",site_description:siteDescription,currency,currency_icon:currencyIcon,paid_enabled:paidEnabled,theme_color:themeColor,site_logo:siteLogo,dashboard_display_url:dashboardDisplayUrl,discord_invite_url:discordInviteUrl,plan_price:String(price),plan_name:name,plan_days:String(days)}});
                setPlanPrice(String(price));
                setNewPlan(name);
                setPlanDays(String(days));
                window.dispatchEvent(new CustomEvent("owlcast:site-settings-updated"));
                setError("Plan added and saved.");
              }catch(e){setError(e instanceof Error?e.message:"Could not add plan.");}
              finally{setBusy("");}
            }}>Add plan</button>
            <button className="btn btn-secondary" disabled={!!busy} onClick={async()=>{
              setBusy("save-plans");
              try{
                const price = Number.parseFloat(String(planPrice).trim());
                const days = Number.parseInt(String(planDays).trim(), 10);
                if (!Number.isFinite(price) || price < 0) throw new Error("Enter a valid price (0 or higher).");
                if (!Number.isFinite(days) || days < 1) throw new Error("Duration must be at least 1 day.");
                const name = (newPlan || "Monthly").trim() || "Monthly";
                await saveSiteSettings({data:{site_name:siteName.trim()||"Nyxhost",site_description:siteDescription,currency,currency_icon:currencyIcon,paid_enabled:paidEnabled,theme_color:themeColor,site_logo:siteLogo,dashboard_display_url:dashboardDisplayUrl,discord_invite_url:discordInviteUrl,plan_price:String(price),plan_name:name,plan_days:String(days)}});
                const db = supabase as any;
                const { data: existing, error: listErr } = await db.from("plans").select("id").order("created_at", { ascending: true }).limit(1);
                if (listErr) throw listErr;
                if (existing && existing.length) {
                  const { error: upErr } = await db.from("plans").update({ name, price, days, enabled: 1, period: "custom" }).eq("id", existing[0].id);
                  if (upErr) throw upErr;
                } else {
                  const { error: insErr } = await db.from("plans").insert({
                    id: crypto.randomUUID(),
                    name,
                    price,
                    period: "custom",
                    days,
                    enabled: 1,
                    created_at: new Date().toISOString(),
                  });
                  if (insErr) throw insErr;
                }
                setPlanPrice(String(price));
                setNewPlan(name);
                setPlanDays(String(days));
                window.dispatchEvent(new CustomEvent("owlcast:site-settings-updated"));
                setError("Plan settings saved to site settings and plans table.");
              }catch(e){setError(e instanceof Error?`Could not save plan settings: ${e.message}`:"Could not save plan settings.");}
              finally{setBusy("");}
            }}>Save</button>
          </div>
        </section>}
        {tab === "settings" && <section className="card" style={{padding:20}}><h2 style={{marginTop:0}}>Site settings</h2>
          <div className="form-group"><label className="form-label">Site name</label><input className="input" value={siteName} onChange={e=>setSiteName(e.target.value)} required minLength={1} onBlur={()=>{if(!siteName.trim())setSiteName("Nyxhost");}}/></div>
          <div className="form-group"><label className="form-label">Description</label><textarea className="textarea" value={siteDescription} onChange={e=>setSiteDescription(e.target.value)}/></div>
          <div className="form-group"><label className="form-label">Currency</label><input className="input" value={currency} onChange={e=>setCurrency(e.target.value)} placeholder="USD"/></div><div className="form-group"><label className="form-label">Currency icon</label><input className="input" value={currencyIcon} onChange={e=>setCurrencyIcon(e.target.value)} placeholder="$" maxLength={8}/><p style={{fontSize:12,color:"var(--text-muted)"}}>Shown beside prices (e.g. $, €, £, ৳, ₹).</p></div>
          <div className="form-group"><label className="form-label">Discord server invite (Get Access / Support)</label><input className="input" type="url" value={discordInviteUrl} onChange={e=>setDiscordInviteUrl(e.target.value)} placeholder="https://discord.gg/your-server"/><p style={{fontSize:12,color:"var(--text-muted)"}}>Used by the public Support and Get Access links. Enter your server invite URL.</p></div>
          <div className="form-group"><label className="form-label">Dashboard link shown on homepage</label><input className="input" value={dashboardDisplayUrl} onChange={e=>setDashboardDisplayUrl(e.target.value)} placeholder="nyxhost/dashboard"/><p style={{fontSize:12,color:"var(--text-muted)"}}>Display text only. This does not change the actual dashboard route.</p></div>
          <div className="form-group"><label className="form-label" htmlFor="owlcast-theme-color">Theme colour</label><div style={{display:"flex",alignItems:"center",gap:12}}><input id="owlcast-theme-color" type="color" value={themeColor} onChange={e=>setThemeColor(e.target.value)} style={{width:64,height:44,padding:3,borderRadius:8}}/><code>{themeColor}</code><button type="button" className="btn btn-secondary btn-sm" onClick={()=>setThemeColor("#3b82f6")}>Reset default blue</button></div><p style={{fontSize:12,color:"var(--text-muted)"}}>Sets the primary accent colour across the site.</p></div>
          <div className="form-group"><label className="form-label" htmlFor="owlcast-logo-upload">Logo upload</label><input id="owlcast-logo-upload" className="input" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={e=>{const f=e.target.files?.[0];if(!f)return;if(f.size>1024*1024){setError("Logo is too large. Maximum size is 1 MB.");e.target.value="";return;}const reader=new FileReader();reader.onload=()=>setSiteLogo(String(reader.result||""));reader.readAsDataURL(f);}}/><p style={{fontSize:12,color:"var(--text-muted)"}}>PNG, JPG, WebP or SVG. Maximum 1 MB.</p>{siteLogo&&<div style={{display:"flex",alignItems:"center",gap:12,marginTop:8}}><img src={siteLogo} alt="Logo preview" style={{width:60,height:60,objectFit:"contain",borderRadius:8}}/><button type="button" className="btn btn-secondary btn-sm" onClick={()=>setSiteLogo("")}>Remove logo</button></div>}</div>
          <button className="btn btn-primary" onClick={()=>void saveSettings()}>Save settings</button></section>}
      </>}
    </div>
  </main>;
}
