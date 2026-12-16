import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The own portal address (patches/0273): Vercel first, then the row; live
 * only when Vercel says verified AND not misconfigured; removing takes it
 * off Vercel first. Database faked in memory, Vercel faked (never called),
 * the plan faked.
 */

vi.mock('server-only', () => ({}))

type Row = Record<string, unknown>
let db: Record<string, Row[]> = {}

function from(table: string) {
  const rows = () => (db[table] ??= [])
  const filters: Array<(r: Row) => boolean> = []
  let op: 'select' | 'update' | 'delete' | 'insert' = 'select'
  let patch: Row | null = null
  const hits = () => rows().filter((r) => filters.every((f) => f(r)))
  const run = () => {
    if (op === 'update') for (const r of hits()) Object.assign(r, patch)
    if (op === 'delete') db[table] = rows().filter((r) => !filters.every((f) => f(r)))
    return { data: hits().map((r) => ({ ...r })), error: null }
  }
  const q = {
    select: () => q,
    eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), q),
    is: (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), q),
    contains: (c: string, v: unknown[]) => (filters.push((r) => v.every((x) => ((r[c] as unknown[]) ?? []).includes(x))), q),
    limit: () => q,
    update: (v: Row) => ((op = 'update'), (patch = v), q),
    delete: () => ((op = 'delete'), q),
    insert: async (v: Row) => {
      if (rows().some((r) => r.host === v.host)) return { error: { code: '23505', message: 'dup' } }
      rows().push({ ...v })
      return { error: null }
    },
    maybeSingle: async () => ({ data: hits()[0] ? { ...hits()[0] } : null, error: null }),
    then: (res: (v: unknown) => unknown) => Promise.resolve(run()).then(res),
  }
  return q
}
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ from }) }))

const logAudit = vi.fn(async (..._a: unknown[]) => {})
vi.mock('@/lib/audit', () => ({ logAudit: (...a: unknown[]) => logAudit(...a) }))

let access = { link: true, ownDomain: true }
vi.mock('./access-server', () => ({ loadPortalAccess: async () => access }))

const { saveOwnAddress, checkOwnAddress, removeOwnAddress, loadOwnAddress } = await import('./own-domain-server')
type Api = NonNullable<Parameters<typeof saveOwnAddress>[1]>['api']

const T = 't1'
const U = 'u1'

function fakeApi(over: Partial<Record<'add' | 'get' | 'verify' | 'remove' | 'config', { ok: boolean; status: number; data?: unknown; body?: unknown }>> = {}) {
  const calls: string[] = []
  const ans = (k: string, d: { ok: boolean; status: number; data?: unknown; body?: unknown }) => async () => {
    calls.push(k)
    return d
  }
  const api = {
    addDomain: ans('add', over.add ?? { ok: true, status: 200, data: { name: 'account.x.com', verified: true, verification: [] } }),
    getDomain: ans('get', over.get ?? { ok: true, status: 200, data: { name: 'account.x.com', verified: true, verification: [] } }),
    verifyDomain: ans('verify', over.verify ?? { ok: true, status: 200, data: { verified: true } }),
    removeDomain: ans('remove', over.remove ?? { ok: true, status: 200, data: {} }),
    domainConfig: ans('config', over.config ?? { ok: true, status: 200, data: { misconfigured: false, recommendedCNAME: [{ rank: 1, value: 'a.vercel-dns-017.com.' }] } }),
  }
  return { api: api as unknown as Api, calls }
}

beforeEach(() => {
  db = { portal_domains: [], tenants: [{ id: T, custom_domain: null }, { id: 't2', custom_domain: 'shop.other.com' }], storefront_sites: [] }
  access = { link: true, ownDomain: true }
  logAudit.mockClear()
  process.env.NEXT_PUBLIC_APP_URL = 'https://app.soljewelrysuite.com'
  process.env.NEXT_PUBLIC_BASE_DOMAIN = 'soljewelrysuite.com'
})

