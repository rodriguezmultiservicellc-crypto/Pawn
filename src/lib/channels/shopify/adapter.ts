/**
 * The Shopify adapter (rule 73, patches/0276): the ONE `ChannelAdapter` that
 * talks to a Shopify store. GraphQL Admin API only, version
 * SHOPIFY_API_VERSION. Every mutation and field below was checked against
 * shopify.dev's 2026-10 reference on 2026-12-16 (productSet, productUpdate,
 * productVariantsBulkUpdate, metafieldsSet, publishablePublish,
 * inventorySetQuantities, InventoryItem.inventoryLevel).
 *
 * One Sol piece = one Shopify product with ONE variant (SKU = Sol's SKU,
 * tracked, never sold when out of stock). Multi-unit: each PIECE is its own
 * product at quantity 1 / 0 for now (the grouped count is Eddy's open
 * question — see the plan file).
 *
 * - Create: productSet (options Title / Default Title, the variant with its
 *   quantity at the shop's location, the photos by their stable public URL,
 *   status ACTIVE) → metafieldsSet (which photos were sent) →
 *   publishablePublish to the Online Store publication.
 * - Update: product read (gone on Shopify → created again) → productUpdate
 *   (text, type, tags, ACTIVE) → productVariantsBulkUpdate (price, SKU,
 *   tracked, DENY) → photos ONLY when they changed (productSet files) →
 *   published if it was not → the quantity, compare-and-swap.
 * - Quantity: inventorySetQuantities with `changeFromQuantity` = what Sol
 *   sent last (2026-04+: required, plus an @idempotent key). Stale → the
 *   count is read: already right = done; Sol wants LESS = set again from the
 *   count read; Sol wants MORE than Shopify has = NOT written (Shopify sold
 *   it and the order is on its way) — tried again, then the listing errors.
 * - End: productUpdate status DRAFT (never deleted: the page history stays).
 *
 * Nothing here touches the database or the Vault: the token comes from
 * `deps.accessToken` (tokens-server.ts), the fetch from `deps.fetch`.
 */

import { createHash, randomUUID } from 'node:crypto'
import type { AdapterResult, ChannelAdapter, ChannelConnection, ChannelProduct, RemoteIds, WebhookInput } from '../types'
import { shopifyGraphql, userErrorText, type GqlResult, type UserError } from './graphql'
import type { FetchLike } from './oauth'
import { parseShopifyWebhook, verifyShopifyWebhook } from './webhook'

export const SOL_METAFIELD_NAMESPACE = 'sol_jewelry'
export const SOL_IMAGES_KEY = 'images'

export type ShopifyAdapterDeps = {
  fetch: FetchLike
  /** A live access token for the channel (refreshed when due); null = none (connect again). */
  accessToken: (conn: ChannelConnection) => Promise<string | null>
  /** Told when Shopify refused the token (401): the server marks the channel. */
  onUnauthorized?: (conn: ChannelConnection) => Promise<void>
}

