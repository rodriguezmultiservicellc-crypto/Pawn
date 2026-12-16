import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The branches of quote / checkout / cancel that the live shop must never be
 * used to try (a checkout reserves live pieces): Sol's functions are mocked.
 */

vi.mock('server-only', () => ({}))

const rpc = vi.fn()
const siteRow = vi.fn()
const idemRow = vi.fn()
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc,
    from: (table: string) => {
      const q = {
        select: () => q,
        eq: () => q,
        is: () => q,
        maybeSingle: table === 'storefront_idempotency' ? idemRow : siteRow,
      }
      return q
    },
  }),
}))

const startCheckout = vi.fn()
const startZelleOrder = vi.fn()
const cancelPendingByToken = vi.fn()
const loadOrderByToken = vi.fn()
const resumeSiteOrder = vi.fn()
vi.mock('@/lib/store/orders', async () => {
  const errors = await import('@/lib/store/orders-errors')
  return { startCheckout, startZelleOrder, cancelPendingByToken, loadOrderByToken, resumeSiteOrder, orderError: errors.orderError }
})

const requireCatalog = vi.fn()
const loadStoreFlags = vi.fn()
vi.mock('./reads-server', () => ({ requireCatalog, loadStoreFlags }))

const isSandboxTenant = vi.fn()
const sandboxStripeKey = vi.fn()
vi.mock('@/lib/stripe/online', () => ({ isSandboxTenant, sandboxStripeKey }))

const { cancelForStorefront, checkoutForStorefront, quoteForStorefront } = await import('./checkout-server')

const ctx = { tokenId: 't', siteId: 'site-1', tenantId: 'shop-1', requestId: 'r' }
const body = {
  skus: ['R-1', 'R-2'],
  contact: { name: 'Ana', email: 'ana@example.com', phone: null },
  language: 'en' as const,
  fulfillment: 'pickup' as const,
  address: null,
  payment: 'card' as const,
  return_url: 'https://shop.example.com/order/{token}',
}
const started = {
  ok: true,
  url: 'https://checkout.stripe.com/c/pay/x',
  order: { id: 'o1', token: 'tok', number: 'WO-1', subtotal: 100, tax: 7.5, shipping: 0, total: 107.5, expiresAt: '2026-12-15T20:00:00Z' },
}

function rpcAnswers(map: Record<string, unknown>) {
  rpc.mockImplementation(async (fn: string) => map[fn] ?? { data: null, error: null })
}

beforeEach(() => {
  vi.clearAllMocks()
  requireCatalog.mockResolvedValue({ slug: 'eddys' })
  loadStoreFlags.mockResolvedValue({ checkout: true, pickup: true, ship: false })
  siteRow.mockResolvedValue({ data: { hosts: ['shop.example.com'] }, error: null })
  idemRow.mockResolvedValue({ data: null, error: null })
  loadOrderByToken.mockResolvedValue({ siteId: 'site-1', paymentChoice: null })
  isSandboxTenant.mockResolvedValue(false)
  sandboxStripeKey.mockReturnValue(null)
})

