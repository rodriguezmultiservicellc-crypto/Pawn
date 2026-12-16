/**
 * Shopify operations beyond the outbox (patches/0276): the location list,
 * the Online Store publication, the webhook subscriptions, link-by-SKU
 * candidates, the disconnect's "set to 0", and the nightly check. Pure apart
 * from the `gql` passed in (tests mock it); the database side is
 * connect-server.ts / reconcile-server.ts.
 *
 * shopify.dev 2026-10: locations (read_locations), publications
 * (read_publications; Publication.supportsFuturePublishing — "only online
 * store channels support scheduled publishing", publishablePublish),
 * webhookSubscriptions / webhookSubscriptionCreate (WebhookSubscriptionInput
 * { uri }) / webhookSubscriptionDelete, productVariants (sku, product,
 * inventoryItem.inventoryLevel(locationId)), nodes(ids).
 */

import { topicHeaderOf, SHOPIFY_WEBHOOK_TOPICS, type ShopifyWebhookTopic } from './config'
import { userErrorText, type GqlResult, type UserError } from './graphql'
import type { ShopifyImportNode } from '../import'

export type Gql = <T>(query: string, variables?: Record<string, unknown>) => Promise<GqlResult<T>>

export type ShopifyLocation = { id: string; name: string }

export const LOCATIONS = `query SolLocations {
  locations(first: 50) { nodes { id name } }
}`

export async function listLocations(gql: Gql): Promise<GqlResult<ShopifyLocation[]>> {
  const r = await gql<{ locations: { nodes: ShopifyLocation[] } }>(LOCATIONS)
  if (!r.ok) return r
  return { ok: true, data: r.data.locations.nodes.filter((l) => typeof l.id === 'string' && typeof l.name === 'string') }
}

export const SHOP_INFO = `query SolShop { shop { name myshopifyDomain } }`

export async function shopInfo(gql: Gql): Promise<GqlResult<{ name: string; myshopifyDomain: string }>> {
  const r = await gql<{ shop: { name: string; myshopifyDomain: string } }>(SHOP_INFO)
  return r.ok ? { ok: true, data: r.data.shop } : r
}

export const PUBLICATIONS = `query SolPublications {
  publications(first: 50) { nodes { id supportsFuturePublishing catalog { title } } }
}`

/**
 * The Online Store publication: the one that supports future publishing
 * (only online store channels do), "Online Store" by catalog title first
 * when there are several. null = the store has no Online Store channel.
 */
export async function onlineStorePublication(gql: Gql): Promise<GqlResult<string | null>> {
  const r = await gql<{
    publications: { nodes: Array<{ id: string; supportsFuturePublishing: boolean; catalog: { title: string } | null }> }
  }>(PUBLICATIONS)
  if (!r.ok) return r
  const online = r.data.publications.nodes.filter((p) => p.supportsFuturePublishing)
  const named = online.find((p) => /online store/i.test(p.catalog?.title ?? ''))
  return { ok: true, data: (named ?? online[0])?.id ?? null }
}

// ── Webhooks ───────────────────────────────────────────────────────────────

export const WEBHOOKS_LIST = `query SolWebhooks {
  webhookSubscriptions(first: 100) { nodes { id topic uri } }
}`

export const WEBHOOK_CREATE = `mutation SolWebhookCreate($topic: WebhookSubscriptionTopic!, $webhookSubscription: WebhookSubscriptionInput!) {
  webhookSubscriptionCreate(topic: $topic, webhookSubscription: $webhookSubscription) {
    webhookSubscription { id topic uri }
    userErrors { field message }
  }
}`

export const WEBHOOK_DELETE = `mutation SolWebhookDelete($id: ID!) {
  webhookSubscriptionDelete(id: $id) {
    deletedWebhookSubscriptionId
    userErrors { field message }
  }
}`

type Sub = { id: string; topic: string; uri: string }

export type WebhookReport = { created: string[]; present: string[]; failed: Array<{ topic: string; error: string }> }

/** Every topic Sol needs, subscribed to OUR address; anything missing is made (Shopify deletes a subscription after 8 failed deliveries). */
export async function ensureWebhooks(gql: Gql, uri: string): Promise<GqlResult<WebhookReport>> {
  const list = await gql<{ webhookSubscriptions: { nodes: Sub[] } }>(WEBHOOKS_LIST)
  if (!list.ok) return list
  const have = new Set(list.data.webhookSubscriptions.nodes.filter((s) => s.uri === uri).map((s) => s.topic))
  const report: WebhookReport = { created: [], present: [], failed: [] }
  for (const topic of SHOPIFY_WEBHOOK_TOPICS) {
    if (have.has(topic)) {
      report.present.push(topic)
      continue
    }
    const r = await gql<{ webhookSubscriptionCreate: { webhookSubscription: Sub | null; userErrors: UserError[] } | null }>(WEBHOOK_CREATE, {
      topic,
      webhookSubscription: { uri },
    })
    if (!r.ok) {
      report.failed.push({ topic, error: r.error })
      continue
    }
    const e = userErrorText(r.data.webhookSubscriptionCreate?.userErrors)
    if (e || !r.data.webhookSubscriptionCreate?.webhookSubscription) report.failed.push({ topic, error: e ?? 'not_created' })
    else report.created.push(topic)
  }
  return { ok: true, data: report }
}

