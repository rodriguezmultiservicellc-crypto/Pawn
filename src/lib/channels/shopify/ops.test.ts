/**
 * Shopify operations with GraphQL faked: webhooks, Online Store, link-by-SKU
 * sorting, the nightly comparison. No network.
 */
import { describe, expect, it } from 'vitest'
import type { GqlResult } from './graphql'
import {
  compareListings,
  ensureWebhooks,
  fixesFor,
  onlineStorePublication,
  sortVariants,
  zeroQuantities,
  type CheckNode,
  type Gql,
  type ListingForCheck,
} from './ops'

function fakeGql(answer: (query: string, vars: Record<string, unknown>) => unknown) {
  const calls: Array<{ op: string; vars: Record<string, unknown> }> = []
  const gql: Gql = async <T,>(query: string, vars: Record<string, unknown> = {}) => {
    const op = /(?:mutation|query)\s+(\w+)/.exec(query)?.[1] ?? '?'
    calls.push({ op, vars })
    return { ok: true, data: answer(op, vars) as T } as GqlResult<T>
  }
  return { gql, calls }
}

const URI = 'https://app.example.com/api/webhooks/shopify'

describe('ensureWebhooks', () => {
  it('creates only the topics missing at OUR address', async () => {
    const { gql, calls } = fakeGql((op) =>
      op === 'SolWebhooks'
        ? {
            webhookSubscriptions: {
              nodes: [
                { id: 'w1', topic: 'ORDERS_CREATE', uri: URI },
                { id: 'w2', topic: 'ORDERS_PAID', uri: 'https://elsewhere.example/hook' },
              ],
            },
          }
        : { webhookSubscriptionCreate: { webhookSubscription: { id: 'n', topic: 'x', uri: URI }, userErrors: [] } },
    )
    const r = await ensureWebhooks(gql, URI)
    expect(r.ok && r.data.present).toEqual(['ORDERS_CREATE'])
    expect(r.ok && r.data.created).toEqual(['ORDERS_PAID', 'ORDERS_CANCELLED', 'REFUNDS_CREATE', 'PRODUCTS_DELETE', 'APP_UNINSTALLED'])
    const create = calls.filter((c) => c.op === 'SolWebhookCreate')
    expect(create[0].vars).toEqual({ topic: 'ORDERS_PAID', webhookSubscription: { uri: URI } })
  })
})

describe('onlineStorePublication', () => {
  it('picks the publication that supports future publishing (the Online Store)', async () => {
    const { gql } = fakeGql(() => ({
      publications: {
        nodes: [
          { id: 'gid://shopify/Publication/1', supportsFuturePublishing: false, catalog: { title: 'Point of Sale' } },
          { id: 'gid://shopify/Publication/2', supportsFuturePublishing: true, catalog: { title: 'Online Store' } },
        ],
      },
    }))
    expect(await onlineStorePublication(gql)).toEqual({ ok: true, data: 'gid://shopify/Publication/2' })
  })
  it('none = null (published nowhere, said on the page)', async () => {
    const { gql } = fakeGql(() => ({ publications: { nodes: [] } }))
    expect(await onlineStorePublication(gql)).toEqual({ ok: true, data: null })
  })
})

const variant = (over: Record<string, unknown>) => ({
  id: 'gid://shopify/ProductVariant/1',
  sku: 'A-1',
  title: 'Default Title',
  product: { id: 'gid://shopify/Product/1', title: 'Ring', status: 'ACTIVE', variants: { nodes: [{ id: 'v' }] } },
  inventoryItem: { id: 'gid://shopify/InventoryItem/1', inventoryLevel: { quantities: [{ name: 'available', quantity: 1 }] } },
  ...over,
})

