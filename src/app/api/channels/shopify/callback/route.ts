/**
 * Shopify connect — callback (patches/0276). The "Allowed redirection URL"
 * of the Shopify app: <app URL>/api/channels/shopify/callback.
 *
 * Checks, before the code is used (checkCallback, oauth.ts): the owner said
 * yes, state = the cookie's nonce, the hmac (hex HMAC-SHA256 of the other
 * parameters with the client secret), the shop is the anchored
 * *.myshopify.com host the start route asked for, the timestamp is fresh,
 * the cookie's Sol shop is the active one, and the person is still its
 * owner / chain_admin. Then the code becomes an EXPIRING offline token pair
 * (Vault only) and the owner picks the location on the settings page.
 */

import { NextRequest, NextResponse } from 'next/server'
import { getCtx } from '@/lib/supabase/ctx'
import { shopifyAppConfig, SHOPIFY_SETTINGS_PATH, SHOPIFY_STATE_COOKIE } from '@/lib/channels/shopify/config'
import { checkCallback, decodeStateCookie } from '@/lib/channels/shopify/oauth'
import { finishOAuth } from '@/lib/channels/shopify/connect-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function done(req: NextRequest, key: 'error' | 'connected', value: string) {
  const u = new URL(SHOPIFY_SETTINGS_PATH, req.url)
  u.searchParams.set(key, value)
  const res = NextResponse.redirect(u)
  // One use: the cookie goes whatever happened.
  res.cookies.set(SHOPIFY_STATE_COOKIE, '', { maxAge: 0, path: '/api/channels/shopify' })
  return res
}

export async function GET(req: NextRequest) {
  const ctx = await getCtx()
  if (!ctx) return NextResponse.redirect(new URL('/login', req.url))
  if (!ctx.tenantId) return done(req, 'error', 'missing')
  if (ctx.tenantRole !== 'owner' && ctx.tenantRole !== 'chain_admin') return done(req, 'error', 'forbidden')
  const cfg = shopifyAppConfig()
  if (!cfg) return done(req, 'error', 'not_set_up')

  const check = checkCallback({
    params: new URL(req.url).searchParams,
    cookie: decodeStateCookie(req.cookies.get(SHOPIFY_STATE_COOKIE)?.value),
    activeTenantId: ctx.tenantId,
    secret: cfg.clientSecret,
    nowS: Math.floor(Date.now() / 1000),
  })
  if (!check.ok) return done(req, 'error', check.error)

  try {
    const r = await finishOAuth({ tenantId: ctx.tenantId, userId: ctx.userId, shop: check.shop, code: check.code })
    if (!r.ok) return done(req, 'error', r.error)
    return done(req, 'connected', r.needsLocation ? 'authorized' : 'reauthorized')
  } catch (err) {
    console.error('[shopify.callback]', err instanceof Error ? err.message : err)
    return done(req, 'error', 'generic')
  }
}