/** Which photos a product carries: the stable URLs, hashed (the product's metafield). */
export function imagesKey(urls: readonly string[]): string {
  return createHash('sha256').update(urls.join('\n')).digest('hex').slice(0, 32)
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export function descriptionHtml(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('')
}

const OPTION = 'Title'
const OPTION_VALUE = 'Default Title'

// ── GraphQL documents ──────────────────────────────────────────────────────

export const PRODUCT_SET = `mutation SolProductSet($identifier: ProductSetIdentifiers, $input: ProductSetInput!) {
  productSet(identifier: $identifier, input: $input, synchronous: true) {
    product { id variants(first: 2) { nodes { id inventoryItem { id } } } }
    userErrors { field message }
  }
}`

export const PRODUCT_READ = `query SolProduct($id: ID!, $ns: String!, $key: String!, $pub: ID!, $hasPub: Boolean!) {
  product(id: $id) {
    id
    status
    metafield(namespace: $ns, key: $key) { value }
    publishedOnPublication(publicationId: $pub) @include(if: $hasPub)
    variants(first: 2) { nodes { id inventoryItem { id } } }
  }
}`

export const PRODUCT_UPDATE = `mutation SolProductUpdate($product: ProductUpdateInput!) {
  productUpdate(product: $product) {
    product { id status }
    userErrors { field message }
  }
}`

export const VARIANTS_UPDATE = `mutation SolVariantsUpdate($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
  productVariantsBulkUpdate(productId: $productId, variants: $variants) {
    productVariants { id }
    userErrors { field message code }
  }
}`

export const METAFIELDS_SET = `mutation SolMetafieldsSet($metafields: [MetafieldsSetInput!]!) {
  metafieldsSet(metafields: $metafields) {
    metafields { id }
    userErrors { field message code }
  }
}`

export const PUBLISH = `mutation SolPublish($id: ID!, $input: [PublicationInput!]!) {
  publishablePublish(id: $id, input: $input) {
    userErrors { field message }
  }
}`

export const SET_QUANTITIES = `mutation SolSetQuantities($input: InventorySetQuantitiesInput!, $key: String!) {
  inventorySetQuantities(input: $input) @idempotent(key: $key) {
    inventoryAdjustmentGroup { id }
    userErrors { code field message }
  }
}`

export const LEVEL_READ = `query SolLevel($id: ID!, $loc: ID!) {
  inventoryItem(id: $id) {
    id
    inventoryLevel(locationId: $loc) { quantities(names: ["available"]) { name quantity } }
  }
}`

type ProductSetData = {
  productSet: {
    product: { id: string; variants: { nodes: Array<{ id: string; inventoryItem: { id: string } | null }> } } | null
    userErrors: UserError[]
  }
}
type ProductReadData = {
  product: {
    id: string
    status: string
    metafield: { value: string } | null
    publishedOnPublication?: boolean
    variants: { nodes: Array<{ id: string; inventoryItem: { id: string } | null }> }
  } | null
}
type UserErrorsOnly<K extends string> = Record<K, { userErrors: UserError[] } | null>
type SetQtyData = { inventorySetQuantities: { inventoryAdjustmentGroup: { id: string } | null; userErrors: UserError[] } | null }
type LevelData = {
  inventoryItem: { id: string; inventoryLevel: { quantities: Array<{ name: string; quantity: number }> } | null } | null
}

const fail = (error: string, retryable: boolean): { ok: false; error: string; retryable: boolean } => ({
  ok: false,
  error: error.slice(0, 500),
  retryable,
})

export class ShopifyAdapter implements ChannelAdapter {
  readonly kind = 'shopify' as const

  constructor(private readonly deps: ShopifyAdapterDeps) {}

  private async gql<T>(conn: ChannelConnection, query: string, variables: Record<string, unknown>): Promise<GqlResult<T>> {
    if (!conn.shopDomain) return { ok: false, error: 'no_shop', retryable: false }
    let token: string | null
    try {
      token = await this.deps.accessToken(conn)
    } catch {
      return { ok: false, error: 'token_read_failed', retryable: true }
    }
    if (!token) return { ok: false, error: 'not_connected', retryable: false }
    const r = await shopifyGraphql<T>(this.deps.fetch, conn.shopDomain, token, query, variables)
    if (!r.ok && r.unauthorized && this.deps.onUnauthorized) {
      try {
        await this.deps.onUnauthorized(conn)
      } catch {
        // marking the channel is best effort; the error is on the listing either way
      }
    }
    return r
  }

  // ── Quantity (compare-and-swap) ──────────────────────────────────────────

  private async casSet(conn: ChannelConnection, inventoryItemId: string, quantity: number, changeFrom: number | null) {
    return this.gql<SetQtyData>(conn, SET_QUANTITIES, {
      key: randomUUID(),
      input: {
        name: 'available',
        reason: 'correction',
        quantities: [{ inventoryItemId, locationId: conn.locationRef, quantity, changeFromQuantity: changeFrom }],
      },
    })
  }

  private async readAvailable(conn: ChannelConnection, inventoryItemId: string): Promise<GqlResult<number | null>> {
    const r = await this.gql<LevelData>(conn, LEVEL_READ, { id: inventoryItemId, loc: conn.locationRef })
    if (!r.ok) return r
    const level = r.data.inventoryItem?.inventoryLevel
    if (!level) return { ok: true, data: null }
    const q = level.quantities.find((x) => x.name === 'available')
    return { ok: true, data: q ? q.quantity : null }
  }

  async setQuantity(conn: ChannelConnection, remote: RemoteIds, quantity: number, lastSent: number | null): Promise<AdapterResult<void>> {
    if (!conn.locationRef) return fail('no_location', false)
    if (!remote.inventoryItemId) return fail('not_created', false)
    const id = remote.inventoryItemId

    const first = await this.casSet(conn, id, quantity, lastSent)
    if (!first.ok) return fail(first.error, first.retryable)
    const errs = first.data.inventorySetQuantities?.userErrors ?? []
    if (errs.length === 0) return { ok: true, value: undefined }
    if (!errs.some((e) => e.code === 'CHANGE_FROM_QUANTITY_STALE')) return fail(userErrorText(errs) ?? 'refused', false)

    // Shopify's count is not what Sol sent last: read it before deciding.
    const now = await this.readAvailable(conn, id)
    if (!now.ok) return fail(now.error, now.retryable)
    if (now.data === null) return fail('not_stocked_at_location', false)
    if (now.data === quantity) return { ok: true, value: undefined }
    if (quantity > now.data) {
      // Shopify has FEWER than Sol wants to show: it sold there (the order is
      // on its way) or someone changed it there. Never raise it blindly.
      return fail(`channel_count_lower:${now.data}`, true)
    }
    const again = await this.casSet(conn, id, quantity, now.data)
    if (!again.ok) return fail(again.error, again.retryable)
    const errs2 = again.data.inventorySetQuantities?.userErrors ?? []
    if (errs2.length === 0) return { ok: true, value: undefined }
    // Changed again in between: try again later from the next count.
    return fail(userErrorText(errs2) ?? 'refused', errs2.some((e) => e.code === 'CHANGE_FROM_QUANTITY_STALE'))
  }

  // ── Product ──────────────────────────────────────────────────────────────

  private async publish(conn: ChannelConnection, productId: string): Promise<AdapterResult<void>> {
    if (!conn.publicationRef) return { ok: true, value: undefined }
    const r = await this.gql<UserErrorsOnly<'publishablePublish'>>(conn, PUBLISH, {
      id: productId,
      input: [{ publicationId: conn.publicationRef }],
    })
    if (!r.ok) return fail(r.error, r.retryable)
    const e = userErrorText(r.data.publishablePublish?.userErrors)
    return e ? fail(e, false) : { ok: true, value: undefined }
  }

  private async setImagesKey(conn: ChannelConnection, productId: string, key: string): Promise<void> {
    // Best effort: without it the photos are only sent again on the next update.
    await this.gql<UserErrorsOnly<'metafieldsSet'>>(conn, METAFIELDS_SET, {
      metafields: [{ ownerId: productId, namespace: SOL_METAFIELD_NAMESPACE, key: SOL_IMAGES_KEY, type: 'single_line_text_field', value: key }],
    })
  }

  private files(p: ChannelProduct) {
    return p.imageUrls.map((u) => ({ originalSource: u, contentType: 'IMAGE', alt: p.title.slice(0, 500) }))
  }

  private async create(conn: ChannelConnection, p: ChannelProduct, quantity: number): Promise<AdapterResult<RemoteIds>> {
    const r = await this.gql<ProductSetData>(conn, PRODUCT_SET, {
      identifier: null,
      input: {
        title: p.title,
        descriptionHtml: descriptionHtml(p.description),
        productType: p.productType,
        tags: p.tags,
        status: 'ACTIVE',
        productOptions: [{ name: OPTION, values: [{ name: OPTION_VALUE }] }],
        variants: [
          {
            optionValues: [{ optionName: OPTION, name: OPTION_VALUE }],
            price: p.price,
            sku: p.sku,
            inventoryPolicy: 'DENY',
            inventoryItem: { sku: p.sku, tracked: true },
            inventoryQuantities: [{ locationId: conn.locationRef, name: 'available', quantity }],
          },
        ],
        files: this.files(p),
      },
    })
    if (!r.ok) return fail(r.error, r.retryable)
    const e = userErrorText(r.data.productSet?.userErrors)
    const product = r.data.productSet?.product
    if (e || !product) return fail(e ?? 'no_product', false)
    const v = product.variants.nodes[0]
    if (!v?.inventoryItem?.id) return fail('no_variant', false)
    const ids: RemoteIds = { productId: product.id, variantId: v.id, inventoryItemId: v.inventoryItem.id }
    // The product exists from here: the ids go back whatever follows (a lost
    // id would make a second product). A failed publish is fixed by the
    // nightly check (it publishes what is not).
    await this.setImagesKey(conn, product.id, imagesKey(p.imageUrls))
    const pub = await this.publish(conn, product.id)
    if (!pub.ok) console.warn('[shopify] publish after create', conn.id, pub.error)
    return { ok: true, value: ids }
  }

  async upsertProduct(
    conn: ChannelConnection,
    remote: RemoteIds,
    p: ChannelProduct,
    quantity: number,
    lastSent: number | null,
  ): Promise<AdapterResult<RemoteIds>> {
    if (!conn.locationRef) return fail('no_location', false)
    if (!remote.productId) return this.create(conn, p, quantity)

    const read = await this.gql<ProductReadData>(conn, PRODUCT_READ, {
      id: remote.productId,
      ns: SOL_METAFIELD_NAMESPACE,
      key: SOL_IMAGES_KEY,
      pub: conn.publicationRef ?? 'gid://shopify/Publication/0',
      hasPub: !!conn.publicationRef,
    })
    if (!read.ok) return fail(read.error, read.retryable)
    const cur = read.data.product
    // Deleted on Shopify (the webhook may not have come): make it again.
    if (!cur) return this.create(conn, p, quantity)
    if (cur.variants.nodes.length !== 1) return fail('several_variants', false)
    const v = cur.variants.nodes[0]
    const ids: RemoteIds = { productId: cur.id, variantId: v.id, inventoryItemId: v.inventoryItem?.id ?? remote.inventoryItemId }

    const up = await this.gql<UserErrorsOnly<'productUpdate'>>(conn, PRODUCT_UPDATE, {
      product: {
        id: cur.id,
        title: p.title,
        descriptionHtml: descriptionHtml(p.description),
        productType: p.productType,
        tags: p.tags,
        status: 'ACTIVE',
      },
    })
    if (!up.ok) return fail(up.error, up.retryable)
    const upErr = userErrorText(up.data.productUpdate?.userErrors)
    if (upErr) return fail(upErr, false)

    const vu = await this.gql<UserErrorsOnly<'productVariantsBulkUpdate'>>(conn, VARIANTS_UPDATE, {
      productId: cur.id,
      variants: [{ id: v.id, price: p.price, inventoryPolicy: 'DENY', inventoryItem: { sku: p.sku, tracked: true } }],
    })
    if (!vu.ok) return fail(vu.error, vu.retryable)
    const vuErr = userErrorText(vu.data.productVariantsBulkUpdate?.userErrors)
    if (vuErr) return fail(vuErr, false)

    const key = imagesKey(p.imageUrls)
    if (cur.metafield?.value !== key) {
      // productSet's files list is the product's photos: only sent when they changed.
      const fr = await this.gql<ProductSetData>(conn, PRODUCT_SET, { identifier: { id: cur.id }, input: { files: this.files(p) } })
      if (!fr.ok) return fail(fr.error, fr.retryable)
      const fErr = userErrorText(fr.data.productSet?.userErrors)
      if (fErr) return fail(fErr, false)
      await this.setImagesKey(conn, cur.id, key)
    }

    if (conn.publicationRef && cur.publishedOnPublication === false) {
      const pub = await this.publish(conn, cur.id)
      if (!pub.ok) return fail(pub.error, pub.retryable)
    }

    const q = await this.setQuantity(conn, ids, quantity, lastSent)
    if (!q.ok) return q
    return { ok: true, value: ids }
  }

  async endListing(conn: ChannelConnection, remote: RemoteIds): Promise<AdapterResult<void>> {
    if (!remote.productId) return { ok: true, value: undefined }
    const r = await this.gql<UserErrorsOnly<'productUpdate'>>(conn, PRODUCT_UPDATE, { product: { id: remote.productId, status: 'DRAFT' } })
    if (!r.ok) return fail(r.error, r.retryable)
    const e = userErrorText(r.data.productUpdate?.userErrors)
    // Already gone on Shopify: nothing left to take off.
    if (e && /not exist|not found/i.test(e)) return { ok: true, value: undefined }
    return e ? fail(e, false) : { ok: true, value: undefined }
  }

  verifyWebhook(input: WebhookInput, secret: string): boolean {
    return verifyShopifyWebhook(input, secret)
  }

  parseWebhook(input: WebhookInput) {
    return parseShopifyWebhook(input)
  }
}