/** Sol's subscriptions removed (disconnect). Best effort: answers how many went. */
export async function deleteWebhooks(gql: Gql, uri: string): Promise<number> {
  const list = await gql<{ webhookSubscriptions: { nodes: Sub[] } }>(WEBHOOKS_LIST)
  if (!list.ok) return 0
  let n = 0
  for (const s of list.data.webhookSubscriptions.nodes.filter((x) => x.uri === uri)) {
    const r = await gql<{ webhookSubscriptionDelete: { deletedWebhookSubscriptionId: string | null } | null }>(WEBHOOK_DELETE, { id: s.id })
    if (r.ok && r.data.webhookSubscriptionDelete?.deletedWebhookSubscriptionId) n++
  }
  return n
}

export function topicLabel(t: ShopifyWebhookTopic): string {
  return topicHeaderOf(t)
}

// ── Link existing products by SKU ──────────────────────────────────────────

export const VARIANTS_PAGE = `query SolVariants($after: String, $loc: ID!) {
  productVariants(first: 100, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes {
      id
      sku
      title
      product { id title status variants(first: 2) { nodes { id } } }
      inventoryItem { id inventoryLevel(locationId: $loc) { quantities(names: ["available"]) { name quantity } } }
    }
  }
}`

type VariantNode = {
  id: string
  sku: string | null
  title: string
  product: { id: string; title: string; status: string; variants: { nodes: Array<{ id: string }> } }
  inventoryItem: { id: string; inventoryLevel: { quantities: Array<{ name: string; quantity: number }> } | null } | null
}

export type LinkCandidate = { sku: string; product_id: string; variant_id: string; inventory_item_id: string; quantity: number }
export type LinkSkip = { title: string; sku: string | null; why: 'no_sku' | 'several_variants' | 'not_at_location' | 'duplicate_sku' }

/** Sorts Shopify's variants: what MAY be linked (exact SKU, one-variant product, stocked at the location) and what may not, with why. Never guesses. */
export function sortVariants(nodes: readonly VariantNode[]): { candidates: LinkCandidate[]; skipped: LinkSkip[] } {
  const candidates: LinkCandidate[] = []
  const skipped: LinkSkip[] = []
  const bySku = new Map<string, number>()
  for (const n of nodes) {
    const sku = (n.sku ?? '').trim()
    if (sku) bySku.set(sku, (bySku.get(sku) ?? 0) + 1)
  }
  for (const n of nodes) {
    const sku = (n.sku ?? '').trim()
    const title = n.product?.title ?? n.title
    if (!sku) skipped.push({ title, sku: null, why: 'no_sku' })
    else if ((bySku.get(sku) ?? 0) > 1) skipped.push({ title, sku, why: 'duplicate_sku' })
    else if ((n.product?.variants.nodes.length ?? 0) !== 1) skipped.push({ title, sku, why: 'several_variants' })
    else if (!n.inventoryItem?.inventoryLevel) skipped.push({ title, sku, why: 'not_at_location' })
    else {
      const q = n.inventoryItem.inventoryLevel.quantities.find((x) => x.name === 'available')?.quantity ?? 0
      candidates.push({ sku, product_id: n.product.id, variant_id: n.id, inventory_item_id: n.inventoryItem.id, quantity: q })
    }
  }
  return { candidates, skipped }
}

export const MAX_VARIANT_PAGES = 50

/** Every variant of the store (100 a page, at most MAX_VARIANT_PAGES pages). `complete` false = there were more. */
export async function allVariants(gql: Gql, locationId: string): Promise<GqlResult<{ nodes: VariantNode[]; complete: boolean }>> {
  const nodes: VariantNode[] = []
  let after: string | null = null
  for (let page = 0; page < MAX_VARIANT_PAGES; page++) {
    const r: GqlResult<{
      productVariants: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: VariantNode[] }
    }> = await gql(VARIANTS_PAGE, { after, loc: locationId })
    if (!r.ok) return r
    nodes.push(...r.data.productVariants.nodes)
    if (!r.data.productVariants.pageInfo.hasNextPage) return { ok: true, data: { nodes, complete: true } }
    after = r.data.productVariants.pageInfo.endCursor
  }
  return { ok: true, data: { nodes, complete: false } }
}

