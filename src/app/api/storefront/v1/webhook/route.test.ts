import { beforeEach, describe, expect, it, vi } from 'vitest'

/** PUT / DELETE /api/storefront/v1/webhook wiring (patches/0260). The token check is storefrontRoute's own test. */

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

const scheduled: Array<() => Promise<void>> = []
vi.mock('next/server', () => ({ after: (fn: () => Promise<void>) => scheduled.push(fn) }))

const registerSiteWebhook = vi.fn()
const removeSiteWebhookFromSite = vi.fn()
const sendTestPing = vi.fn()
vi.mock('@/lib/storefront/webhook-server', () => ({ registerSiteWebhook, removeSiteWebhookFromSite, sendTestPing }))

const { PUT, DELETE } = await import('./route')
const call = PUT as unknown as (req: Request) => Promise<Response>
const del = DELETE as unknown as (req: Request) => Promise<Response>

const put = (body: string) =>
  new Request('https://app.example/api/storefront/v1/webhook', { method: 'PUT', headers: { 'content-type': 'application/json' }, body })

beforeEach(() => {
  scheduled.length = 0
  registerSiteWebhook.mockReset()
  removeSiteWebhookFromSite.mockReset()
  sendTestPing.mockReset()
})

describe('PUT /webhook', () => {
  it('a body that is not { url: string } is 422 invalid, nothing saved', async () => {
    for (const b of ['', 'nope', '{}', '{"url":5}']) {
      const r = await call(put(b))
      expect(r.status).toBe(422)
    }
    expect(registerSiteWebhook).not.toHaveBeenCalled()
  })

  it('answers what the register gave, on the token site; the test ping runs AFTER the answer', async () => {
    registerSiteWebhook.mockResolvedValue({ status: 200, body: { url: 'https://h.example.com/x', secret: 'whsec_1', created: true } })
    sendTestPing.mockRejectedValue(new Error('site down'))
    const r = await call(put('{"url":"https://h.example.com/x"}'))
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ url: 'https://h.example.com/x', secret: 'whsec_1', created: true })
    expect(registerSiteWebhook).toHaveBeenCalledWith(ctx, 'https://h.example.com/x')
    expect(sendTestPing).not.toHaveBeenCalled()
    expect(scheduled).toHaveLength(1)
    // A failed ping never throws out of the after() job.
    await expect(scheduled[0]()).resolves.toBeUndefined()
    expect(sendTestPing).toHaveBeenCalledWith('site-1', 'ping.test')
  })

  it('a refused address passes its 400 through and schedules no ping', async () => {
    registerSiteWebhook.mockResolvedValue({ status: 400, body: { error: 'bad_webhook_url' } })
    const r = await call(put('{"url":"http://x"}'))
    expect(r.status).toBe(400)
    expect(scheduled).toHaveLength(0)
  })
})

describe('DELETE /webhook', () => {
  it('clears on the token site', async () => {
    removeSiteWebhookFromSite.mockResolvedValue({ status: 200, body: { url: null } })
    const r = await del(new Request('https://app.example/api/storefront/v1/webhook', { method: 'DELETE' }))
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ url: null })
    expect(removeSiteWebhookFromSite).toHaveBeenCalledWith(ctx)
  })
})
