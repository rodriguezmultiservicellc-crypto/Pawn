/**
 * The pings Sol sends a website (patches/0254, 0259). Pure.
 *
 * STOREFRONT_EVENT_TYPES is the CHECK on storefront_events.type in
 * patches/0254 — change both (src/lib/developers/doc.test.ts reads the
 * patch and fails when they differ). `ping.test` is not an outbox type: it
 * is the one signed POST that PUT /webhook sends right after registering.
 */

export const STOREFRONT_EVENT_TYPES = [
  'item.available',
  'item.changed',
  'item.unavailable',
  'shop.changed',
  'order.updated',
] as const
export type StorefrontEventType = (typeof STOREFRONT_EVENT_TYPES)[number]

/** item.unavailable's `data.state` (storefront_inventory_events, patches/0254 / 0259). */
export const ITEM_UNAVAILABLE_STATES = ['sold', 'reserved', 'removed'] as const

/** Sent once after PUT /webhook registers an address (webhook/route.ts). */
export const TEST_PING_TYPE = 'ping.test' as const

/**
 * Sent once when the owner deletes the website (T-5), signed with its secret
 * before the secret is cleared — not an outbox type. Every later call with
 * that website's tokens answers 410 site_deleted.
 */
export const SITE_DELETED_TYPE = 'site.deleted' as const