// ── Import products (src/lib/channels/import.ts) ──────────────────────────
//
// Checked against shopify.dev, Admin GraphQL 2026-10 (2026-12-16):
//   QueryRoot.products(first, after, query) — query "status:active" (the
//     default filter value; Shopify shows only ACTIVE products in channels);
//   Product.id / title / description (String!, HTML removed) / status /
//     variantsCount (Count: count) / media(first) (MediaConnection; Product.images
//     is deprecated) / variants(first);
//   MediaImage.image (Image, null until READY) → Image.url (URL!);
//   ProductVariant.id / sku (String, nullable) / price (Money!, decimal string) /
//     inventoryItem (InventoryItem!) → InventoryItem.inventoryLevel(locationId)
//     → InventoryLevel.quantities(names: [String!]!) → InventoryQuantity name / quantity.
// InventoryItem.unitCost is NOT read: with granular permissions it needs the
// "View product costs" permission, and an access error fails the whole query.
// 25 a page: media ≤ 6 and two variants keep each page well under Shopify's
// 1,000-point single query cost.

const IMPORT_PRODUCT_FIELDS = `fragment SolImportProduct on Product {
  id
  title
  description
  status
  variantsCount { count }
  media(first: 6) { nodes { ... on MediaImage { image { url } } } }
  variants(first: 2) {
    nodes {
      id
      sku
      price
      inventoryItem { id inventoryLevel(locationId: $loc) { quantities(names: ["available"]) { name quantity } } }
    }
  }
}`

export const IMPORT_PRODUCTS_PAGE = `query SolImportProducts($after: String, $loc: ID!) {
  products(first: 25, after: $after, query: "status:active") {
    pageInfo { hasNextPage endCursor }
    nodes { ...SolImportProduct }
  }
}
${IMPORT_PRODUCT_FIELDS}`

export const IMPORT_PRODUCTS_BY_ID = `query SolImportProductsById($ids: [ID!]!, $loc: ID!) {
  nodes(ids: $ids) { ... on Product { ...SolImportProduct } }
}
${IMPORT_PRODUCT_FIELDS}`

export const MAX_IMPORT_PAGES = 80

/** Every ACTIVE product (25 a page, at most MAX_IMPORT_PAGES pages). `complete` false = there were more. */
export async function allImportProducts(gql: Gql, locationId: string): Promise<GqlResult<{ nodes: ShopifyImportNode[]; complete: boolean }>> {
  const nodes: ShopifyImportNode[] = []
  let after: string | null = null
  for (let page = 0; page < MAX_IMPORT_PAGES; page++) {
    const r: GqlResult<{
      products: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: ShopifyImportNode[] }
    }> = await gql(IMPORT_PRODUCTS_PAGE, { after, loc: locationId })
    if (!r.ok) return r
    nodes.push(...r.data.products.nodes)
    if (!r.data.products.pageInfo.hasNextPage) return { ok: true, data: { nodes, complete: true } }
    after = r.data.products.pageInfo.endCursor
  }
  return { ok: true, data: { nodes, complete: false } }
}

/** The given products read again (the import never trusts the browser), 25 at a time. A missing one is left out. */
export async function importProductsById(gql: Gql, locationId: string, ids: readonly string[]): Promise<GqlResult<ShopifyImportNode[]>> {
  const out: ShopifyImportNode[] = []
  for (let i = 0; i < ids.length; i += 25) {
    const r = await gql<{ nodes: Array<ShopifyImportNode | Record<string, never> | null> }>(IMPORT_PRODUCTS_BY_ID, {
      ids: ids.slice(i, i + 25),
      loc: locationId,
    })
    if (!r.ok) return r
    for (const n of r.data.nodes) if (n && typeof (n as ShopifyImportNode).id === 'string') out.push(n as ShopifyImportNode)
  }
  return { ok: true, data: out }
}

// ── Disconnect: nothing left for sale on Shopify ───────────────────────────

export const ZERO_QUANTITIES = `mutation SolZero($input: InventorySetQuantitiesInput!, $key: String!) {
  inventorySetQuantities(input: $input) @idempotent(key: $key) {
    inventoryAdjustmentGroup { id }
    userErrors { code field message }
  }
}`

/**
 * Sets every given inventory item to 0 at the location (50 a call). After
 * a disconnect nothing keeps those counts true, so nothing must stay for
 * sale. `changeFromQuantity: null` = no compare (shopify.dev: pass null
 * explicitly to opt out) — 0 is right whatever the count was.
 */
