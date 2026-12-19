/**
 * Connect Instagram — start (patches/0335).
 *
 * GET /api/social/instagram/start?store=<Sol store id>
 * GET /api/social/instagram/start?for=platform   (Admin > Instagram: one of
 *     SOL'S OWN accounts — superadmin only, no store; patches/0337)
 *
 * Owner / chain_admin of the ACTIVE Sol store only (connecting an account is
 * a login, like Websites and Shopify — not a permission key), and only while
 * the store has social posting on. Keeps a one-time nonce + the store in an
 * HttpOnly cookie (10 minutes, only for /api/social) and sends the owner to
 * Meta's sign-in (Instagram API with Unified Login). The callback checks both.
 */

import { NextRequest, NextResponse } from 'next/server'
import { randomBytes } from 'node:crypto'
import { getCtx } from '@/lib/supabase/ctx'
import { metaAppConfig, SOCIAL_ADMIN_PATH, SOCIAL_COOKIE_PATH, SOCIAL_SETTINGS_PATH, SOCIAL_STATE_COOKIE } from '@/lib/social/config'
import { authorizeUrl, encodeStateCookie, type SocialState } from '@/lib/social/oauth'
import { loadSocialView } from '@/lib/social/channels-server'
import type { SocialError } from '@/lib/social/channels'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const STATE_TTL_SECONDS = 600

function back(req: NextRequest, error: SocialError, path: string = SOCIAL_SETTINGS_PATH) {
  const u = new URL(path, req.url)
  u.searchParams.set('error', error)
  return NextResponse.redirect(u)
}

export async function GET(req: NextRequest) {
  // Meta returns to the callback on NEXT_PUBLIC_APP_URL. Started from another
  // address, the Sol sign-in and the state cookie would not be there on the
  // way back — so start again on that address first (as Shopify's start does).
  const cfg = metaAppConfig()
  const host = req.headers.get('host')
  if (cfg && host && host !== new URL(cfg.appUrl).host) {
    const here = new URL(req.url)
    return NextResponse.redirect(new URL(here.pathname + here.search, cfg.appUrl))
  }

  const ctx = await getCtx()
  if (!ctx) return NextResponse.redirect(new URL('/login', req.url))

  // Sol's own account: the superadmin, whatever store is open.
  if (new URL(req.url).searchParams.get('for') === 'platform') {
    if (ctx.globalRole !== 'superadmin') return NextResponse.redirect(new URL('/no-tenant', req.url))
    if (!cfg) return back(req, 'not_set_up', SOCIAL_ADMIN_PATH)
    return toMeta(cfg, (nonce) => ({ nonce, platform: true }))
  }

  if (!ctx.tenantId) return NextResponse.redirect(new URL('/no-tenant', req.url))
  // Each address keeps its own active store: never connect a store other than
  // the one the owner was looking at.
  const store = new URL(req.url).searchParams.get('store')
  if (store && store !== ctx.tenantId) return back(req, 'store_changed')
  if (ctx.tenantRole !== 'owner' && ctx.tenantRole !== 'chain_admin') return back(req, 'forbidden')
  if (!cfg) return back(req, 'not_set_up')
  try {
    const view = await loadSocialView(ctx.tenantId)
    if (!view.enabled) return back(req, 'switch_off')
  } catch {
    return back(req, 'generic')
  }

  const tenantId = ctx.tenantId
  return toMeta(cfg, (nonce) => ({ nonce, tenantId }))
}

/** A one-time nonce in the cookie and in `state`, then off to Meta's sign-in. */
function toMeta(cfg: NonNullable<ReturnType<typeof metaAppConfig>>, state: (nonce: string) => SocialState) {
  const nonce = randomBytes(24).toString('base64url')
  const res = NextResponse.redirect(authorizeUrl(cfg, nonce))
  res.cookies.set(SOCIAL_STATE_COOKIE, encodeStateCookie(state(nonce)), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: SOCIAL_COOKIE_PATH,
    maxAge: STATE_TTL_SECONDS,
  })
  return res
}
