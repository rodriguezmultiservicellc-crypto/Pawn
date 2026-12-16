import { describe, expect, it } from 'vitest'
import { VercelDomains, vercelDomainsEnv } from './vercel-domains'

/** The Vercel calls go to the documented endpoints (never called for real). */

function recorder(status = 200, body: unknown = {}) {
  const calls: Array<{ url: string; method: string; auth: string | null; body: string | null }> = []
  const fetchImpl = async (url: string, init: RequestInit) => {
    const h = new Headers(init.headers)
    calls.push({ url, method: String(init.method), auth: h.get('Authorization'), body: (init.body as string) ?? null })
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
  }
  return { calls, fetchImpl }
}

const env = { token: 'tok_x', projectId: 'prj_1', teamId: 'team_9' }

describe('vercelDomainsEnv', () => {
  it('needs the domains token AND the project; the team is optional', () => {
    expect(vercelDomainsEnv({})).toBeNull()
    expect(vercelDomainsEnv({ VERCEL_DOMAINS_TOKEN: 't' })).toBeNull()
    // The read-only System health token is never used for this.
    expect(vercelDomainsEnv({ VERCEL_API_TOKEN: 't', VERCEL_PROJECT_ID: 'p' })).toBeNull()
    expect(vercelDomainsEnv({ VERCEL_DOMAINS_TOKEN: 't', VERCEL_PROJECT_ID: 'p' })).toEqual({ token: 't', projectId: 'p', teamId: null })
    expect(vercelDomainsEnv({ VERCEL_DOMAINS_TOKEN: 't', VERCEL_PROJECT_ID: 'p', VERCEL_TEAM_ID: 'tm' })).toEqual({ token: 't', projectId: 'p', teamId: 'tm' })
  })
})

describe('VercelDomains', () => {
  it('add: POST /v10/projects/{id}/domains { name } with the team', async () => {
    const r = recorder(200, { name: 'account.x.com', verified: false, verification: [] })
    const api = new VercelDomains(env, r.fetchImpl)
    const res = await api.addDomain('account.x.com')
    expect(res).toMatchObject({ ok: true, data: { verified: false } })
    expect(r.calls[0]).toEqual({
      url: 'https://api.vercel.com/v10/projects/prj_1/domains?teamId=team_9',
      method: 'POST',
      auth: 'Bearer tok_x',
      body: JSON.stringify({ name: 'account.x.com' }),
    })
  })
  it('get / verify / remove: the v9 project-domain endpoints', async () => {
    const r = recorder()
    const api = new VercelDomains({ ...env, teamId: null }, r.fetchImpl)
    await api.getDomain('account.x.com')
    await api.verifyDomain('account.x.com')
    await api.removeDomain('account.x.com')
    expect(r.calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'GET https://api.vercel.com/v9/projects/prj_1/domains/account.x.com',
      'POST https://api.vercel.com/v9/projects/prj_1/domains/account.x.com/verify',
      'DELETE https://api.vercel.com/v9/projects/prj_1/domains/account.x.com',
    ])
  })
  it('config: GET /v6/domains/{domain}/config for our project', async () => {
    const r = recorder(200, { misconfigured: false, recommendedCNAME: [{ rank: 1, value: 'a.vercel-dns-017.com.' }] })
    const res = await new VercelDomains(env, r.fetchImpl).domainConfig('account.x.com')
    expect(res).toMatchObject({ ok: true, data: { misconfigured: false } })
    expect(r.calls[0].url).toBe('https://api.vercel.com/v6/domains/account.x.com/config?projectIdOrName=prj_1&teamId=team_9')
  })
  it('a refusal comes back with its status and body', async () => {
    const r = recorder(409, { error: { code: 'domain_already_in_use' } })
    const res = await new VercelDomains(env, r.fetchImpl).addDomain('account.x.com')
    expect(res).toEqual({ ok: false, status: 409, body: { error: { code: 'domain_already_in_use' } } })
  })
})
