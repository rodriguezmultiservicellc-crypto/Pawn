/**
 * updateSubscriptionPrice touches ONLY the plan item. Stripe is faked — no
 * request leaves the test.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const stripeFetch = vi.fn()
vi.mock('./http', () => ({ stripeFetch }))

const { updateSubscriptionPrice } = await import('./saas')
const { PlanItemError } = await import('@/lib/saas/plan-item')

const subscription = {
  id: 'sub_1',
  status: 'active',
  customer: 'cus_1',
  items: {
    data: [
      { id: 'si_web', price: { id: 'price_web', product: 'prod_website', metadata: { sol_kind: 'addon' } } },
      { id: 'si_style', price: { id: 'price_luxe', product: 'prod_luxe', metadata: { sol_kind: 'addon' } } },
      { id: 'si_plan', price: { id: 'price_basic', product: 'prod_basic', metadata: { plan_code: 'basic' } } },
    ],
  },
}

beforeEach(() => {
  stripeFetch.mockReset()
})

describe('updateSubscriptionPrice', () => {
  it('swaps the plan item only, whatever its position', async () => {
    stripeFetch.mockImplementation(async (path: string, init: { method: string }) =>
      init.method === 'GET' ? subscription : { ...subscription, id: 'sub_1' },
    )
    await updateSubscriptionPrice({
      subscriptionId: 'sub_1',
      newPriceId: 'price_pro',
      planProductIds: ['prod_basic', 'prod_pro'],
      metadata: { tenant_id: 't1', plan_code: 'pro', cycle: 'monthly' },
      idempotencyKey: 'k1',
    })
    expect(stripeFetch).toHaveBeenCalledTimes(2)
    const [path, init] = stripeFetch.mock.calls[1]
    expect(path).toBe('/subscriptions/sub_1')
    expect(init.body).toMatchObject({ 'items[0][id]': 'si_plan', 'items[0][price]': 'price_pro' })
    const itemKeys = Object.keys(init.body).filter((k) => k.startsWith('items['))
    expect(itemKeys.sort()).toEqual(['items[0][id]', 'items[0][price]'])
    expect(JSON.stringify(init.body)).not.toContain('si_web')
    expect(JSON.stringify(init.body)).not.toContain('si_style')
  })

  it('writes nothing to Stripe when no plan item is found', async () => {
    stripeFetch.mockImplementation(async () => subscription)
    await expect(
      updateSubscriptionPrice({
        subscriptionId: 'sub_1',
        newPriceId: 'price_pro',
        planProductIds: ['prod_unknown'],
        metadata: {},
      }),
    ).rejects.toBeInstanceOf(PlanItemError)
    expect(stripeFetch).toHaveBeenCalledTimes(1)
    expect(stripeFetch.mock.calls[0][1].method).toBe('GET')
  })
})

describe('Idempotency-Keys name every parameter', () => {
  it('a second Price for the same plan and interval at another amount gets another key', async () => {
    const { createRecurringPrice } = await import('./saas')
    stripeFetch.mockResolvedValue({ id: 'price_x' })
    const base = { productId: 'prod_basic', interval: 'month' as const, metadata: { plan_code: 'basic', cycle: 'monthly', sol_kind: 'plan' } }
    await createRecurringPrice({ ...base, unitAmountCents: 4900 })
    await createRecurringPrice({ ...base, unitAmountCents: 5900 })
    await createRecurringPrice({ ...base, unitAmountCents: 4900 })
    await createRecurringPrice({ ...base, unitAmountCents: 4900, replacesPriceId: 'price_59' })
    const keys = stripeFetch.mock.calls.map((c) => c[1].idempotencyKey as string)
    expect(keys[0]).not.toBe(keys[1])
    // The same request retried = the same key.
    expect(keys[2]).toBe(keys[0])
    // Back to an earlier amount, replacing a newer Price = a new key (no replay of the old Price).
    expect(keys[3]).not.toBe(keys[0])
    expect(keys.every((k) => k.startsWith('pawn_price_'))).toBe(true)
  })

  it('products: the key follows the name and metadata', async () => {
    const { createProduct } = await import('./saas')
    stripeFetch.mockResolvedValue({ id: 'prod_x' })
    await createProduct({ name: 'Sol website', metadata: { sol_kind: 'addon', sol_addon_code: 'website' } })
    await createProduct({ name: 'Sol website style: Vitrina', metadata: { sol_kind: 'addon', sol_addon_code: 'style:vitrina' } })
    const keys = stripeFetch.mock.calls.map((c) => c[1].idempotencyKey as string)
    expect(keys[0]).not.toBe(keys[1])
  })
})