describe('saveOwnAddress', () => {
  it('Vercel first, then the row, then the check: live when verified and DNS right', async () => {
    const { api, calls } = fakeApi()
    const r = await saveOwnAddress({ tenantId: T, userId: U, raw: 'Account.X.com' }, { api })
    expect(r).toEqual({ ok: true, status: 'live' })
    expect(calls).toEqual(['add', 'get', 'config'])
    expect(db.portal_domains[0]).toMatchObject({ host: 'account.x.com', status: 'live', dns_target: 'a.vercel-dns-017.com', last_error: null })
    expect(db.portal_domains[0].live_at).toBeTruthy()
    expect(logAudit.mock.calls.map((c) => (c[0] as { action: string }).action)).toEqual(['portal_domain_add', 'portal_domain_state'])
  })

  it('pending while the DNS is not there (misconfigured), with the reason kept', async () => {
    const { api } = fakeApi({ config: { ok: true, status: 200, data: { misconfigured: true, recommendedCNAME: [] } } })
    expect(await saveOwnAddress({ tenantId: T, userId: U, raw: 'account.x.com' }, { api })).toEqual({ ok: true, status: 'pending' })
    expect(db.portal_domains[0]).toMatchObject({ status: 'pending', live_at: null, last_error: 'dns_not_ready', dns_target: 'cname.vercel-dns.com' })
  })

  it('not verified: asks Vercel to verify; a refusal stays pending with its line', async () => {
    const { api, calls } = fakeApi({
      get: { ok: true, status: 200, data: { verified: false, verification: [{ type: 'TXT', domain: '_vercel.x.com', value: 'vc-domain-verify=1' }] } },
      verify: { ok: false, status: 400, body: { error: { code: 'missing_txt_record' } } },
    })
    expect(await saveOwnAddress({ tenantId: T, userId: U, raw: 'account.x.com' }, { api })).toEqual({ ok: true, status: 'pending' })
    expect(calls).toContain('verify')
    expect(db.portal_domains[0]).toMatchObject({ status: 'pending', last_error: '400 missing_txt_record' })
    expect((await loadOwnAddress(T)).domain?.records.map((r) => r.type)).toEqual(['CNAME', 'TXT'])
  })

  it('refused before anything is called: plan, set-up, shape, in use', async () => {
    const { api, calls } = fakeApi()
    access = { link: true, ownDomain: false }
    expect(await saveOwnAddress({ tenantId: T, userId: U, raw: 'account.x.com' }, { api })).toEqual({ ok: false, error: 'not_in_plan' })
    access = { link: true, ownDomain: true }
    expect(await saveOwnAddress({ tenantId: T, userId: U, raw: 'x.com' }, { api })).toEqual({ ok: false, error: 'root_domain' })
    expect(await saveOwnAddress({ tenantId: T, userId: U, raw: 'acme.soljewelrysuite.com' }, { api })).toEqual({ ok: false, error: 'sol_host' })
    expect(await saveOwnAddress({ tenantId: T, userId: U, raw: 'shop.other.com' }, { api })).toEqual({ ok: false, error: 'store_domain' })
    db.storefront_sites.push({ id: 's', hosts: ['www.x.com'], deleted_at: null })
    expect(await saveOwnAddress({ tenantId: T, userId: U, raw: 'www.x.com' }, { api })).toEqual({ ok: false, error: 'website_address' })
    db.portal_domains.push({ tenant_id: 't2', host: 'account.y.com', status: 'pending' })
    expect(await saveOwnAddress({ tenantId: T, userId: U, raw: 'account.y.com' }, { api })).toEqual({ ok: false, error: 'taken' })
    expect(calls).toEqual([])
  })

  it('without the Vercel token: not set up, nothing called', async () => {
    delete process.env.VERCEL_DOMAINS_TOKEN
    expect(await saveOwnAddress({ tenantId: T, userId: U, raw: 'account.x.com' })).toEqual({ ok: false, error: 'not_set_up' })
    expect(db.portal_domains).toEqual([])
  })

  it('Vercel refuses: no row', async () => {
    const { api } = fakeApi({ add: { ok: false, status: 400, body: { error: { code: 'invalid_domain' } } } })
    expect(await saveOwnAddress({ tenantId: T, userId: U, raw: 'account.x.com' }, { api })).toMatchObject({ ok: false, error: 'vercel_failed' })
    expect(db.portal_domains).toEqual([])
  })

  it('409 on another project: taken; on OURS (a retry): carries on', async () => {
    const other = fakeApi({ add: { ok: false, status: 409, body: {} }, get: { ok: false, status: 404, body: {} } })
    expect(await saveOwnAddress({ tenantId: T, userId: U, raw: 'account.x.com' }, { api: other.api })).toMatchObject({ ok: false, error: 'taken' })
    const ours = fakeApi({ add: { ok: false, status: 409, body: {} } })
    expect(await saveOwnAddress({ tenantId: T, userId: U, raw: 'account.x.com' }, { api: ours.api })).toEqual({ ok: true, status: 'live' })
  })

  it('one address per shop', async () => {
    db.portal_domains.push({ tenant_id: T, host: 'account.x.com', status: 'pending', verification: [] })
    const { api } = fakeApi()
    expect(await saveOwnAddress({ tenantId: T, userId: U, raw: 'portal.x.com' }, { api })).toEqual({ ok: false, error: 'has_one' })
  })
})

