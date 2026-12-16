import { beforeEach, describe, expect, it, vi } from 'vitest'

/** PUT /api/storefront/v1/site wiring (T-3). The token check is storefrontRoute's own test; the rule is site-addresses-server's. */

vi.mock('server-only', () => ({}))

const ctx = { tokenId: 'tok-1', siteId: 'site-1', tenantId: 'shop-1', requestId: 'req-1' }
vi.mock('@/lib/storefront/route', async () => {
  const real = await vi.importActual<typeof import('@/lib/storefront/route')>('@/lib/storefront/route')
  return {
    readJson: real.readJson,
    storefrontRoute:
      (_bucket: string, handler: (req: Request, c: typeof ctx) => Promise<Response>) =>
      (req: Request) =>
        handler(req, ctx),
  }
})

const registerSiteAddresses = vi.fn()
vi.mock('@/lib/storefront/site-addresses-server', () => ({ registerSiteAddresses }))

const { PUT } = await import('./route')
const call = PUT as unknown as (req: Request) => Promise<Response>

const put = (body: string) =>
  new Request('https://app.example/api/storefront/v1/site', { method: 'PUT', headers: { 'content-type': 'application/json' }, body })

const good = {
  hosts: ['eddysjewelers.com', 'www.eddysjewelers.com'],
  order_page: 'https://eddysjewelers.com/order/{token}',
  product_page: null,
}

beforeEach(() => {
  registerSiteAddresses.mockReset()
})

describe('PUT /site', () => {
  it.each([
    ['', 'body'],
    ['nope', 'body'],
    ['{}', 'hosts'],
    [JSON.stringify({ ...good, hosts: 'eddysjewelers.com' }), 'hosts'],
    [JSON.stringify({ ...good, hosts: [5] }), 'hosts.0'],
    [JSON.stringify({ ...good, order_page: undefined }), 'order_page'],
    [JSON.stringify({ ...good, order_page: 7 }), 'order_page'],
    [JSON.stringify({ hosts: good.hosts, order_page: good.order_page }), 'product_page'],
    [JSON.stringify({ ...good, product_page: 3 }), 'product_page'],
  ])('%s → 422 invalid (field %s), nothing saved', async (b, field) => {
    const r = await call(put(b))
    expect(r.status).toBe(422)
    expect(await r.json()).toMatchObject({ error: 'invalid', field })
    expect(registerSiteAddresses).not.toHaveBeenCalled()
  })

  it('passes the body to the shared writer on the token site and answers what it saved', async () => {
    registerSiteAddresses.mockResolvedValue({ status: 200, body: { ...good, changed: true } })
    const r = await call(put(JSON.stringify({ ...good, extra: 'ignored' })))
    expect(r.status).toBe(200)
    expect(r.headers.get('x-request-id')).toBe('req-1')
    expect(await r.json()).toEqual({ ...good, changed: true })
    expect(registerSiteAddresses).toHaveBeenCalledWith(ctx, good)
  })

  it("a refused value passes the writer's 422 bad_site + field through", async () => {
    registerSiteAddresses.mockResolvedValue({ status: 422, body: { error: 'bad_site', message: 'm', field: 'order_page' } })
    const r = await call(put(JSON.stringify(good)))
    expect(r.status).toBe(422)
    expect(await r.json()).toMatchObject({ error: 'bad_site', field: 'order_page' })
  })
})
