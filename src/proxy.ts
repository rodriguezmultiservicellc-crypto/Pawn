import { NextResponse, type NextRequest } from 'next/server'
import { updateSession } from '@/lib/supabase/middleware'
import { extractTenantSubdomain } from '@/lib/tenant-resolver'
import { isAppHost, normalizeHost, slugForCustomDomain } from '@/lib/store/custom-domain'
import { portalSlugForHost } from '@/lib/portal/host-lookup'
import { portalHostDecision } from '@/lib/portal/own-domain'
import { retiredHostRedirect } from '@/lib/marketing/retired-host'

/**
 * Next 16 renamed `middleware.ts` → `proxy.ts` and the export name from
 * `middleware` → `proxy`. Don't rename it back. The runtime looks for the
 * `proxy` export specifically.
 *
 * Responsibilities:
 *   1. Refresh Supabase session cookies on every request (updateSession).
 *   2. Read the user's globalRole + tenantRole + activeTenantId.
 *   3. Gate routes by role.
 *   4. Send the user "home" — / redirects to whichever surface they belong
 *      on (admin / staff / portal / login).
 *   5. Rewrite tenant-subdomain hosts to /s/<slug> so the same RSC handles
 *      both URL forms (acme.basedomain.com/ AND basedomain.com/s/acme).
 *
 * Public paths bypass auth entirely. Static + Next internals are skipped
 * via the matcher config at the bottom.
 */

const PUBLIC_PATHS = [
  '/login',
  '/magic-link',
  '/set-password',
  '/forgot-password',
  '/onboard',
  '/no-tenant',
  '/auth/callback',
  '/auth/confirm', // sign-in email links (token checked there)
  '/portal/login',
  '/s', // public tenant landing — /s/<slug>
  '/t', // public repair tracking page — /t/<token> (patches/0061)
  '/p', // public pawn ticket page — /p/<token> (patches/0127); exact '/p' or '/p/…' only, never /pawn
  '/l', // public layaway page — /l/<token> (patches/0166); exact '/l' or '/l/…' only
  '/q', // public custom-quote page — /q/<token> (patches/0063)
  '/f', // firearm buyer check-in — /f/<token> (patches/0298); exact '/f' or '/f/…' only, never /ffl
  '/unsubscribe', // email-campaign unsubscribe link target
  '/terms', // Sol Jewelry Suite Terms of Service (patches/0173, edited at /admin/legal-pages)
  '/privacy', // Sol Jewelry Suite Privacy Policy (patches/0173)
  '/developers', // Storefront API developer documentation (rule 69) — for a shop's own web developer
]

// Every folder under src/app/(staff)/ — a new staff folder gets a line here,
// or its pages skip the staff-role check below and only the page's own
// guards stand between a portal customer and a staff screen.
const STAFF_PATH_PREFIXES = [
  '/dashboard',
  '/customers',
  '/messages',
  '/calls',
  '/campaigns',
  '/clienteling',
  '/inventory',
  '/accounting',
  '/consignors',
  '/pawn',
  '/repair',
  '/pos',
  '/sessions',
  '/reports',
  '/compliance',
  '/team',
  '/timeclock',
  '/settings',
  '/all-stores',
  '/announcements',
  '/appraisals',
  '/audit',
  '/billing',
  '/buy',
  '/collections',
  '/ffl',
  '/government-forms',
  '/tools',
  '/help',
]

/** The only page a quick-intake-only person opens (patches/0226). */
const QUICK_INTAKE_PATH = '/repair/quick'

const STAFF_ROLES = new Set([
  'owner',
  'chain_admin',
  'manager',
  'pawn_clerk',
  'repair_tech',
  'appraiser',
])

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  )
}

function isStaffPath(pathname: string): boolean {
  return STAFF_PATH_PREFIXES.some((p) => pathname.startsWith(p))
}

function isAdminPath(pathname: string): boolean {
  return pathname.startsWith('/admin')
}

