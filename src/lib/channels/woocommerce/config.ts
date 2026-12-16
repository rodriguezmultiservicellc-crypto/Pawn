/**
 * WooCommerce (sales channels C3, patches/0283, rule 73) — what never
 * changes, and the rules for what the owner types. Pure: the browser may
 * import it.
 *
 * A WooCommerce store is a self-hosted WordPress site. Sol talks to its REST
 * API v3 (`<site>/wp-json/wc/v3/`) with a consumer key + secret the owner
 * makes in WooCommerce → Settings → Advanced → REST API (Read/Write) and
 * pastes in Sol. Nothing here calls the site.
 */

export const WOO_API_PREFIX = '/wp-json/wc/v3'
export const WOO_SETTINGS_PATH = '/settings/integrations/woocommerce'

/** The webhooks Sol keeps on the site (one each, pointing at this channel's address). */
export const WOO_WEBHOOK_TOPICS = ['order.created', 'order.updated', 'product.deleted'] as const
export type WooWebhookTopic = (typeof WOO_WEBHOOK_TOPICS)[number]

/** Where a channel's webhooks land: the channel id in the path, the signature proves it. */
export function wooWebhookPath(channelId: string): string {
  return `/api/webhooks/woocommerce/${channelId}`
}

/** The name Sol gives its webhooks on the site (so the owner knows whose they are). */
export const WOO_WEBHOOK_NAME_PREFIX = 'Sol Jewelry Suite'

/**
 * The site address as the database keeps it (the CHECK in patches/0283 —
 * change both): https, lower-case host with a dot, an optional path, no
 * port / user / query / fragment, no trailing slash. An address pasted from
 * the admin (…/wp-admin/…) or the API (…/wp-json/…) is cut back to the site.
 * http:// is refused (the keys travel in every request). null = not usable.
 */
export function cleanSiteUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  let s = raw.trim()
  if (!s || s.length > 255) return null
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `https://${s}`
  let u: URL
  try {
    u = new URL(s)
  } catch {
    return null
  }
  if (u.protocol !== 'https:') return null
  if (u.username || u.password || u.port) return null
  const host = u.hostname.toLowerCase()
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(host)) return null
  // An IP address is not a site name (and never a public shop).
  if (/^\d+(\.\d+){3}$/.test(host)) return null
  let path = u.pathname
  const cut = path.search(/\/(wp-admin|wp-json|wp-login\.php)(\/|$)/i)
  if (cut >= 0) path = path.slice(0, cut)
  path = path.replace(/\/+$/, '')
  if (path && !/^(\/[A-Za-z0-9._~%-]+)+$/.test(path)) return null
  const out = `https://${host}${path}`
  return out.length <= 255 ? out : null
}

/** A consumer key / secret as WooCommerce makes them (ck_… / cs_…). */
export function isConsumerKey(v: unknown): v is string {
  return typeof v === 'string' && /^ck_[A-Za-z0-9]{20,64}$/.test(v)
}
export function isConsumerSecret(v: unknown): v is string {
  return typeof v === 'string' && /^cs_[A-Za-z0-9]{20,64}$/.test(v)
}

/** One answer from the site (what the server's request helper gives the adapter). */
export type WooResponse =
  | {
      ok: true
      status: number
      json: unknown
      /** X-WP-TotalPages on a list, else null. */
      totalPages: number | null
    }
  | {
      ok: false
      /** null = no HTTP answer at all. */
      status: number | null
      /** WooCommerce's own code (woocommerce_rest_…) when it gave one, else ours. */
      error: string
      /** A 404 the caller may want to tell apart (a product gone). */
      notFound: boolean
      /** Worth trying again: no answer, a timeout, 429, 5xx. */
      retryable: boolean
    }

export type WooMethod = 'GET' | 'POST' | 'PUT' | 'DELETE'

export type WooCall = (
  method: WooMethod,
  path: string,
  opts?: { query?: Record<string, string | number | boolean>; body?: unknown },
) => Promise<WooResponse>
