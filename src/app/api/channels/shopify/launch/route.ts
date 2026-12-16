/**
 * Shopify app — App URL (patches/0276). Where Shopify sends the merchant
 * when the app is opened or installed from Shopify's side (the Dev
 * Dashboard's Install link, the Shopify admin's app list): a request signed
 * like the OAuth callback (shop, hmac, timestamp). Nothing is connected
 * here: a signed request opens Settings → Integrations → Shopify with the
 * store filled in, where the Sol owner (signed in to Sol) presses Connect —
 * the real flow, with Sol's own state check, always starts from Sol.
 */

import { NextRequest, NextResponse } from 'next/server'
import { shopifyAppConfig, SHOPIFY_SETTINGS_PATH } from '@/lib/channels/shopify/config'
import { verifyShopifyQuery } from '@/lib/channels/shopify/oauth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const target = new URL(SHOPIFY_SETTINGS_PATH, req.url)
  const cfg = shopifyAppConfig()
  if (cfg) {
    const v = verifyShopifyQuery(new URL(req.url).searchParams, cfg.clientSecret, Math.floor(Date.now() / 1000))
    if (v.ok) target.searchParams.set('shop', v.shop)
  }
  return NextResponse.redirect(target)
}
