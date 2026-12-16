import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * refreshStyleCatalog's branches with the database and the network mocked:
 * a failure of any kind writes ONLY last_error, never the catalog.
 */

vi.mock('server-only', () => ({}))

const updates: Array<Record<string, unknown>> = []
const rpc = vi.fn()
let catalogRow: { data: unknown; error: unknown } = { data: null, error: null }
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc,
    from: (table: string) => {
      const q = {
        select: () => q,
        eq: () => q,
        maybeSingle: async () => catalogRow,
        update: (v: Record<string, unknown>) => {
          updates.push(v)
          return { eq: async () => ({ error: null }) }
        },
        then: (ok: (v: unknown) => unknown) =>
          Promise.resolve(
            table === 'storefront_styles'
              ? { data: [{ slug: 'luxe', removed_at: null }], error: null }
              : { data: [{ style_slug: 'luxe', slug: 'noir', removed_at: null }], error: null },
          ).then(ok),
      }
      return q
    },
  }),
}))

const { refreshStyleCatalog } = await import('./style-catalog-server')

const URL_ = 'https://soljewelrysuite.com/storefronts/catalog.json'
const fixture = readFileSync(resolve(__dirname, 'style-catalog.fixture.json'), 'utf8')

beforeEach(() => {
  updates.length = 0
  rpc.mockReset().mockResolvedValue({ data: {}, error: null })
  catalogRow = { data: { version: 'seed-0257', etag: '"abc"', source_url: URL_ }, error: null }
  vi.stubEnv('TOCOLORO_STYLE_CATALOG_URL', URL_)
})
afterEach(() => {
  vi.unstubAllEnvs()
})

const respond = (status: number, body = '', headers: Record<string, string> = {}) =>
  vi.fn(async () => new Response(status === 304 ? null : body, { status, headers }))

describe('refreshStyleCatalog', () => {
  it('no address = a no-op: no fetch, no write', async () => {
    vi.stubEnv('TOCOLORO_STYLE_CATALOG_URL', '  ')
    const f = respond(200, fixture)
    expect(await refreshStyleCatalog(f)).toEqual({ status: 'not_configured' })
    expect(f).not.toHaveBeenCalled()
    expect(updates).toEqual([])
    expect(rpc).not.toHaveBeenCalled()
  })

  it('applies a good file through storefront_style_catalog_apply, with the ETag', async () => {
    const f = respond(200, fixture, { etag: '"v2"', 'content-type': 'application/json' })
    const r = await refreshStyleCatalog(f)
    expect(r).toMatchObject({ status: 'applied', version: 'b64a21e1fdff' })
    expect(r.status === 'applied' && r.diff.addedStyles).toEqual(['modern', 'deals'])
    const init = (f.mock.calls[0] as unknown as [string, RequestInit])[1]
    expect((init.headers as Record<string, string>)['If-None-Match']).toBe('"abc"')
    expect(init.redirect).toBe('error')
    expect(rpc).toHaveBeenCalledWith('storefront_style_catalog_apply', expect.objectContaining({
      p_version: 'b64a21e1fdff',
      p_source_url: URL_,
      p_etag: '"v2"',
    }))
    expect(updates).toEqual([])
  })

  it('sends no ETag when the address changed', async () => {
    catalogRow = { data: { version: 'v', etag: '"abc"', source_url: 'https://old.example/c.json' }, error: null }
    const f = respond(200, fixture)
    await refreshStyleCatalog(f)
    const init = (f.mock.calls[0] as unknown as [string, RequestInit])[1]
    expect((init.headers as Record<string, string>)['If-None-Match']).toBeUndefined()
  })

  it('304 = only checked_at moves (and an old error clears)', async () => {
    const r = await refreshStyleCatalog(respond(304))
    expect(r).toEqual({ status: 'not_modified', version: 'seed-0257' })
    expect(rpc).not.toHaveBeenCalled()
    expect(updates).toHaveLength(1)
    expect(Object.keys(updates[0]).sort()).toEqual(['checked_at', 'last_error', 'last_error_at'])
  })

  const failures: Array<[string, () => typeof fetch, string]> = [
    ['an HTTP error', () => respond(500, 'oops') as unknown as typeof fetch, 'HTTP 500'],
    ['broken JSON', () => respond(200, '{"schema":1,') as unknown as typeof fetch, 'not_json'],
    ['a bad shape', () => respond(200, JSON.stringify({ schema: 1, version: 'v', styles: [{ slug: 'BAD' }] })) as unknown as typeof fetch, 'bad_slug at styles[0].slug'],
    ['an unknown schema', () => respond(200, JSON.stringify({ schema: 2, version: 'v', styles: [] })) as unknown as typeof fetch, 'unknown_schema at schema'],
    ['a file over 256 KB', () => respond(200, 'x'.repeat(256 * 1024 + 1)) as unknown as typeof fetch, 'too_large'],
    ['a declared size over 256 KB', () => respond(200, '{}', { 'content-length': String(300 * 1024) }) as unknown as typeof fetch, 'too_large'],
    ['a timeout', () => vi.fn(async () => { throw new DOMException('t', 'TimeoutError') }) as unknown as typeof fetch, 'timeout'],
  ]
  for (const [what, f, error] of failures) {
    it(`${what}: records last_error, applies nothing`, async () => {
      expect(await refreshStyleCatalog(f())).toEqual({ status: 'failed', error })
      expect(rpc).not.toHaveBeenCalled()
      expect(updates).toHaveLength(1)
      expect(updates[0]).toMatchObject({ last_error: error })
      expect(Object.keys(updates[0]).sort()).toEqual(['last_error', 'last_error_at'])
    })
  }

  it('a refusal of the database records it, nothing else', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'style_catalog_empty' } })
    expect(await refreshStyleCatalog(respond(200, fixture))).toEqual({ status: 'failed', error: 'apply: style_catalog_empty' })
    expect(updates).toHaveLength(1)
  })

  it('an http:// address is refused without a request', async () => {
    vi.stubEnv('TOCOLORO_STYLE_CATALOG_URL', 'http://soljewelrysuite.com/c.json')
    const f = respond(200, fixture)
    expect(await refreshStyleCatalog(f)).toEqual({ status: 'failed', error: 'bad_source_url' })
    expect(f).not.toHaveBeenCalled()
  })

  it('a failed read of the catalog row is a failure, never "nothing cached"', async () => {
    catalogRow = { data: null, error: { message: 'down' } }
    const f = respond(200, fixture)
    expect(await refreshStyleCatalog(f)).toEqual({ status: 'failed', error: 'catalog_row_unreadable: down' })
    expect(f).not.toHaveBeenCalled()
  })
})