describe('checkoutForStorefront', () => {
  it('the sandbox without Sol\'s Stripe test key: card checkout answers 503 sandbox_card_off before claiming; Zelle still works (patches/0267)', async () => {
    isSandboxTenant.mockResolvedValue(true)
    const r = await checkoutForStorefront(ctx, body, 'key-12345')
    expect(r.status).toBe(503)
    expect((r.body as { error: string }).error).toBe('sandbox_card_off')
    expect(rpc).not.toHaveBeenCalled()
    rpcAnswers({ storefront_idem_claim: { data: [{ o_state: 'new', o_status: null, o_body: null }], error: null } })
    startZelleOrder.mockResolvedValue({ ...started, url: 'https://shop.example.com/order/x' })
    expect((await checkoutForStorefront(ctx, { ...body, payment: 'zelle' }, 'key-12346')).status).toBe(201)
  })

  it('a live shop never asks for the test key path', async () => {
    rpcAnswers({ storefront_idem_claim: { data: [{ o_state: 'new', o_status: null, o_body: null }], error: null } })
    startCheckout.mockResolvedValue(started)
    expect((await checkoutForStorefront(ctx, body, 'key-12345')).status).toBe(201)
  })

  it('refuses a return URL off the site before claiming the key', async () => {
    const r = await checkoutForStorefront(ctx, { ...body, return_url: 'https://evil.example/order/{token}' }, 'key-12345')
    expect(r.status).toBe(422)
    expect((r.body as { error: string }).error).toBe('bad_return_url')
    expect(rpc).not.toHaveBeenCalled()
  })

  it('a website with no hosts yet (added with its name only, patches/0270) refuses every return_url: bad_return_url', async () => {
    siteRow.mockResolvedValue({ data: { hosts: [] }, error: null })
    const r = await checkoutForStorefront(ctx, body, 'key-12345')
    expect(r.status).toBe(422)
    expect((r.body as { error: string }).error).toBe('bad_return_url')
    expect(rpc).not.toHaveBeenCalled()
    expect(startCheckout).not.toHaveBeenCalled()
  })

  it('reserves through Sol with the site, keeps the answer, money as 4-decimal strings', async () => {
    rpcAnswers({ storefront_idem_claim: { data: [{ o_state: 'new', o_status: null, o_body: null }], error: null } })
    startCheckout.mockResolvedValue(started)
    const r = await checkoutForStorefront(ctx, body, 'key-12345')
    expect(r.status).toBe(201)
    expect(r.body).toMatchObject({ order_number: 'WO-1', subtotal: '100.0000', tax: '7.5000', total: '107.5000', payment: 'card', checkout_url: started.url })
    const input = startCheckout.mock.calls[0][0]
    expect(input.site.id).toBe('site-1')
    expect(input.site.skus).toEqual(['R-1', 'R-2'])
    // The token the claim holds is the order's token, filled into the return URL.
    const claimToken = rpc.mock.calls.find((c) => c[0] === 'storefront_idem_claim')![1].p_order_token
    expect(input.token).toBe(claimToken)
    expect(input.site.returnUrl).toBe(`https://shop.example.com/order/${claimToken}`)
    expect(rpc).toHaveBeenCalledWith('storefront_idem_finish', expect.objectContaining({ p_status: 201, p_key: 'key-12345' }))
  })

  it('replays a kept answer without reserving again', async () => {
    rpcAnswers({ storefront_idem_claim: { data: [{ o_state: 'replay', o_status: 201, o_body: { order_number: 'WO-1' } }], error: null } })
    const r = await checkoutForStorefront(ctx, body, 'key-12345')
    expect(r).toEqual({ status: 201, body: { order_number: 'WO-1' } })
    expect(startCheckout).not.toHaveBeenCalled()
  })

  it('409 on a different body, 409 + Retry-After while the first try runs', async () => {
    rpcAnswers({ storefront_idem_claim: { data: [{ o_state: 'conflict', o_status: null, o_body: null }], error: null } })
    expect((await checkoutForStorefront(ctx, body, 'key-12345')).status).toBe(409)
    rpcAnswers({ storefront_idem_claim: { data: [{ o_state: 'in_progress', o_status: null, o_body: null }], error: null } })
    const r = await checkoutForStorefront(ctx, body, 'key-12345')
    expect(r.status).toBe(409)
    expect(r.headers).toEqual({ 'Retry-After': '5' })
    expect(startCheckout).not.toHaveBeenCalled()
  })

  it('a 5xx releases the key instead of keeping it', async () => {
    rpcAnswers({ storefront_idem_claim: { data: [{ o_state: 'new', o_status: null, o_body: null }], error: null } })
    startCheckout.mockResolvedValue({ ok: false, error: 'generic' })
    const r = await checkoutForStorefront(ctx, body, 'key-12345')
    expect(r.status).toBe(500)
    expect(rpc).toHaveBeenCalledWith('storefront_idem_release', { p_site_id: 'site-1', p_key: 'key-12345' })
    expect(rpc).not.toHaveBeenCalledWith('storefront_idem_finish', expect.anything())
  })

  it('item_unavailable names the skus the quote would refuse', async () => {
    rpcAnswers({
      storefront_idem_claim: { data: [{ o_state: 'new', o_status: null, o_body: null }], error: null },
      storefront_quote: { data: { lines: [], unavailable: ['R-2'], subtotal: 0, tax: 0, shipping: 0, total: 0, breakdown: null, exempt: null }, error: null },
    })
    startCheckout.mockResolvedValue({ ok: false, error: 'item_unavailable' })
    const r = await checkoutForStorefront(ctx, body, 'key-12345')
    expect(r.status).toBe(409)
    expect(r.body).toMatchObject({ error: 'item_unavailable', skus: ['R-2'] })
  })

  it('the site deleted between the token check and the reserve = 401 unauthorized, kept (not a 5xx)', async () => {
    rpcAnswers({ storefront_idem_claim: { data: [{ o_state: 'new', o_status: null, o_body: null }], error: null } })
    startCheckout.mockResolvedValue({ ok: false, error: 'site_gone' })
    const r = await checkoutForStorefront(ctx, body, 'key-12345')
    expect(r.status).toBe(401)
    expect((r.body as { error: string }).error).toBe('unauthorized')
    expect(rpc).not.toHaveBeenCalledWith('storefront_idem_release', expect.anything())
  })

  it('Zelle goes through startZelleOrder and has no checkout_url', async () => {
    rpcAnswers({ storefront_idem_claim: { data: [{ o_state: 'new', o_status: null, o_body: null }], error: null } })
    startZelleOrder.mockResolvedValue({ ...started, url: 'https://shop.example.com/order/tok' })
    const r = await checkoutForStorefront(ctx, { ...body, payment: 'zelle' }, 'key-12345')
    expect(r.status).toBe(201)
    expect(r.body).toMatchObject({ payment: 'zelle', checkout_url: null })
    expect(startCheckout).not.toHaveBeenCalled()
  })
})