function isPortalPath(pathname: string): boolean {
  // /portal/claim/* is the post-magic-link landing where the user
  // signs in BEFORE the user_tenants(role='client') row exists. Gating
  // it on tenantRole='client' would deadlock the onboarding flow. The
  // claim page enforces its own auth + token validation.
  // /portal/login is the customer-facing magic-link request page —
  // explicit public path so unauthenticated customers can reach it.
  if (pathname.startsWith('/portal/claim')) return false
  if (pathname === '/portal/login' || pathname.startsWith('/portal/login/'))
    return false
  return pathname.startsWith('/portal')
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl

  // solpawn.com is retired (Eddy, 2026-12-17): home → soljewelrysuite.com,
  // any other path → the same path on the app. Before every other rule.
  const retired = retiredHostRedirect(request.headers.get('host'), pathname, request.nextUrl.search)
  if (retired) return NextResponse.redirect(retired, 308)

  // Tenant-subdomain rewrite: `acme.basedomain.com/` (or any path) →
  // `/s/acme/<rest>`. Pure host-header parse, no DB call. The RSC at
  // /s/[slug]/page.tsx does the lookup. We only rewrite when the path
  // starts at `/` and we haven't already rewritten — otherwise admin /
  // staff users hitting acme.basedomain.com/dashboard would get
  // double-rewritten (`/s/acme/dashboard` exists → 404 by design).
  //
  // The base domain is configured via NEXT_PUBLIC_BASE_DOMAIN. While
  // empty (local dev, before wildcard DNS lands), this whole branch
  // short-circuits and the path form `/s/<slug>` is the only working
  // URL — that's intentional.
  const baseDomain = process.env.NEXT_PUBLIC_BASE_DOMAIN

  const host = normalizeHost(request.headers.get('host'))
  const foreignHost = !pathname.startsWith('/_next') && !isAppHost(host, { appUrl: process.env.NEXT_PUBLIC_APP_URL, baseDomain })

  // A shop's own customer-portal address (patches/0273, Chain): that host
  // serves ONLY that shop's portal — portalHostDecision allows the portal,
  // /auth/confirm and /no-tenant; '/' goes to the portal; everything else
  // (staff, admin, /s/, other shops) is not found there. What is allowed
  // goes on through the normal gates below (the portal needs a client).
  // The page itself decides the shop from the host (portalShopForRequest).
  const portalHost = foreignHost ? (await portalSlugForHost(host)) !== null : false
  if (portalHost) {
    const decision = portalHostDecision(pathname)
    if (decision === 'not_found') return new NextResponse('Not found', { status: 404 })
    if (decision === 'home') {
      const url = request.nextUrl.clone()
      url.pathname = '/portal'
      url.search = ''
      return NextResponse.redirect(url)
    }
  }

  // A shop's own verified domain (patches/0079): everything on it is that
  // shop's public site — `/` → `/s/<slug>`, `/catalog` → `/s/<slug>/catalog`.
  // Staff and portal pages are never served on a shop's domain.
  if (foreignHost && !portalHost && !pathname.startsWith('/s/')) {
    const slug = await slugForCustomDomain(host)
    if (slug) {
      const url = request.nextUrl.clone()
      url.pathname = `/s/${slug}${pathname === '/' ? '' : pathname}`
      return NextResponse.rewrite(url)
    }
  }

  if (!portalHost && baseDomain && !pathname.startsWith('/s/') && !pathname.startsWith('/_next')) {
    const tenantSub = extractTenantSubdomain(request.headers.get('host'), baseDomain)
    if (tenantSub) {
      const url = request.nextUrl.clone()
      url.pathname = `/s/${tenantSub}${pathname === '/' ? '' : pathname}`
      return NextResponse.rewrite(url)
    }
  }

  // Public routes: refresh session but don't gate.
  if (isPublicPath(pathname)) {
    const { response } = await updateSession(request)
    return response
  }

  const { response, userId, globalRole, tenantRole, activeTenantId, quickIntakeOnly } =
    await updateSession(request)

  // Unauthenticated → sign-in page (preserve the original destination
  // for post-login redirect). Portal URLs go to the customer-facing
  // /portal/login; everything else goes to staff /login. EXCEPTION: the
  // apex "/" is the public marketing landing — logged-out visitors see it
  // instead of being bounced to /login (authenticated users are still
  // role-routed by the "/" block below).
  if (!userId) {
    if (pathname === '/') {
      return response
    }
    const url = request.nextUrl.clone()
    url.pathname = pathname.startsWith('/portal') ? '/portal/login' : '/login'
    // The query too (a QR handoff link carries ?draft=&handoff=).
    url.search = ''
    url.searchParams.set('next', pathname + request.nextUrl.search)
    // The browser still holds a sign-in the auth server refused: it was ended
    // (another device, Sign out everywhere, the owner — patches/0225). Say so.
    if (
      url.pathname === '/login' &&
      request.cookies
        .getAll()
        .some((c) => c.name.startsWith('sb-') && c.name.includes('-auth-token') && !c.name.endsWith('-code-verifier'))
    ) {
      url.searchParams.set('ended', 'gone')
    }
    return NextResponse.redirect(url)
  }

  // A person locked to Repair quick intake (patches/0226; a phone kept signed
  // in for it) opens nothing else: every other page — staff, admin, portal,
  // the home page — goes to /repair/quick. Its server actions post to that
  // same path, so they still reach it.
  if (quickIntakeOnly && pathname !== QUICK_INTAKE_PATH && !pathname.startsWith(`${QUICK_INTAKE_PATH}/`)) {
    const url = request.nextUrl.clone()
    url.pathname = QUICK_INTAKE_PATH
    url.search = ''
    return NextResponse.redirect(url)
  }

  // /admin/* requires globalRole=superadmin.
  if (isAdminPath(pathname)) {
    if (globalRole !== 'superadmin') {
      const url = request.nextUrl.clone()
      url.pathname = '/no-tenant'
      return NextResponse.redirect(url)
    }
    return response
  }

  // /portal/* requires tenantRole=client.
  if (isPortalPath(pathname)) {
    if (tenantRole !== 'client') {
      const url = request.nextUrl.clone()
      url.pathname = '/no-tenant'
      return NextResponse.redirect(url)
    }
    return response
  }

  // Staff routes require any staff role at the active tenant.
  if (isStaffPath(pathname)) {
    if (!tenantRole || !STAFF_ROLES.has(tenantRole)) {
      const url = request.nextUrl.clone()
      // A portal customer (e.g. signed in by opening an invite in a staff
      // browser) goes to its own portal, not a dead end.
      url.pathname = tenantRole === 'client' ? '/portal' : '/no-tenant'
      return NextResponse.redirect(url)
    }
    return response
  }

  // Root "/" — route by role.
  if (pathname === '/') {
    const url = request.nextUrl.clone()
    if (globalRole === 'superadmin') {
      url.pathname = '/admin'
    } else if (tenantRole === 'client') {
      url.pathname = '/portal'
    } else if (tenantRole && STAFF_ROLES.has(tenantRole)) {
      url.pathname = '/dashboard'
    } else if (activeTenantId === null) {
      url.pathname = '/no-tenant'
    } else {
      url.pathname = '/no-tenant'
    }
    return NextResponse.redirect(url)
  }

  // Anything else: pass through with refreshed session.
  return response
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - api (API routes — they handle their own auth)
     * - _next/static, _next/image (Next internals)
     * - favicon.ico, robots.txt, sitemap.xml, manifest.webmanifest
     * - file extensions (images, fonts, etc.) — only a path that ENDS in
     *   one ($): without the anchor any path that merely contained ".png"
     *   (/customers/x.png/…) skipped the proxy.
     */
    '/((?!api|_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|woff|woff2|ttf|otf)$).*)',
  ],
}
