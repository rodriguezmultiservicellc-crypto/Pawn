/**
 * Sales channels — Shopify and WooCommerce (patches/0275, plan
 * docs/superpowers/plans/2026-12-16-shopify-woocommerce.md). Pure: the browser
 * may import it.
 *
 * Sol is the master: stock, price, text and photos go OUT through the outbox
 * (channel_outbox, drained by outbox-server.ts); a paid order comes back IN
 * through ONE database function, channel_order_ingest(), and becomes a Sol
 * sale — or Needs attention, never half. Every channel speaks through ONE
 * interface, `ChannelAdapter`; the FAKE adapter (fake-adapter.ts) runs the
 * whole flow in tests with no network. C1 has no real adapter: Shopify is C2,
 * WooCommerce C3.
 */

export const CHANNEL_KINDS = ['shopify', 'woocommerce'] as const
export type ChannelKind = (typeof CHANNEL_KINDS)[number]

export function isChannelKind(v: unknown): v is ChannelKind {
  return typeof v === 'string' && (CHANNEL_KINDS as ReadonlyArray<string>).includes(v)
}

/** The CHECK on sales_channels.status (patches/0275) — change both. */
export const CHANNEL_STATUSES = ['connected', 'error', 'disconnected'] as const
export type ChannelStatus = (typeof CHANNEL_STATUSES)[number]

/** The CHECK on channel_listings.status — change both. */
export const LISTING_STATUSES = ['pending', 'live', 'ended', 'error'] as const
export type ListingStatus = (typeof LISTING_STATUSES)[number]

/** The CHECK on channel_orders.status — change both. */
export const CHANNEL_ORDER_STATUSES = ['new', 'sale_created', 'needs_attention', 'ignored'] as const
export type ChannelOrderStatus = (typeof CHANNEL_ORDER_STATUSES)[number]

/** The CHECK on channel_orders.attention_reason — change both (and the words in en.ts / es.ts). */
export const ATTENTION_REASONS = [
  'not_available',
  'not_published',
  'not_listed',
  'unlinked_line',
  'quantity',
  'duplicate_piece',
  'below_consignment_floor',
  'banned_customer',
  'totals_mismatch',
  'currency',
  'zero_total',
  'sale_refused',
] as const
export type AttentionReason = (typeof ATTENTION_REASONS)[number]

/** The CHECK on channel_outbox.kind — change both. */
export type OutboxKind = 'upsert_product' | 'set_quantity' | 'end_listing'

/** A connection as an adapter sees it (its token comes from the Vault in C2, never from this row). */
export type ChannelConnection = {
  id: string
  tenantId: string
  kind: ChannelKind
  shopDomain: string | null
  locationRef: string | null
  /** Where products are published (Shopify: the Online Store publication, patches/0276). */
  publicationRef?: string | null
}

/** What the channel holds for one listing (null = not created there yet). */
export type RemoteIds = {
  productId: string | null
  variantId: string | null
  inventoryItemId: string | null
}

/** One Sol piece as a channel product: from the public view only (no cost, no consignor, no customer). */
export type ChannelProduct = {
  sku: string
  title: string
  description: string
  /** Decimal string, from the database's number (never figured here). */
  price: string
  productType: string
  tags: string[]
  condition: string | null
  /** Stable public image URLs (/s/<slug>/img/<photo>); storage stays private. */
  imageUrls: string[]
}

export type AdapterResult<T> =
  | { ok: true; value: T }
  /** retryable = worth trying again (no answer, 429, 5xx); not = the channel refused it. */
  | { ok: false; error: string; retryable: boolean }

/** A webhook as delivered: raw body + headers (lower-case names). */
export type WebhookInput = { headers: Readonly<Record<string, string>>; rawBody: string }

/**
 * One order line as the channel reported it. Amounts are decimal strings
 * (dollars and cents, at most 4 places) — the database does every sum.
 */
export type ChannelOrderLine = {
  remoteLineId: string | null
  sku: string | null
  title: string
  quantity: number
  unitPrice: string
  lineDiscount: string
  /** null = the channel did not say this line's tax. */
  tax: string | null
}

export type ChannelOrderInput = {
  remoteOrderId: string
  number: string | null
  createdAt: string | null
  currency: string
  contact: { name: string | null; email: string | null; phone: string | null }
  itemsTotal: string
  discount: string
  shipping: string
  tax: string
  total: string
  lines: ChannelOrderLine[]
}

export type ParsedWebhook =
  | { kind: 'order'; eventId: string; topic: string; order: ChannelOrderInput }
  /** A topic Sol does not book (product edits, refunds… — C2 decides what each does). */
  | { kind: 'ignore'; eventId: string | null; topic: string }
  | { kind: 'invalid'; error: string }

/**
 * Everything Sol asks of a channel. Every network call lives behind it; the
 * outbox and the order intake never know which channel they talk to.
 */
export interface ChannelAdapter {
  readonly kind: ChannelKind
  /**
   * Create or update the product (draft → active) and set its quantity. Answers the channel's ids.
   * `lastSent` = the quantity Sol last sent (null = never): a channel that compares before
   * it writes (Shopify's compare-and-swap) never raises a count that changed there.
   */
  upsertProduct(
    conn: ChannelConnection,
    remote: RemoteIds,
    product: ChannelProduct,
    quantity: number,
    lastSent: number | null,
  ): Promise<AdapterResult<RemoteIds>>
  /** Set the quantity of a product the channel already has (`lastSent` as above). */
  setQuantity(conn: ChannelConnection, remote: RemoteIds, quantity: number, lastSent: number | null): Promise<AdapterResult<void>>
  /** Take the product off sale (draft / hidden — never deleted, the page history stays). */
  endListing(conn: ChannelConnection, remote: RemoteIds): Promise<AdapterResult<void>>
  /** The delivery's signature, checked against the shop's webhook secret (constant time). */
  verifyWebhook(input: WebhookInput, secret: string): boolean
  /** The delivery as Sol's order shape (or ignore / invalid). Called only after verifyWebhook. */
  parseWebhook(input: WebhookInput): ParsedWebhook
}

/** What the Sales channels screens show of one channel. */
export type ChannelSummary = {
  id: string | null
  kind: ChannelKind
  status: ChannelStatus
  shopDomain: string | null
  lastOkAt: string | null
  lastError: string | null
  lastErrorAt: string | null
  liveListings: number
}

/** A channel can take publish / remove from staff (anything but disconnected). */
export function channelUsable(c: Pick<ChannelSummary, 'id' | 'status'>): boolean {
  return !!c.id && c.status !== 'disconnected'
}

/** Its name on screen (a brand name: the same in both languages). */
export const CHANNEL_LABEL: Record<ChannelKind, string> = { shopify: 'Shopify', woocommerce: 'WooCommerce' }