describe('checkoutForStorefront — a key left pending', () => {
  const inProgress = () =>
    rpcAnswers({ storefront_idem_claim: { data: [{ o_state: 'in_progress', o_status: null, o_body: null }], error: null } })
  const old = new Date(Date.now() - 3 * 60 * 1000).toISOString()
  const resumed = { order: started.order, payment: 'card', checkoutUrl: 'https://checkout.stripe.com/c/pay/x' }

  it('under 2 minutes: 409 in_progress, the order is not looked at', async () => {
    inProgress()
    idemRow.mockResolvedValue({ data: { state: 'pending', order_token: 'tok', created_at: new Date().toISOString() }, error: null })
    const r = await checkoutForStorefront(ctx, body, 'key-12345')
    expect(r.status).toBe(409)
    expect(r.headers).toEqual({ 'Retry-After': '5' })
    expect(resumeSiteOrder).not.toHaveBeenCalled()
  })

  it('older, with its order: the 201 rebuilt from the order and kept, nothing reserved', async () => {
    inProgress()
    idemRow.mockResolvedValue({ data: { state: 'pending', order_token: 'tok', created_at: old }, error: null })
    resumeSiteOrder.mockResolvedValue(resumed)
    const r = await checkoutForStorefront(ctx, body, 'key-12345')
    expect(r.status).toBe(201)
    expect(r.body).toMatchObject({
      order_token: 'tok',
      order_number: 'WO-1',
      total: '107.5000',
      payment: 'card',
      checkout_url: resumed.checkoutUrl,
    })
    expect(resumeSiteOrder).toHaveBeenCalledWith('shop-1', 'site-1', 'tok')
    expect(rpc).toHaveBeenCalledWith('storefront_idem_finish', expect.objectContaining({ p_status: 201, p_key: 'key-12345' }))
    expect(startCheckout).not.toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalledWith('storefront_idem_release', expect.anything())
  })

  it('a Zelle order is rebuilt with no checkout_url', async () => {
    inProgress()
    idemRow.mockResolvedValue({ data: { state: 'pending', order_token: 'tok', created_at: old }, error: null })
    resumeSiteOrder.mockResolvedValue({ ...resumed, payment: 'zelle', checkoutUrl: null })
    const r = await checkoutForStorefront(ctx, { ...body, payment: 'zelle' }, 'key-12345')
    expect(r.status).toBe(201)
    expect(r.body).toMatchObject({ payment: 'zelle', checkout_url: null })
  })

  it.each([
    ['cannot be rebuilt (no open session)', () => resumeSiteOrder.mockResolvedValue(null)],
    ['the order read fails', () => resumeSiteOrder.mockRejectedValue(new Error('boom'))],
    ['its payment differs', () => resumeSiteOrder.mockResolvedValue({ ...resumed, payment: 'zelle', checkoutUrl: null })],
  ])('older but %s: 409 in_progress, the key never released', async (_n, setup) => {
    inProgress()
    idemRow.mockResolvedValue({ data: { state: 'pending', order_token: 'tok', created_at: old }, error: null })
    setup()
    const r = await checkoutForStorefront(ctx, body, 'key-12345')
    expect(r.status).toBe(409)
    expect(rpc).not.toHaveBeenCalledWith('storefront_idem_finish', expect.anything())
    expect(rpc).not.toHaveBeenCalledWith('storefront_idem_release', expect.anything())
  })

  it('the key cannot be read: 409 in_progress', async () => {
    inProgress()
    idemRow.mockResolvedValue({ data: null, error: { message: 'down' } })
    expect((await checkoutForStorefront(ctx, body, 'key-12345')).status).toBe(409)
    expect(resumeSiteOrder).not.toHaveBeenCalled()
  })
})

