import { describe, expect, it } from 'vitest'
import { FakeChannelAdapter } from './fake-adapter'
import { outboxRetrySeconds, planStep, runOutbox, type ClaimedWork, type OutboxDeps, type OutboxDone } from './outbox'
import type { ChannelConnection, ChannelProduct } from './types'

const CONN: ChannelConnection = { id: 'ch1', tenantId: 't1', kind: 'shopify', shopDomain: 'x.myshopify.com', locationRef: null }
const PRODUCT: ChannelProduct = {
  sku: 'RNG-AU-000001',
  title: '14K ring',
  description: '14K ring.',
  price: '450.00',
  productType: 'ring',
  tags: ['gold', '14K'],
  condition: 'used',
  imageUrls: ['https://app.example/s/eddys/img/p1'],
}

function work(over: Partial<ClaimedWork> = {}): ClaimedWork {
  return {
    id: 'o1',
    tenantId: 't1',
    channelId: 'ch1',
    channelKind: 'shopify',
    channelStatus: 'connected',
    listingId: 'l1',
    kind: 'set_quantity',
    attempts: 0,
    itemId: 'i1',
    enabled: true,
    listingStatus: 'live',
    remote: { productId: 'fp_1', variantId: 'fp_1_v', inventoryItemId: 'fp_1_i' },
    pushedHash: null,
    quantity: 1,
    pushedQuantity: 1,
    ...over,
  }
}

function deps(adapter: FakeChannelAdapter | null, done: OutboxDone[], product: ChannelProduct | null = PRODUCT): OutboxDeps {
  return {
    adapterFor: () => adapter,
    connection: async () => CONN,
    product: async () => product,
    hash: (p, q) => `${p.sku}:${p.price}:${q}`,
    done: async (a) => {
      done.push(a)
    },
    nowMs: () => 0,
  }
}

const OPTS = { concurrency: 2, deadlineMs: 1_000 }

describe('planStep', () => {
  it('waits (not a try) when no adapter exists for the channel yet', () => {
    expect(planStep(work(), false)).toEqual({ do: 'wait', seconds: 900, reason: 'no_adapter' })
  })
  it('skips everything of a disconnected channel', () => {
    expect(planStep(work({ channelStatus: 'disconnected' }), true)).toEqual({ do: 'skip' })
  })
  it('never creates a product for a piece that is already gone', () => {
    expect(planStep(work({ kind: 'upsert_product', quantity: 0, remote: { productId: null, variantId: null, inventoryItemId: null } }), true)).toEqual({
      do: 'ended',
    })
  })
  it('a quantity for a product not created yet waits for the upsert', () => {
    const w = work({ listingStatus: 'pending', remote: { productId: null, variantId: null, inventoryItemId: null } })
    expect(planStep(w, true)).toMatchObject({ do: 'wait', reason: 'not_created_yet' })
  })
  it('end_listing of a piece published again is skipped', () => {
    expect(planStep(work({ kind: 'end_listing', enabled: true }), true)).toEqual({ do: 'skip' })
    expect(planStep(work({ kind: 'end_listing', enabled: false }), true)).toEqual({ do: 'end' })
  })
})

