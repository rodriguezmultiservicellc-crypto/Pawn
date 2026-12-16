import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The website registers its own webhook (patches/0260): the same save /
 * clear code as Settings, a NEW secret every call, never the secret in the
 * audit. Database, Vault, delivery and audit faked.
 */

vi.mock('server-only', () => ({}))

let siteRow: { id: string; webhook_url: string | null; webhook_secret_set_at: string | null } | null
const updates: Array<Record<string, unknown>> = []
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => {
      let updating = false
      const q = {
        select: () => q,
        eq: () => q,
        is: () => q,
        update: (v: Record<string, unknown>) => {
          updating = true
          updates.push(v)
          return q
        },
        maybeSingle: async () => (updating ? { data: siteRow ? { id: siteRow.id } : null, error: null } : { data: siteRow, error: null }),
        then: (res: (v: { error: null }) => unknown) => res({ error: null }),
      }
      return q
    },
  }),
}))

const setTenantSecret = vi.fn(async (..._a: unknown[]) => ({ ok: true }))
vi.mock('@/lib/secrets/vault', () => ({ setTenantSecret: (...a: unknown[]) => setTenantSecret(...a) }))

const postSigned = vi.fn(async (..._a: unknown[]) => ({ status: 200 }))
const webhookTarget = vi.fn(async (..._a: unknown[]) => ({ kind: 'ok', url: 'https://hooks.example.com/sol', secret: 'whsec_s' }))
vi.mock('./deliver-server', () => ({
  postSigned: (...a: unknown[]) => postSigned(...a),
  webhookTarget: (...a: unknown[]) => webhookTarget(...a),
}))

const logAudit = vi.fn(async (..._a: unknown[]) => {})
vi.mock('@/lib/audit', () => ({ logAudit: (...a: unknown[]) => logAudit(...a) }))

const { registerSiteWebhook, removeSiteWebhookFromSite, sendTestPing } = await import('./webhook-server')
const { storefrontSecretKind } = await import('./signing')

const caller = { tenantId: 'shop-1', siteId: '8aea0374-1049-46c0-83d6-a038c631dd1f', tokenId: 'tok-1' }
const URL_OK = 'https://hooks.example.com/sol?key=abc'

beforeEach(() => {
  siteRow = { id: caller.siteId, webhook_url: null, webhook_secret_set_at: null }
  updates.length = 0
  setTenantSecret.mockClear()
  logAudit.mockClear()
  postSigned.mockClear()
})

describe('registerSiteWebhook (PUT /webhook)', () => {
  it.each(['http://hooks.example.com/x', 'https://10.0.0.1/x', 'https://localhost/x', 'https://hooks.example.com:8443/x', 42, null])(
    'refuses %s with 400 bad_webhook_url and writes nothing',
    async (url) => {
      const r = await registerSiteWebhook(caller, url)
      expect(r.status).toBe(400)
      expect(r.body).toMatchObject({ error: 'bad_webhook_url', field: 'url' })
      expect(setTenantSecret).not.toHaveBeenCalled()
      expect(updates).toEqual([])
    },
  )

  it('saves the address on the token site as set by the site, with a new secret in Vault, and answers it once', async () => {
    const r = await registerSiteWebhook(caller, URL_OK)
    expect(r.status).toBe(200)
    const body = r.body as { url: string; secret: string; created: boolean }
    expect(body.url).toBe(URL_OK)
    expect(body.created).toBe(true)
    expect(body.secret).toMatch(/^whsec_/)
    expect(setTenantSecret).toHaveBeenCalledWith('shop-1', storefrontSecretKind(caller.siteId), body.secret)
    expect(updates[0]).toMatchObject({ webhook_url: URL_OK, webhook_set_by: 'site' })
    // The audit names the site and the token, the url without its query — never the secret.
    const audit = logAudit.mock.calls[0][0] as { action: string; userId: null; changes: Record<string, unknown> }
    expect(audit.action).toBe('storefront_webhook_registered')
    expect(audit.userId).toBeNull()
    expect(audit.changes).toMatchObject({ by: 'site', token_id: 'tok-1', webhook_url: 'https://hooks.example.com/sol' })
    expect(JSON.stringify(audit)).not.toContain(body.secret)
    expect(JSON.stringify(audit)).not.toContain('key=abc')
  })

  it('a repeat call rotates the secret; created is false for the same address', async () => {
    siteRow = { id: caller.siteId, webhook_url: URL_OK, webhook_secret_set_at: '2026-12-16T00:00:00Z' }
    const r = await registerSiteWebhook(caller, URL_OK)
    const body = r.body as { secret: string; created: boolean }
    expect(body.created).toBe(false)
    expect(body.secret).toMatch(/^whsec_/)
    expect(setTenantSecret).toHaveBeenCalledTimes(1)
  })

  it('a site gone since the token check = 401', async () => {
    siteRow = null
    expect((await registerSiteWebhook(caller, URL_OK)).status).toBe(401)
    expect(setTenantSecret).not.toHaveBeenCalled()
  })
})

describe('removeSiteWebhookFromSite (DELETE /webhook)', () => {
  it('clears the address, who set it and the secret; answers url null', async () => {
    siteRow = { id: caller.siteId, webhook_url: URL_OK, webhook_secret_set_at: '2026-12-16T00:00:00Z' }
    const r = await removeSiteWebhookFromSite(caller)
    expect(r).toEqual({ status: 200, body: { url: null } })
    expect(updates[0]).toEqual({ webhook_url: null, webhook_secret_set_at: null, webhook_set_by: null })
    expect(setTenantSecret).toHaveBeenCalledWith('shop-1', storefrontSecretKind(caller.siteId), null)
    expect(logAudit).toHaveBeenCalledTimes(1)
  })

  it('safe to call twice: nothing on file = 200, no audit row', async () => {
    const r = await removeSiteWebhookFromSite(caller)
    expect(r.status).toBe(200)
    expect(logAudit).not.toHaveBeenCalled()
  })
})

describe('sendTestPing', () => {
  it('posts a signed envelope of the asked type', async () => {
    const r = await sendTestPing(caller.siteId, 'ping.test')
    expect(r).toEqual({ ok: true, status: 200, refused: false })
    const body = JSON.parse(postSigned.mock.calls[0][2] as string)
    expect(body).toMatchObject({ type: 'ping.test', data: {} })
  })

  it('a suspended site is never posted to', async () => {
    webhookTarget.mockResolvedValueOnce({ kind: 'suspended' } as never)
    expect(await sendTestPing(caller.siteId, 'ping.test')).toEqual({ ok: false, error: 'site_suspended' })
    expect(postSigned).not.toHaveBeenCalled()
  })
})
