import 'server-only'

import { shopifyAppConfig } from './shopify/config'
import { ShopifyAdapter } from './shopify/adapter'
import { expireAccessToken, serverFetch, shopifyAccessToken } from './shopify/tokens-server'
import type { ChannelAdapter, ChannelKind } from './types'

/**
 * The adapter of each channel kind. Shopify (C2, patches/0276) when the
 * app's credentials are set (SHOPIFY_CLIENT_ID / SHOPIFY_CLIENT_SECRET);
 * WooCommerce is C3. A kind with no adapter → the outbox leaves its work
 * waiting (not a try). The fake adapter (fake-adapter.ts) is for tests only
 * and is never registered.
 */
export function adapterFor(kind: ChannelKind): ChannelAdapter | null {
  if (kind === 'shopify') {
    if (!shopifyAppConfig()) return null
    return new ShopifyAdapter({
      fetch: serverFetch,
      accessToken: (conn) => shopifyAccessToken(conn),
      onUnauthorized: (conn) => expireAccessToken(conn),
    })
  }
  return null
}