describe('sortVariants (link by SKU — never guessed)', () => {
  it('links only an exact SKU on a one-variant product stocked at the location', () => {
    const r = sortVariants([
      variant({}),
      variant({ id: 'v2', sku: '' }),
      variant({ id: 'v3', sku: 'B-2', product: { id: 'p3', title: 'Chain', status: 'ACTIVE', variants: { nodes: [{ id: 'a' }, { id: 'b' }] } } }),
      variant({ id: 'v4', sku: 'C-3', inventoryItem: { id: 'i4', inventoryLevel: null } }),
      variant({ id: 'v5', sku: 'D-4' }),
      variant({ id: 'v6', sku: 'D-4' }),
    ] as never)
    expect(r.candidates).toEqual([
      { sku: 'A-1', product_id: 'gid://shopify/Product/1', variant_id: 'gid://shopify/ProductVariant/1', inventory_item_id: 'gid://shopify/InventoryItem/1', quantity: 1 },
    ])
    expect(r.skipped.map((s) => s.why)).toEqual(['no_sku', 'several_variants', 'not_at_location', 'duplicate_sku', 'duplicate_sku'])
  })
})

describe('the nightly comparison', () => {
  const L: ListingForCheck = { listingId: 'l1', sku: 'A-1', variantId: 'v1', pushedQuantity: 1, wantQuantity: 1, price: '450.00' }
  const node = (over: Record<string, unknown> = {}): CheckNode =>
    ({
      id: 'v1',
      sku: 'A-1',
      price: '450.00',
      product: { id: 'p1', status: 'ACTIVE', publishedOnPublication: true },
      inventoryItem: { id: 'i1', inventoryLevel: { quantities: [{ name: 'available', quantity: 1 }] } },
      ...over,
    }) as CheckNode

  it('no drift when Shopify matches Sol', () => {
    expect(compareListings([L], new Map([['v1', node()]]), true)).toEqual([])
  })
  it('reports every kind of drift', () => {
    const d = compareListings(
      [L, { ...L, listingId: 'l2', variantId: 'v2' }],
      new Map([['v1', node({ sku: 'X', price: '400.00', product: { id: 'p1', status: 'DRAFT', publishedOnPublication: false }, inventoryItem: { id: 'i', inventoryLevel: { quantities: [{ name: 'available', quantity: 3 }] } } })]]),
      true,
    )
    expect(d.map((x) => x.kind)).toEqual(['not_active', 'not_published', 'sku', 'price', 'quantity', 'missing'])
  })
  it('sends again what Sol owns; a count BELOW Sol’s is only reported (an order may be coming)', () => {
    const fixes = fixesFor([
      { listingId: 'a', sku: 'A', kind: 'quantity', shopify: 2, sol: 1 },
      { listingId: 'b', sku: 'B', kind: 'quantity', shopify: 0, sol: 1 },
      { listingId: 'c', sku: 'C', kind: 'price', shopify: '1.00' },
      { listingId: 'd', sku: 'D', kind: 'missing' },
    ])
    expect(fixes).toEqual({ setQuantity: ['a'], upsert: ['c'] })
  })
  it('a piece Sol no longer sells: only the count matters, not its price', () => {
    expect(compareListings([{ ...L, wantQuantity: 0 }], new Map([['v1', node({ price: '1.00', inventoryItem: { id: 'i', inventoryLevel: { quantities: [{ name: 'available', quantity: 0 }] } } })]]), true)).toEqual([])
  })
})

describe('zeroQuantities (disconnect)', () => {
  it('sets everything to 0, 50 a call, with no compare', async () => {
    const { gql, calls } = fakeGql(() => ({ inventorySetQuantities: { userErrors: [] } }))
    const ids = Array.from({ length: 120 }, (_, i) => `gid://shopify/InventoryItem/${i}`)
    expect(await zeroQuantities(gql, 'gid://shopify/Location/7', ids, (i) => `k${i}`)).toBe(120)
    expect(calls).toHaveLength(3)
    const q = (calls[0].vars.input as { quantities: Array<Record<string, unknown>> }).quantities[0]
    expect(q).toEqual({ inventoryItemId: 'gid://shopify/InventoryItem/0', locationId: 'gid://shopify/Location/7', quantity: 0, changeFromQuantity: null })
  })
})