describe('runOutbox with the fake channel', () => {
  it('a counter sale: the queued set_quantity sends 0 and the channel shows it sold out', async () => {
    const fake = new FakeChannelAdapter()
    const up = await fake.upsertProduct(CONN, { productId: null, variantId: null, inventoryItemId: null }, PRODUCT, 1)
    expect(up.ok).toBe(true)
    const id = up.ok ? up.value.productId : null
    const done: OutboxDone[] = []
    // What channel_outbox_claim answers after the sale: quantity worked out now = 0.
    const sum = await runOutbox(
      [work({ remote: { productId: id, variantId: null, inventoryItemId: null }, quantity: 0 })],
      deps(fake, done),
      OPTS,
    )
    expect(fake.products.get(id!)?.quantity).toBe(0)
    expect(done).toEqual([expect.objectContaining({ id: 'o1', result: 'sent', pushedQuantity: 0 })])
    expect(sum).toMatchObject({ claimed: 1, sent: 1 })
  })

  it('publish: creates the product and answers the channel ids and the hash', async () => {
    const fake = new FakeChannelAdapter()
    const done: OutboxDone[] = []
    await runOutbox(
      [work({ kind: 'upsert_product', listingStatus: 'pending', remote: { productId: null, variantId: null, inventoryItemId: null } })],
      deps(fake, done),
      OPTS,
    )
    expect(done[0]).toMatchObject({
      result: 'sent',
      remote: { productId: 'fp_1', variantId: 'fp_1_v', inventoryItemId: 'fp_1_i' },
      pushedHash: 'RNG-AU-000001:450.00:1',
      pushedQuantity: 1,
    })
    expect(fake.products.get('fp_1')).toMatchObject({ quantity: 1, active: true })
  })

  it('an unchanged piece is not pushed again', async () => {
    const fake = new FakeChannelAdapter()
    const done: OutboxDone[] = []
    await runOutbox([work({ kind: 'upsert_product', pushedHash: 'RNG-AU-000001:450.00:1' })], deps(fake, done), OPTS)
    expect(fake.calls).toEqual([])
    expect(done[0].result).toBe('skipped')
  })

  it('a piece no longer shown publicly: quantity 0 instead of an update', async () => {
    const fake = new FakeChannelAdapter()
    await fake.upsertProduct(CONN, { productId: null, variantId: null, inventoryItemId: null }, PRODUCT, 1)
    const done: OutboxDone[] = []
    await runOutbox([work({ kind: 'upsert_product', quantity: 0 })], deps(fake, done, null), OPTS)
    expect(fake.products.get('fp_1')?.quantity).toBe(0)
    expect(done[0]).toMatchObject({ result: 'sent', pushedQuantity: 0 })
  })

  it('remove: the listing is ended on the channel', async () => {
    const fake = new FakeChannelAdapter()
    await fake.upsertProduct(CONN, { productId: null, variantId: null, inventoryItemId: null }, PRODUCT, 1)
    const done: OutboxDone[] = []
    await runOutbox([work({ kind: 'end_listing', enabled: false })], deps(fake, done), OPTS)
    expect(fake.products.get('fp_1')).toMatchObject({ active: false, quantity: 0 })
    expect(done[0]).toMatchObject({ result: 'sent', pushedQuantity: 0 })
  })

  it('no answer = a try, retried; a refusal = given up (the listing shows the error)', async () => {
    const fake = new FakeChannelAdapter()
    fake.failWith = { error: 'timeout', retryable: true }
    const done: OutboxDone[] = []
    await runOutbox([work({ attempts: 2 })], deps(fake, done), OPTS)
    expect(done[0]).toMatchObject({ result: 'failed', giveUp: false, retrySeconds: outboxRetrySeconds(3), error: 'timeout' })

    fake.failWith = { error: 'product_not_found', retryable: false }
    const done2: OutboxDone[] = []
    await runOutbox([work()], deps(fake, done2), OPTS)
    expect(done2[0]).toMatchObject({ result: 'failed', giveUp: true })
  })

  it('no adapter (C1): every row waits, nothing is sent or lost', async () => {
    const done: OutboxDone[] = []
    const sum = await runOutbox([work(), work({ id: 'o2', kind: 'upsert_product' })], deps(null, done), OPTS)
    expect(done.map((d) => d.result)).toEqual(['wait', 'wait'])
    expect(sum).toMatchObject({ waiting: 2, sent: 0 })
  })

  it('past the deadline: put back, not a try', async () => {
    const fake = new FakeChannelAdapter()
    const done: OutboxDone[] = []
    await runOutbox([work()], { ...deps(fake, done), nowMs: () => 5_000 }, OPTS)
    expect(done[0]).toMatchObject({ result: 'wait', error: 'not_sent' })
    expect(fake.calls).toEqual([])
  })

  it('every claimed row ends in exactly one done, even when the adapter throws', async () => {
    const fake = new FakeChannelAdapter()
    fake.setQuantity = async () => {
      throw new Error('boom')
    }
    const done: OutboxDone[] = []
    await runOutbox([work(), work({ id: 'o2' })], deps(fake, done), OPTS)
    expect(done.map((d) => [d.id, d.result])).toEqual([
      ['o1', 'failed'],
      ['o2', 'failed'],
    ])
  })
})
