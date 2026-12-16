/**
 * Shopify tokens live ONLY in the Vault; the table keeps their clocks. The
 * Vault, the database, Stripe billing and fetch are all FAKED here.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const vault = new Map<string, string>()
const tableWrites: Array<{ table: string; values: Record<string, unknown> }> = []
const audits: Array<Record<string, unknown>> = []
const billing: Array<Record<string, unknown>> = []
let channelRow: Record<string, unknown> = {}
let leaseFree = true

vi.mock('@/lib/secrets/vault', () => ({
  setTenantSecret: vi.fn(async (_t: string, kind: string, value: string | null) => {
    if (value) vault.set(kind, value)
    else vault.delete(kind)
    return { ok: true, vaultId: value ? 'v' : null }
  }),
  readTenantSecret: vi.fn(async (_t: string, kind: string) => ({ ok: true, value: vault.get(kind) ?? null })),
}))

vi.mock('@/lib/audit', () => ({
  logAudit: vi.fn(async (a: Record<string, unknown>) => {
    audits.push(a)
  }),
}))

vi.mock('@/lib/saas/addons-server', () => ({
  changeSitesWithBilling: vi.fn(async (args: { write: () => Promise<{ ok: boolean }>; nextChannels?: (c: number) => number; onlyRemoves?: boolean; actorId: string | null }) => {
    billing.push({ next: args.nextChannels?.(1), onlyRemoves: args.onlyRemoves, actorId: args.actorId })
    return args.write()
  }),
}))

function chain(table: string) {
  const q: Record<string, unknown> = {}
  let pendingUpdate: Record<string, unknown> | null = null
  const self = new Proxy(q, {
    get(_t, prop: string) {
      if (prop === 'then') {
        // awaited directly (an update without .select)
        return (resolve: (v: unknown) => void) => {
          if (pendingUpdate) {
            tableWrites.push({ table, values: pendingUpdate })
            if (table === 'sales_channels') Object.assign(channelRow, pendingUpdate)
          }
          resolve({ data: null, error: null, count: table === 'tenant_secrets' ? (vault.has('shopify_refresh_token') ? 1 : 0) : 0 })
        }
      }
      if (prop === 'update') return (v: Record<string, unknown>) => ((pendingUpdate = v), self)
      if (prop === 'maybeSingle') return async () => ({ data: table === 'sales_channels' ? { ...channelRow } : null, error: null })
      if (prop === 'select')
        return () => {
          if (pendingUpdate && table === 'sales_channels' && 'token_refresh_lease_until' in pendingUpdate) {
            const won = leaseFree
            if (won) {
              tableWrites.push({ table, values: pendingUpdate })
              Object.assign(channelRow, pendingUpdate)
              leaseFree = false
            }
            pendingUpdate = null
            return Promise.resolve({ data: won ? [{ id: 'ch1' }] : [], error: null })
          }
          return self
        }
      return () => self
    },
  })
  return self
}

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({ from: (t: string) => chain(t) }),
}))

const CONN = { id: 'ch1', tenantId: 't1', kind: 'shopify' as const, shopDomain: 'x71js0-1x.myshopify.com', locationRef: 'gid://shopify/Location/7' }

beforeEach(() => {
  vault.clear()
  tableWrites.length = 0
  audits.length = 0
  billing.length = 0
  leaseFree = true
  channelRow = { id: 'ch1', tenant_id: 't1', status: 'connected', shop_domain: CONN.shopDomain, location_ref: CONN.locationRef }
  process.env.SHOPIFY_CLIENT_ID = 'cid_test'
  process.env.SHOPIFY_CLIENT_SECRET = 'shh_test_secret'
  process.env.NEXT_PUBLIC_APP_URL = 'https://app.example.com'
})

const TOKEN_VALUES = ['shpat_FAKE_1', 'shprt_FAKE_1', 'shpat_FAKE_2', 'shprt_FAKE_2']
function noTokenInTables() {
  const all = JSON.stringify(tableWrites) + JSON.stringify(audits)
  for (const v of TOKEN_VALUES) expect(all).not.toContain(v)
}

describe('storeTokens', () => {
  it('puts both tokens in the Vault and only their clocks in the table', async () => {
    const { storeTokens } = await import('./tokens-server')
    await storeTokens('t1', 'ch1', { accessToken: 'shpat_FAKE_1', refreshToken: 'shprt_FAKE_1', scope: 's', expiresAtMs: 3_600_000, refreshExpiresAtMs: 7_776_000_000 })
    expect(vault.get('shopify_access_token')).toBe('shpat_FAKE_1')
    expect(vault.get('shopify_refresh_token')).toBe('shprt_FAKE_1')
    expect(tableWrites[0].values).toEqual({
      token_expires_at: new Date(3_600_000).toISOString(),
      refresh_expires_at: new Date(7_776_000_000).toISOString(),
      token_refresh_lease_until: null,
    })
    noTokenInTables()
  })
})

describe('shopifyAccessToken', () => {
  it('uses the stored token while it has more than 5 minutes left', async () => {
    const { shopifyAccessToken } = await import('./tokens-server')
    vault.set('shopify_access_token', 'shpat_FAKE_1')
    channelRow.token_expires_at = new Date(Date.now() + 30 * 60_000).toISOString()
    const fetchFn = vi.fn()
    expect(await shopifyAccessToken(CONN, fetchFn)).toBe('shpat_FAKE_1')
    expect(fetchFn).not.toHaveBeenCalled()
  })
  it('refreshes under the lease and stores the ROTATED pair', async () => {
    const { shopifyAccessToken } = await import('./tokens-server')
    vault.set('shopify_access_token', 'shpat_FAKE_1')
    vault.set('shopify_refresh_token', 'shprt_FAKE_1')
    channelRow.token_expires_at = new Date(Date.now() + 60_000).toISOString()
    const fetchFn = vi.fn(async () => ({
      status: 200,
      text: async () =>
        JSON.stringify({ access_token: 'shpat_FAKE_2', refresh_token: 'shprt_FAKE_2', scope: 's', expires_in: 3600, refresh_token_expires_in: 7776000 }),
    }))
    expect(await shopifyAccessToken(CONN, fetchFn)).toBe('shpat_FAKE_2')
    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(vault.get('shopify_refresh_token')).toBe('shprt_FAKE_2')
    noTokenInTables()
  })
  it('a dead refresh token (401) → tokens cleared, channel to "connect again", audited without the token', async () => {
    const { shopifyAccessToken } = await import('./tokens-server')
    vault.set('shopify_access_token', 'shpat_FAKE_1')
    vault.set('shopify_refresh_token', 'shprt_FAKE_1')
    channelRow.token_expires_at = null
    const fetchFn = vi.fn(async () => ({ status: 401, text: async () => '{"error":"invalid_request"}' }))
    expect(await shopifyAccessToken(CONN, fetchFn)).toBeNull()
    expect(vault.size).toBe(0)
    expect(channelRow.status).toBe('error')
    expect(channelRow.last_error).toBe('reconnect_needed')
    expect(audits[0]).toMatchObject({ action: 'channel_token_refused' })
    noTokenInTables()
  })
})

describe('the app uninstalled in Shopify', () => {
  it('disconnects without calling Shopify: tokens cleared, billing one channel less (a removal), audited', async () => {
    const { disconnectShopify } = await import('./connect-server')
    vault.set('shopify_access_token', 'shpat_FAKE_1')
    vault.set('shopify_refresh_token', 'shprt_FAKE_1')
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const r = await disconnectShopify({ tenantId: 't1', userId: null, reason: 'app/uninstalled', uninstalled: true })
    expect(r).toEqual({ ok: true, zeroed: 0, webhooksRemoved: 0 })
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(vault.size).toBe(0)
    expect(billing).toEqual([{ next: 0, onlyRemoves: true, actorId: null }])
    expect(channelRow.status).toBe('disconnected')
    expect(audits.at(-1)).toMatchObject({ action: 'channel_disconnect', userId: null, changes: expect.objectContaining({ uninstalled: true }) })
    noTokenInTables()
    fetchSpy.mockRestore()
  })
})