describe('quoteForStorefront', () => {
  it('refuses a delivery the shop does not offer before asking the database', async () => {
    const r = await quoteForStorefront(ctx, { skus: ['R-1'], fulfillment: 'ship', ship_to: { state: 'FL' } })
    expect(r.status).toBe(403)
    expect((r.body as { error: string }).error).toBe('fulfillment_off')
    expect(rpc).not.toHaveBeenCalled()
  })

  it('too many distinct skus is too_many_items', async () => {
    const skus = Array.from({ length: 11 }, (_, i) => `S-${i}`)
    expect((await quoteForStorefront(ctx, { skus, fulfillment: 'pickup' })).status).toBe(422)
  })

  it('a database refusal by name keeps its name; anything else throws', async () => {
    rpcAnswers({ storefront_quote: { data: null, error: { message: 'too_many_items' } } })
    expect((await quoteForStorefront(ctx, { skus: ['R-1'], fulfillment: 'pickup' })).status).toBe(422)
    rpcAnswers({ storefront_quote: { data: null, error: { message: 'connection reset' } } })
    await expect(quoteForStorefront(ctx, { skus: ['R-1'], fulfillment: 'pickup' })).rejects.toThrow()
  })

  it("asks for the CALLING site's quote (its Pieces on this website, patches/0259)", async () => {
    rpcAnswers({
      storefront_quote: { data: { lines: [], unavailable: ['R-1'], subtotal: 0, tax: 0, shipping: 0, total: 0, breakdown: null, exempt: null }, error: null },
    })
    const r = await quoteForStorefront(ctx, { skus: ['R-1'], fulfillment: 'pickup' })
    expect(r.status).toBe(200)
    expect(r.body).toMatchObject({ unavailable: ['R-1'] })
    expect(rpc).toHaveBeenCalledWith('storefront_quote', expect.objectContaining({ p_site_id: 'site-1', p_tenant_id: 'shop-1' }))
  })

  it('the site deleted since the token check = 401 unauthorized', async () => {
    rpcAnswers({ storefront_quote: { data: null, error: { message: 'storefront_site_gone' } } })
    expect((await quoteForStorefront(ctx, { skus: ['R-1'], fulfillment: 'pickup' })).status).toBe(401)
  })
})

describe('cancelForStorefront', () => {
  it.each([
    ['cancelled', 200],
    ['already_cancelled', 200],
    ['not_found', 404],
    ['not_pending', 409],
    ['paid', 409],
    ['failed', 500],
  ])('%s → %i', async (out, status) => {
    cancelPendingByToken.mockResolvedValue(out)
    expect((await cancelForStorefront(ctx, 'tok')).status).toBe(status)
  })

  it('a Zelle order of the site = 409 not_pending, nothing cancelled', async () => {
    loadOrderByToken.mockResolvedValue({ siteId: 'site-1', paymentChoice: 'zelle' })
    const r = await cancelForStorefront(ctx, 'tok')
    expect(r.status).toBe(409)
    expect((r.body as { error: string }).error).toBe('not_pending')
    expect(cancelPendingByToken).not.toHaveBeenCalled()
  })

  it.each([
    ['another site', { siteId: 'site-2', paymentChoice: null }],
    ["Sol's own store or a live sale", { siteId: null, paymentChoice: null }],
    ['no such order', null],
  ])('%s = 404 not_found, nothing cancelled', async (_n, order) => {
    loadOrderByToken.mockResolvedValue(order)
    const r = await cancelForStorefront(ctx, 'tok')
    expect(r.status).toBe(404)
    expect((r.body as { error: string }).error).toBe('not_found')
    expect(cancelPendingByToken).not.toHaveBeenCalled()
  })
})
