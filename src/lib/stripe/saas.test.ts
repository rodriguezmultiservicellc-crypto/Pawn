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