export async function zeroQuantities(gql: Gql, locationId: string, inventoryItemIds: readonly string[], key: (i: number) => string): Promise<number> {
  let n = 0
  for (let i = 0; i < inventoryItemIds.length; i += 50) {
    const chunk = inventoryItemIds.slice(i, i + 50)
    const r = await gql<{ inventorySetQuantities: { userErrors: UserError[] } | null }>(ZERO_QUANTITIES, {
      key: key(i),
      input: {
        name: 'available',
        reason: 'correction',
        quantities: chunk.map((id) => ({ inventoryItemId: id, locationId, quantity: 0, changeFromQuantity: null })),
      },
    })
    if (r.ok && (r.data.inventorySetQuantities?.userErrors ?? []).length === 0) n += chunk.length
  }
  return n
}

// ── The nightly check ──────────────────────────────────────────────────────

export const NODES_CHECK = `query SolCheck($ids: [ID!]!, $loc: ID!, $pub: ID!, $hasPub: Boolean!) {
  nodes(ids: $ids) {
    ... on ProductVariant {
      id
      sku
      price
      product { id status publishedOnPublication(publicationId: $pub) @include(if: $hasPub) }
      inventoryItem { id inventoryLevel(locationId: $loc) { quantities(names: ["available"]) { name quantity } } }
    }
  }
}`

export type CheckNode = {
  id: string
  sku: string | null
  price: string
  product: { id: string; status: string; publishedOnPublication?: boolean } | null
  inventoryItem: { id: string; inventoryLevel: { quantities: Array<{ name: string; quantity: number }> } | null } | null
} | null

/** One live listing as Sol holds it. */
export type ListingForCheck = {
  listingId: string
  sku: string
  variantId: string
  /** What Sol last sent. */
  pushedQuantity: number | null
  /** What Sol wants now (1 while the channel may sell the piece, else 0). */
  wantQuantity: number
  price: string
}

export type Drift =
  | { listingId: string; sku: string; kind: 'missing' }
  | { listingId: string; sku: string; kind: 'not_active'; status: string }
  | { listingId: string; sku: string; kind: 'not_published' }
  | { listingId: string; sku: string; kind: 'sku'; shopify: string | null }
  | { listingId: string; sku: string; kind: 'price'; shopify: string }
  | { listingId: string; sku: string; kind: 'quantity'; shopify: number | null; sol: number }

function samePrice(a: string, b: string): boolean {
  const x = Number(a)
  const y = Number(b)
  return Number.isFinite(x) && Number.isFinite(y) && Math.round(x * 100) === Math.round(y * 100)
}

/** Sol vs Shopify for each live listing. Pure. */
export function compareListings(listings: readonly ListingForCheck[], nodes: ReadonlyMap<string, CheckNode>, hasPublication: boolean): Drift[] {
  const out: Drift[] = []
  for (const l of listings) {
    const n = nodes.get(l.variantId) ?? null
    if (!n || !n.product) {
      out.push({ listingId: l.listingId, sku: l.sku, kind: 'missing' })
      continue
    }
    if (l.wantQuantity > 0 && n.product.status !== 'ACTIVE') {
      out.push({ listingId: l.listingId, sku: l.sku, kind: 'not_active', status: n.product.status })
    }
    if (hasPublication && l.wantQuantity > 0 && n.product.publishedOnPublication === false) {
      out.push({ listingId: l.listingId, sku: l.sku, kind: 'not_published' })
    }
    if ((n.sku ?? '') !== l.sku) out.push({ listingId: l.listingId, sku: l.sku, kind: 'sku', shopify: n.sku })
    if (l.wantQuantity > 0 && !samePrice(n.price, l.price)) out.push({ listingId: l.listingId, sku: l.sku, kind: 'price', shopify: n.price })
    const q = n.inventoryItem?.inventoryLevel?.quantities.find((x) => x.name === 'available')?.quantity ?? null
    if (q !== l.wantQuantity) out.push({ listingId: l.listingId, sku: l.sku, kind: 'quantity', shopify: q, sol: l.wantQuantity })
  }
  return out
}

/**
 * What the nightly check sends again on its own (Sol is the master): a
 * count Shopify shows ABOVE what Sol wants (the oversell risk) → a
 * quantity push; a price / SKU / status / publication that differs → an
 * upsert. A count BELOW is only reported (it may be an order on its way).
 */
export function fixesFor(drift: readonly Drift[]): { setQuantity: string[]; upsert: string[] } {
  const q = new Set<string>()
  const u = new Set<string>()
  for (const d of drift) {
    if (d.kind === 'quantity' && d.shopify !== null && d.shopify > d.sol) q.add(d.listingId)
    if (d.kind === 'price' || d.kind === 'sku' || d.kind === 'not_active' || d.kind === 'not_published') u.add(d.listingId)
  }
  return { setQuantity: [...q], upsert: [...u] }
}
