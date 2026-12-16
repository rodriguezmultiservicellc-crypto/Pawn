import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * "Create my website" (T-4): the website is made (builder, approved), billed
 * through changeSitesWithBilling, a token is made and sent ONLY to the
 * builder, the answer is kept, and the tokens follow what the builder holds.
 * Database faked in memory (filters applied, the one-builder index enforced),
 * billing / audit / styles faked, fetch mocked — nothing leaves the test.
 */

vi.mock('server-only', () => ({}))

type Row = Record<string, unknown>
let db: Record<string, Row[]> = {}
let seq = 0
const nextId = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`

function from(table: string) {
  const rows = () => (db[table] ??= [])
  const filters: Array<(r: Row) => boolean> = []
  let patch: Row | null = null
  let insertRow: Row | null = null
  let head = false
  const run = () => {
    if (insertRow) {
      const r = { id: nextId(), created_at: new Date(Date.now() + seq).toISOString(), revoked_at: null, ...insertRow }
      rows().push(r)
      return [r]
    }
    const hit = rows().filter((r) => filters.every((f) => f(r)))
    if (patch) {
      for (const r of hit) {
        Object.assign(r, patch)
        if (table === 'storefront_tokens' && patch.revoked_by) r.revoked_at = new Date().toISOString()
      }
    }
    return hit.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
  }
  const q = {
    select: (_c?: string, opts?: { head?: boolean }) => ((head = !!opts?.head), q),
    eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), q),
    is: (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), q),
    order: () => q,
    insert: (v: Row) => ((insertRow = v), q),
    update: (v: Row) => ((patch = v), q),
    maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
    single: async () => ({ data: run()[0] ?? null, error: null }),
    then: (res: (v: unknown) => void) => {
      const out = run()
      res(head ? { count: out.length, error: null } : { data: out, error: null })
    },
  }
  return q
}

/** A builder site another request inserted between this request's read and its insert. */
let racedIn = false
async function rpc(name: string, a: Record<string, unknown>) {
  if (name !== 'storefront_site_create_builder') throw new Error(name)
  const clash = racedIn || (db.storefront_sites ?? []).some((s) => s.tenant_id === a.p_tenant_id && s.origin === 'builder' && !s.deleted_at)
  if (clash) return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "storefront_sites_one_builder"' } }
  const id = nextId()
  ;(db.storefront_sites ??= []).push({
    id,
    tenant_id: a.p_tenant_id,
    name: a.p_name,
    hosts: a.p_hosts,
    order_page_template: String(a.p_order_template ?? '').trim() || null,
    origin: 'builder',
    approval: 'approved',
    style: a.p_style,
    style_variation: a.p_color,
    pieces: 'all',
    deleted_at: null,
    builder_result: null,
    builder_result_at: null,
    builder_url: null,
    builder_address: null,
    created_at: new Date().toISOString(),
  })
  return { data: id, error: null }
}
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ from, rpc }) }))

const logAudit = vi.fn(async (..._a: unknown[]) => {})
vi.mock('@/lib/audit', () => ({ logAudit: (...a: unknown[]) => logAudit(...a) }))

let billing: { refuse: string | null; nexts: unknown[] } = { refuse: null, nexts: [] }
vi.mock('@/lib/saas/addons-server', () => ({
  changeSitesWithBilling: async (args: { next: (s: unknown[]) => unknown[]; write: () => Promise<unknown> }) => {
    billing.nexts.push(args.next([]))
    if (billing.refuse) return { ok: false, error: billing.refuse }
    return args.write()
  },
}))

vi.mock('./styles-server', () => ({
  loadStyleOptions: async () => [
    { slug: 'luxe', offered: true, removed: false, premium: false, colors: [{ slug: 'noir', removed: false }] },
  ],
}))

const fetchMock = vi.fn()
vi.stubGlobal('fetch', fetchMock)

const { createBuilderWebsite, retryBuilderWebsite } = await import('./builder-server')
const { hashStorefrontToken } = await import('./tokens')

const T = 't-test'
const U = 'u-owner'
const answer = (status: number, body: unknown) => ({ status, text: async () => JSON.stringify(body) })
const create = () => createBuilderWebsite({ tenantId: T, userId: U, style: null, pieces: 'all', language: 'es' })
const site = () => db.storefront_sites.find((s) => s.origin === 'builder')!
const tokens = () => (db.storefront_tokens ?? []).filter((k) => k.site_id === site().id)
const live = () => tokens().filter((k) => !k.revoked_at)
const sentToken = (i: number) => String((fetchMock.mock.calls[i][1] as { headers: Record<string, string> }).headers.Authorization).replace('Bearer ', '')

beforeEach(() => {
  seq = 0
  db = {
    tenants: [{ id: T, public_slug: 'acme', public_catalog_enabled: true, has_retail: true, name: 'Acme Jewelry LLC', dba: 'Acme Jewelry' }],
    storefront_sites: [],
    storefront_tokens: [],
  }
  billing = { refuse: null, nexts: [] }
  racedIn = false
  fetchMock.mockReset()
  logAudit.mockClear()
  vi.stubEnv('TOCOLORO_API_URL', '')
})

describe('createBuilderWebsite', () => {
  it('201: makes the approved builder site, sends its new token to the builder only, keeps the url', async () => {
    fetchMock.mockResolvedValueOnce(answer(201, { tenant_id: T, url: 'https://acme.soljewelrysuite.com', created: true, address: 'pending' }))
    const r = await create()
    expect(r).toEqual({
      ok: true,
      siteId: String(site().id),
      build: { result: 'created', url: 'https://acme.soljewelrysuite.com', address: 'pending' },
    })
    expect(site()).toMatchObject({
      origin: 'builder',
      approval: 'approved',
      // The shop's own name; NO addresses — the builder registers them through PUT /site.
      name: 'Acme Jewelry',
      hosts: [],
      order_page_template: null,
      builder_result: 'created',
      builder_url: 'https://acme.soljewelrysuite.com',
      builder_address: 'pending',
    })
    // Billed as an added (approved) site.
    expect(billing.nexts).toEqual([[{ style: 'luxe' }]])
    // The call: the fixed address, the token as Bearer, the language, 60 s.
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit & { headers: Record<string, string> }]
    expect(url).toBe('https://tocoloro.com/api/sol/v1/sites')
    expect(init.method).toBe('POST')
    expect(init.redirect).toBe('manual')
    expect(JSON.parse(String(init.body))).toEqual({ language: 'es' })
    const token = sentToken(0)
    expect(token).toMatch(/^sf_live_/)
    expect(live()).toHaveLength(1)
    expect(live()[0].token_hash).toBe(hashStorefrontToken(token))
    // Never in the answer, never in the audit.
    expect(JSON.stringify(r)).not.toContain(token)
    expect(JSON.stringify(logAudit.mock.calls)).not.toContain(token)
    const built = logAudit.mock.calls.map((c) => c[0] as Row).find((a) => a.action === 'storefront_site_built')!
    expect(built.changes).toMatchObject({ site_id: site().id, result: 'created', url: 'https://acme.soljewelrysuite.com', retry: false })
  })

  it('named like the shop, " 2" when another website of the store has that name', async () => {
    db.storefront_sites.push({ id: 'o', tenant_id: T, origin: 'owner', name: 'Acme Jewelry', deleted_at: null, created_at: '2026-01-01' })
    fetchMock.mockResolvedValueOnce(answer(201, { url: 'https://acme.soljewelrysuite.com', address: 'live' }))
    await create()
    expect(site().name).toBe('Acme Jewelry 2')
  })

  it('pieces "with photos" is saved before the call', async () => {
    fetchMock.mockImplementationOnce(async () => {
      expect(site().pieces).toBe('with_photos')
      return answer(201, { url: 'https://acme.soljewelrysuite.com', address: 'live' })
    })
    await createBuilderWebsite({ tenantId: T, userId: U, style: null, pieces: 'with_photos', language: 'en' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('double click: a second create is refused, never a second site or call', async () => {
    fetchMock.mockResolvedValue(answer(201, { url: 'https://acme.soljewelrysuite.com', address: 'live' }))
    await create()
    expect(await create()).toEqual({ ok: false, error: 'builder_exists' })
    expect(db.storefront_sites).toHaveLength(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('double click racing past the read: the one-builder index refuses the second insert', async () => {
    racedIn = true
    expect(await create()).toEqual({ ok: false, error: 'builder_exists' })
    expect(db.storefront_sites).toHaveLength(0)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('billing refusal: nothing is written or sent', async () => {
    billing.refuse = 'billing_required'
    expect(await create()).toEqual({ ok: false, error: 'billing_required' })
    expect(db.storefront_sites).toHaveLength(0)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('catalog off: refused before anything', async () => {
    db.tenants[0].public_catalog_enabled = false
    expect(await create()).toEqual({ ok: false, error: 'catalog_off' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('200 on the first call: built (it already had the site)', async () => {
    fetchMock.mockResolvedValueOnce(answer(200, { url: 'https://acme.soljewelrysuite.com', created: false }))
    const r = await create()
    expect(r).toMatchObject({ ok: true, build: { result: 'exists', url: 'https://acme.soljewelrysuite.com', address: null } })
    expect(live()).toHaveLength(1)
  })

  it.each([
    [401, 'unauthorized'],
    [403, 'site_suspended'],
    [409, 'catalog_off'],
    [422, 'invalid'],
    [422, 'no_address'],
    [429, 'rate_limited'],
    [502, 'sol_unreachable'],
    [500, 'failed'],
  ])('%i %s: the site stays, the result is kept, the token sent is revoked', async (status, error) => {
    fetchMock.mockResolvedValueOnce(answer(status, { error, message: 'm' }))
    const r = await create()
    expect(r).toMatchObject({ ok: true, build: { result: error, url: null } })
    expect(site().builder_result).toBe(error)
    expect(tokens()).toHaveLength(1)
    expect(live()).toHaveLength(0)
  })

  it('no answer (timeout): unknown — the token is kept', async () => {
    fetchMock.mockRejectedValueOnce(Object.assign(new Error('aborted'), { name: 'AbortError' }))
    const r = await create()
    expect(r).toMatchObject({ ok: true, build: { result: 'no_answer' } })
    expect(live()).toHaveLength(1)
  })
})

describe('retryBuilderWebsite', () => {
  it('mints a NEW token, sends it, and after a 201 revokes the older ones', async () => {
    fetchMock.mockRejectedValueOnce(new Error('network'))
    await create()
    const first = sentToken(0)
    fetchMock.mockResolvedValueOnce(answer(201, { url: 'https://acme.soljewelrysuite.com', address: 'live' }))
    const r = await retryBuilderWebsite({ tenantId: T, userId: U, siteId: String(site().id), language: 'en' })
    expect(r).toEqual({ ok: true, build: { result: 'created', url: 'https://acme.soljewelrysuite.com', address: 'live' } })
    const second = sentToken(1)
    expect(second).not.toBe(first)
    expect(live().map((k) => k.token_hash)).toEqual([hashStorefrontToken(second)])
    const audits = logAudit.mock.calls.map((c) => c[0] as Row).filter((a) => a.action === 'storefront_site_built')
    expect(audits[1].changes).toMatchObject({ retry: true, result: 'created' })
  })

  it('after a 200 (the builder already had it from an earlier token) nothing is revoked', async () => {
    fetchMock.mockRejectedValueOnce(new Error('network'))
    await create()
    fetchMock.mockResolvedValueOnce(answer(200, { url: 'https://acme.soljewelrysuite.com', created: false }))
    await retryBuilderWebsite({ tenantId: T, userId: U, siteId: String(site().id), language: 'en' })
    expect(live()).toHaveLength(2)
  })

  it('at the 2-token limit the oldest goes first', async () => {
    fetchMock.mockRejectedValue(new Error('network'))
    await create()
    await retryBuilderWebsite({ tenantId: T, userId: U, siteId: String(site().id), language: 'en' })
    await retryBuilderWebsite({ tenantId: T, userId: U, siteId: String(site().id), language: 'en' })
    expect(live().map((k) => k.token_hash)).toEqual([hashStorefrontToken(sentToken(1)), hashStorefrontToken(sentToken(2))])
  })

  it('refused when already built, or while a call is on its way', async () => {
    fetchMock.mockResolvedValueOnce(answer(201, { url: 'https://acme.soljewelrysuite.com', address: 'live' }))
    await create()
    expect(await retryBuilderWebsite({ tenantId: T, userId: U, siteId: String(site().id), language: 'en' })).toEqual({
      ok: false,
      error: 'already_built',
    })
    site().builder_result = 'sending'
    site().builder_result_at = new Date().toISOString()
    expect(await retryBuilderWebsite({ tenantId: T, userId: U, siteId: String(site().id), language: 'en' })).toEqual({
      ok: false,
      error: 'build_in_progress',
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("another store's site or an owner site is not found", async () => {
    db.storefront_sites.push({ id: 'x', tenant_id: T, origin: 'owner', deleted_at: null })
    expect(await retryBuilderWebsite({ tenantId: T, userId: U, siteId: 'x', language: 'en' })).toEqual({ ok: false, error: 'not_found' })
    expect(await retryBuilderWebsite({ tenantId: 'other', userId: U, siteId: 'x', language: 'en' })).toEqual({
      ok: false,
      error: 'not_found',
    })
  })
})