describe('checkOwnAddress', () => {
  it('a live address whose DNS broke goes back to pending', async () => {
    db.portal_domains.push({ tenant_id: T, host: 'account.x.com', status: 'live', live_at: '2026-12-16T00:00:00Z', verification: [] })
    const { api } = fakeApi({ config: { ok: true, status: 200, data: { misconfigured: true } } })
    expect(await checkOwnAddress({ tenantId: T, userId: U }, { api })).toEqual({ ok: true, status: 'pending' })
    expect(db.portal_domains[0]).toMatchObject({ status: 'pending', live_at: null })
  })
  it('Vercel not answering the config: never live on a guess', async () => {
    db.portal_domains.push({ tenant_id: T, host: 'account.x.com', status: 'pending', verification: [] })
    const { api } = fakeApi({ config: { ok: false, status: 500, body: null } })
    expect(await checkOwnAddress({ tenantId: T, userId: U }, { api })).toEqual({ ok: true, status: 'pending' })
    expect(db.portal_domains[0].last_error).toBe('500')
  })
})

describe('removeOwnAddress', () => {
  it('off Vercel first, then forgotten (404 = already off)', async () => {
    db.portal_domains.push({ tenant_id: T, host: 'account.x.com', status: 'live', live_at: 'x', verification: [] })
    const { api, calls } = fakeApi({ remove: { ok: false, status: 404, body: {} } })
    expect(await removeOwnAddress({ tenantId: T, userId: U }, { api })).toEqual({ ok: true })
    expect(calls).toEqual(['remove'])
    expect(db.portal_domains).toEqual([])
    expect(logAudit.mock.calls.at(-1)?.[0]).toMatchObject({ action: 'portal_domain_remove', changes: { host: 'account.x.com', was: 'live' } })
  })
  it('Vercel refuses: the row stays (the host is never forgotten while still on Sol)', async () => {
    db.portal_domains.push({ tenant_id: T, host: 'account.x.com', status: 'live', live_at: 'x', verification: [] })
    const { api } = fakeApi({ remove: { ok: false, status: 500, body: null } })
    expect(await removeOwnAddress({ tenantId: T, userId: U }, { api })).toMatchObject({ ok: false, error: 'vercel_failed' })
    expect(db.portal_domains).toHaveLength(1)
  })
  it('removing is never refused for the plan', async () => {
    access = { link: false, ownDomain: false }
    db.portal_domains.push({ tenant_id: T, host: 'account.x.com', status: 'pending', verification: [] })
    const { api } = fakeApi()
    expect(await removeOwnAddress({ tenantId: T, userId: U }, { api })).toEqual({ ok: true })
  })
})

