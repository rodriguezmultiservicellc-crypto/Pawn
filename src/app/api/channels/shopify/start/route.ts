/**
 * Shopify connect — start (patches/0276, rule 73).
 *
 * GET /api/channels/shopify/start?shop=<store>
 *
 * Owner / chain_admin of the ACTIVE Sol shop only (connecting is a login + a
 * bill, like Websites — not a permission key). Normalizes the store
 * (x71js0-1x → x71js0-1x.myshopify.com), refuses a store another Sol shop
 * has connected, keeps nonce + Sol shop + store in an HttpOnly cookie (10
 * minutes, only for /api/channels/shopify) and sends the owner to Shopify's
 * authorize page (authorization code grant, offline token, the minimum
 * scopes). The callback checks all three.
 */

import { NextRequest, NextResponse } from 'next/server'
import { randomBytes } from 'node:crypto'
import { getCtx } from '@/lib/supabase/ctx'
import { normalizeShopDomain, shopifyAppConfig, SHOPIFY_SETTINGS_PATH, SHOPIFY_STATE_COOKIE } from '@/lib/channels/shopify/config'
import { authorizeUrl, encodeStateCookie } from '@/lib/channels/shopify/oauth'
import { shopTakenElsewhere } from '@/lib/channels/shopify/connect-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'


const STATE_TTL_SECONDS = 600

function back(req: NextRequest, error: string) {
  const u = new URL(SHOPIFY_SETTINGS_PATH, req.url)
  u.searchParams.set('error', error)
  return NextResponse.redirect(u)
}

export async function GET(req: NextRequest) {
  // Shopify returns to the callback on NEXT_PUBLIC_APP_URL. Started from another
  // address (pawn-three.vercel.app), the Sol sign-in and the state cookie would
  // not be there on the way back — so start again on that address first.
  const cfgFirst = shopifyAppConfig()
  const host = req.headers.get('host')
  if (cfgFirst && host && host !== new URL(cfgFirst.appUrl).host) {
    const here = new URL(req.url)
    return NextResponse.redirect(new URL(here.pathname + here.search, cfgFirst.appUrl))
  }

  const ctx = await getCtx()
  if (!ctx) return NextResponse.redirect(new URL('/login', req.url))
  if (!ctx.tenantId) return NextResponse.redirect(new URL('/no-tenant', req.url))
  // The settings page sends the shop it was opened in. Each address keeps its
  // own active shop, so after the hop above the active shop can be another one
  // (2026-12-16: started in a test store on pawn-three, it connected Eddy's
  // Jewelers on app.soljewelrysuite.com). Never connect a shop other than the
  // one the owner was looking at.
  const store = new URL(req.url).searchParams.get('store')
  if (store && store !== ctx.tenantId) return back(req, 'store_changed')
  if (ctx.tenantRole !== 'owner' && ctx.tenantRole !== 'chain_admin') return back(req, 'forbidden')

  const cfg = shopifyAppConfig()
  if (!cfg) return back(req, 'not_set_up')
  const shop = normalizeShopDomain(new URL(req.url).searchParams.get('shop') ?? '')
  if (!shop) return back(req, 'bad_shop')
  try {
    if (await shopTakenElsewhere(ctx.tenantId, shop)) return back(req, 'shop_taken')
  } catch {
    return back(req, 'generic')
  }

  const nonce = randomBytes(24).toString('base64url')
  const res = NextResponse.redirect(authorizeUrl(cfg, shop, nonce))
  res.cookies.set(SHOPIFY_STATE_COOKIE, encodeStateCookie({ nonce, tenantId: ctx.tenantId, shop }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/channels/shopify',
    maxAge: STATE_TTL_SECONDS,
  })
  return res
}
