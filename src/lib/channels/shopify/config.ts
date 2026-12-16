/**
 * Shopify — the constants and pure rules of the connection (patches/0276,
 * rule 73). Every detail here was checked against shopify.dev on 2026-12-16:
 *
 * - GraphQL Admin API only, ONE pinned version (`SHOPIFY_API_VERSION`).
 *   2026-10 is the newest stable version (shopify.dev/docs/api/usage/versioning:
 *   a new version every quarter, each supported ≥ 12 months). Upgrading =
 *   read the release notes from this version on, change the calls, bump it.
 * - Connect = the Authorization Code Grant (works for a store in ANY
 *   organization; the client credentials grant only inside the app owner's).
 *   Expiring offline tokens (`expiring=1`): required for apps created on or
 *   after 2026-12-01 — the access token lasts 1 hour, the refresh token 90
 *   days and ROTATES on every refresh
 *   (…/authentication-authorization/access-token-types/offline-access-tokens).
 * - Scopes: the minimum (`SHOPIFY_SCOPES`); a write_* scope includes its read_*.
 *
 * Pure: no secrets, no network. The client id / secret are read on the
 * server only (`shopifyAppConfig`).
 */

/** The ONE API version every Shopify call and webhook uses. */
export const SHOPIFY_API_VERSION = '2026-10'

/**
 * The minimum scopes (shopify.dev access scopes; a write_* scope includes its read_*):
 * - write_products      productSet (create / update / draft), productVariants (link by SKU),
 *                       metafieldsSet on our products, products/delete webhook
 * - write_inventory     inventorySetQuantities (+ reading inventory levels)
 * - read_locations      the location the shop picks at connect
 * - read_orders         orders/create, orders/paid, orders/cancelled, refunds/create webhooks
 * - write_publications  publishablePublish to the Online Store (+ the publications query)
 */
export const SHOPIFY_SCOPES = [
  'write_products',
  'write_inventory',
  'read_locations',
  'read_orders',
  'write_publications',
] as const

/**
 * The webhooks Sol subscribes to at connect (webhookSubscriptionCreate,
 * enum WebhookSubscriptionTopic). ORDERS_PAID beside ORDERS_CREATE: an order
 * created unpaid (pending / authorized) is booked when it is paid — the same
 * order twice is one sale (channel_orders is UNIQUE per remote order id).
 */
export const SHOPIFY_WEBHOOK_TOPICS = [
  'ORDERS_CREATE',
  'ORDERS_PAID',
  'ORDERS_CANCELLED',
  'REFUNDS_CREATE',
  'PRODUCTS_DELETE',
  'APP_UNINSTALLED',
] as const
export type ShopifyWebhookTopic = (typeof SHOPIFY_WEBHOOK_TOPICS)[number]

/** `ORDERS_CREATE` → `orders/create` (the X-Shopify-Topic header form). */
export function topicHeaderOf(topic: ShopifyWebhookTopic): string {
  const [a, ...rest] = topic.toLowerCase().split('_')
  return `${a}/${rest.join('_')}`
}

export const SHOPIFY_CALLBACK_PATH = '/api/channels/shopify/callback'
export const SHOPIFY_WEBHOOK_PATH = '/api/webhooks/shopify'
export const SHOPIFY_LAUNCH_PATH = '/api/channels/shopify/launch'
export const SHOPIFY_SETTINGS_PATH = '/settings/integrations/shopify'
/** The start route's HttpOnly cookie: nonce | Sol shop | store (10 minutes, /api/channels/shopify only). */
export const SHOPIFY_STATE_COOKIE = 'sol-shopify-oauth'

/**
 * The shop's myshopify host, exactly as shopify.dev requires it checked —
 * anchored at BOTH ends (without the `$`, `x.myshopify.com.attacker.example`
 * would pass and the code would be sent to an attacker).
 */
const SHOP_HOST = /^[a-zA-Z0-9][a-zA-Z0-9-]*\.myshopify\.com$/

export function isShopDomain(v: unknown): v is string {
  return typeof v === 'string' && v.length <= 255 && SHOP_HOST.test(v)
}

/**
 * What the owner typed → the shop's host, lower case, or null. Takes
 * "x71js0-1x", "x71js0-1x.myshopify.com" or a pasted admin URL
 * ("https://x71js0-1x.myshopify.com/admin", "admin.shopify.com/store/x71js0-1x").
 * A custom domain (www.shop.com) is refused: Shopify names the shop by its
 * myshopify host.
 */
export function normalizeShopDomain(input: string): string | null {
  let s = (input ?? '').trim().toLowerCase()
  if (!s || s.length > 300) return null
  const admin = /^(?:https?:\/\/)?admin\.shopify\.com\/store\/([a-z0-9][a-z0-9-]*)\/?/.exec(s)
  if (admin) s = `${admin[1]}.myshopify.com`
  s = s.replace(/^https?:\/\//, '').replace(/[/?#].*$/, '')
  if (/^[a-z0-9][a-z0-9-]*$/.test(s)) s = `${s}.myshopify.com`
  return isShopDomain(s) ? s : null
}

export type ShopifyAppConfig = { clientId: string; clientSecret: string; appUrl: string }

/**
 * The app's credentials (Shopify Dev Dashboard → the app → Settings →
 * Credentials), server only. null = not set up: the screen says so and no
 * Shopify call is made.
 */
export function shopifyAppConfig(env: Readonly<Record<string, string | undefined>> = process.env): ShopifyAppConfig | null {
  const clientId = (env.SHOPIFY_CLIENT_ID ?? '').trim()
  const clientSecret = (env.SHOPIFY_CLIENT_SECRET ?? '').trim()
  const appUrl = (env.NEXT_PUBLIC_APP_URL ?? '').trim().replace(/\/+$/, '')
  if (!clientId || !clientSecret || !appUrl) return null
  return { clientId, clientSecret, appUrl }
}

/** Every granted scope we need is there (a write_* grant covers its read_*). */
export function missingScopes(granted: string): string[] {
  const have = new Set(
    granted
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  )
  return SHOPIFY_SCOPES.filter((need) => {
    if (have.has(need)) return false
    if (need.startsWith('read_') && have.has(`write_${need.slice(5)}`)) return false
    return true
  })
}
