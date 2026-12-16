import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { ACTIVE_TENANT_COOKIE } from '@/lib/supabase/middleware'
import { cleanShopParam } from '@/lib/portal/access'
import { portalShopForRequest } from '@/lib/portal/access-server'

/**
 * GET /api/portal/sign-in-bridge
 *
 * Hit this immediately after a portal customer's magic-link OTP is
 * verified. Looks up the customer's tenant via auth.uid → customers
 * (auth_user_id) → tenant_id, sets the pawn-active-tenant cookie, and
 * redirects to /portal/loans.
 *
 * Why a bridge: the (portal)/layout.tsx server component reads
 * ctx.tenantRole, which is computed in middleware against the
 * pawn-active-tenant cookie. If the cookie isn't set (or points at a
 * different tenant from the customer's record), the layout redirects
 * to /no-tenant. Setting the cookie here BEFORE the layout runs avoids
 * that bounce.
 *
 * `?shop=<slug>`: the sign-in started on that shop's portal page (its
 * website's "My account" button). Only a customer OF THAT SHOP gets in; a
 * customer of another shop is signed out on this device and sent back to
 * that shop's sign-in page with error=other_shop. On a shop's own portal
 * address the host names the shop the same way, without ?shop=.
 */
export async function GET(req: NextRequest) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  const shopSlug = cleanShopParam(req.nextUrl.searchParams.get('shop'))
  const loginUrl = (error: string) => {
    const url = new URL('/portal/login', req.url)
    if (shopSlug) url.searchParams.set('shop', shopSlug)
    url.searchParams.set('error', error)
    return url
  }
  if (!user) return NextResponse.redirect(loginUrl('session_expired'))

  // On a shop's own portal address the HOST names the shop (patches/0273).
  const { shop, onOwnHost } = await portalShopForRequest(shopSlug)
  if (onOwnHost && !shop) {
    await supabase.auth.signOut({ scope: 'local' })
    return NextResponse.redirect(loginUrl('other_shop'))
  }

  const admin = createAdminClient()
  type CustomerLink = { id: string; tenant_id: string }
  let q = admin
    .from('customers')
    .select('id, tenant_id')
    .eq('auth_user_id', user.id)
    .is('deleted_at', null)
  if (shop) q = q.eq('tenant_id', shop.tenantId)
  const lookup = await q.maybeSingle()
  const customer = (lookup.data ?? null) as CustomerLink | null

  if (!customer) {
    if (shop) {
      // Signed in, but not a customer of this shop: never show it to them.
      await supabase.auth.signOut({ scope: 'local' })
      return NextResponse.redirect(loginUrl('other_shop'))
    }
    const url = new URL('/no-tenant', req.url)
    return NextResponse.redirect(url)
  }

  // Verify the matching client membership exists + is active. Without
  // this, a customer who was previously a client at a different tenant
  // could land on a stale tenant_id.
  const { data: membership } = await admin
    .from('user_tenants')
    .select('role, is_active')
    .eq('user_id', user.id)
    .eq('tenant_id', customer.tenant_id)
    .eq('role', 'client')
    .eq('is_active', true)
    .maybeSingle()
  if (!membership) {
    const url = new URL('/no-tenant', req.url)
    return NextResponse.redirect(url)
  }

  const dest = new URL('/portal/loans', req.url)
  const res = NextResponse.redirect(dest)
  res.cookies.set(ACTIVE_TENANT_COOKIE, customer.tenant_id, {
    httpOnly: false,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
  })
  return res
}
