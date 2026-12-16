import { createMiddleware } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { createClient } from '@supabase/supabase-js'
import { createHmac, timingSafeEqual } from 'node:crypto'
import type { Database } from './types'

function localClaims(token: string) {
  try {
    const parts = token.split('.')
    if (parts.length !== 3) return null
    const secret = process.env['NYXHOST_JWT_SECRET'] || 'owlcast-local-jwt-secret-change-before-deployment'
    const expected = createHmac('sha256', secret).update(`${parts[0]}.${parts[1]}`).digest('base64url')
    const a = Buffer.from(parts[2])
    const b = Buffer.from(expected)
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'))
    if (!payload.sub || payload.exp * 1000 < Date.now()) return null
    return payload
  } catch { return null }
}

// A passed access check is remembered for a few seconds per user. The dashboard polls server
// functions every few seconds, and each call used to cost 3-4 sequential round trips to the API
// (profile, has_role, paid_enabled). Suspension/expiry/plan changes still apply within ACCESS_TTL_MS.
const ACCESS_TTL_MS = 5_000
const accessCache = new Map<string, number>()

export const requireSupabaseAuth = createMiddleware({ type: 'function' }).server(
  async ({ next }) => {
    const request = getRequest()
    const authHeader = request?.headers?.get('authorization') || ''
    if (!authHeader.startsWith('Bearer ')) throw new Error('Unauthorized')
    const token = authHeader.slice(7)
    const claims = localClaims(token)
    if (!claims) throw new Error('Unauthorized: Invalid local session')
    const url = process.env['SUPABASE_URL'] || 'http://127.0.0.1:54321'
    const key = process.env['SUPABASE_PUBLISHABLE_KEY'] || 'owlcast-local-public-key'
    const supabase = createClient<Database>(url, key, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    })
    if ((accessCache.get(claims.sub) ?? 0) > Date.now()) {
      return next({ context: { supabase, userId: claims.sub, claims } })
    }
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("suspended_until,expires_at,plan")
      .eq("id", claims.sub)
      .maybeSingle()
    if (profileError) throw new Error("Account status could not be verified")
    if (profile?.suspended_until && new Date(profile.suspended_until).getTime() > Date.now()) {
      throw new Error("Account suspended")
    }
    if (profile?.expires_at && new Date(profile.expires_at).getTime() <= Date.now()) {
      throw new Error("Dashboard access expired")
    }
    // Plan gate: signing up/logging in is not access by itself.
    // - Admins always get in.
    // - NONE ("No Access") always blocks - this is the explicit kill switch admins use on a single
    //   account, and it must hold even while the whole site is in free mode. Fresh signups and the
    //   bulk free-mode sweep land people on FREE, never NONE, so this only bites an account an admin
    //   deliberately set to No Access.
    // - FREE only works while the site isn't paid-only.
    // - PAID always gets in.
    const plan = String(profile?.plan || "NONE").toUpperCase()
    if (plan !== "PAID") {
      const [{ data: isAdmin }, { data: paidSetting }] = await Promise.all([
        supabase.rpc("has_role", { _user_id: claims.sub, _role: "admin" }),
        supabase.from("site_settings").select("value").eq("key", "paid_enabled").maybeSingle(),
      ])
      if (!isAdmin) {
        if (plan === "NONE") {
          throw new Error("No access: your account has not been assigned a plan yet. Contact an admin.")
        }
        if (["1", "true", "yes"].includes(String(paidSetting?.value ?? "").toLowerCase())) {
          throw new Error("No access: this site now requires a paid plan. Contact an admin to upgrade.")
        }
      }
    }
    if (accessCache.size > 500) accessCache.clear()
    accessCache.set(claims.sub, Date.now() + ACCESS_TTL_MS)
    return next({ context: { supabase, userId: claims.sub, claims } })
  },
)
