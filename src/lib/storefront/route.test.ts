import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const rpc = vi.fn()
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ rpc }) }))

const { storefrontRoute, readJson } = await import('./route')
const { hashStorefrontToken } = await import('./tokens')

const TOKEN = 'sf_live_' + 'A'.repeat(43)
const params = { params: Promise.resolve({ sku: 'R-1' }) }

function req(headers: Record<string, string> = {}, body?: string) {
  return new Request('https://app.example/api/storefront/v1/items/R-1', {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    body,
  })
}

const ok = storefrontRoute<{ sku: string }>('read', async (_req, ctx, p) =>
  Response.json({ tenant: ctx.tenantId, site: ctx.siteId, sku: p.sku }),
)

beforeEach(() => rpc.mockReset())

describe('storefrontRoute', () => {
  it('401 without a well-formed bearer token, and never asks the database', async () => {
    const headers: Array<Record<string, string>> = [{}, { authorization: 'Bearer nope' }, { authorization: TOKEN }]
    for (const h of headers) {
      const r = await ok(req(h), params)
      expect(r.status).toBe(401)
      expect((await r.json()).error).toBe('unauthorized')
    }
    expect(rpc).not.toHaveBeenCalled()
  })

  it('sends only the hash and the bucket limit; 401 when no row comes back', async () => {
    rpc.mockResolvedValue({ data: [], error: null })
    const r = await ok(req({ authorization: `Bearer ${TOKEN}` }), params)
    expect(r.status).toBe(401)
    expect(rpc).toHaveBeenCalledWith('storefront_authenticate', {
      p_token_hash: hashStorefrontToken(TOKEN),
      p_bucket: 'read',
      p_limit: 600,
    })
  })

  it('429 with Retry-After when over the limit', async () => {
    rpc.mockResolvedValue({
      data: [{ o_token_id: 't', o_site_id: 's', o_tenant_id: 'x', o_allowed: false, o_retry_after: 17 }],
      error: null,
    })
    const r = await ok(req({ authorization: `Bearer ${TOKEN}` }), params)
    expect(r.status).toBe(429)
    expect(r.headers.get('Retry-After')).toBe('17')
  })

  it('runs the handler with the shop and site of the token, its params, no CORS header', async () => {
    rpc.mockResolvedValue({
      data: [{ o_token_id: 't', o_site_id: 's', o_tenant_id: 'x', o_allowed: true, o_retry_after: 0 }],
      error: null,
    })
    const r = await ok(req({ authorization: `Bearer ${TOKEN}` }), params)
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ tenant: 'x', site: 's', sku: 'R-1' })
    expect([...r.headers.keys()].some((k) => k.startsWith('access-control-'))).toBe(false)
  })

  it('a failed check or a throw is 500 generic, with the request id and no inner message', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    rpc.mockResolvedValue({ data: null, error: { message: 'relation secret_table does not exist' } })
    const r = await ok(req({ authorization: `Bearer ${TOKEN}` }), params)
    expect(r.status).toBe(500)
    const text = await r.text()
    expect(text).toContain('"generic"')
    expect(text).not.toContain('secret_table')
    expect(r.headers.get('X-Request-Id')).toMatch(/^[0-9a-f-]{36}$/)
    // The token never reaches the log.
    expect(JSON.stringify(log.mock.calls)).not.toContain(TOKEN)
    log.mockRestore()
  })
})

describe('readJson', () => {
  it('parses JSON, refuses empty, broken or oversized bodies', async () => {
    expect(await readJson(req({}, '{"a":1}'))).toEqual({ a: 1 })
    expect(await readJson(req({}, ''))).toBeUndefined()
    expect(await readJson(req({}, '{nope'))).toBeUndefined()
    expect(await readJson(req({}, JSON.stringify({ x: 'y'.repeat(20_001) })))).toBeUndefined()
  })
})
