import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  cleanPortalHost,
  cnameTarget,
  portalDnsRecords,
  portalDomainLive,
  portalHostDecision,
  vercelErrorLine,
} from './own-domain'

const env = { appUrl: 'https://app.soljewelrysuite.com', baseDomain: 'soljewelrysuite.com' }

describe('cleanPortalHost', () => {
  it('keeps a subdomain of the shop\'s domain, lowercase', () => {
    expect(cleanPortalHost(' https://Account.EddysJewelers.com/ ', env)).toEqual({ ok: true, host: 'account.eddysjewelers.com' })
    expect(cleanPortalHost('mi.cuenta.tienda.com.mx', env)).toEqual({ ok: true, host: 'mi.cuenta.tienda.com.mx' })
  })
  it('refuses a root domain (a root cannot carry a CNAME)', () => {
    expect(cleanPortalHost('eddysjewelers.com', env)).toEqual({ ok: false, reason: 'root_domain' })
    expect(cleanPortalHost('tienda.com.mx', env)).toEqual({ ok: false, reason: 'root_domain' })
  })
  it("refuses Sol's own hosts", () => {
    for (const h of ['app.soljewelrysuite.com', 'acme.soljewelrysuite.com', 'pawn-three.vercel.app', 'localhost', '10.0.0.1']) {
      expect(cleanPortalHost(h, env).ok, h).toBe(false)
    }
    expect(cleanPortalHost('acme.soljewelrysuite.com', env)).toEqual({ ok: false, reason: 'sol_host' })
  })
  it('refuses what is not a host', () => {
    for (const h of ['', 'account', 'a b.com', 'acc ount.x.com', '-a.x.com', 'a.x.c']) {
      expect(cleanPortalHost(h, env), h).toEqual({ ok: false, reason: 'invalid' })
    }
  })
  it("matches the database CHECK of patches/0273 (a subdomain, 2+ dots' worth of labels)", () => {
    const sql = readFileSync(resolve(__dirname, '../../../patches/0273-portal-own-address.sql'), 'utf8')
    const m = /CHECK \(host ~ '([^']+)'/.exec(sql)
    expect(m).not.toBeNull()
    const re = new RegExp(m![1])
    for (const h of ['account.eddysjewelers.com', 'mi.cuenta.tienda.com.mx']) expect(re.test(h), h).toBe(true)
    expect(re.test('eddysjewelers.com')).toBe(false)
    expect(re.test('Account.x.com')).toBe(false)
  })
})

describe('DNS records', () => {
  it("uses Vercel's rank-1 CNAME, else cname.vercel-dns.com", () => {
    expect(cnameTarget([{ rank: 2, value: 'b.vercel-dns-017.com.' }, { rank: 1, value: 'a.vercel-dns-017.com.' }])).toBe('a.vercel-dns-017.com')
    expect(cnameTarget([])).toBe('cname.vercel-dns.com')
    expect(cnameTarget(null)).toBe('cname.vercel-dns.com')
  })
  it('one CNAME, relative host for the DNS panel, plus any TXT Vercel asks for', () => {
    expect(
      portalDnsRecords('account.eddysjewelers.com', 'cname.vercel-dns.com', [
        { type: 'TXT', domain: '_vercel.eddysjewelers.com', value: 'vc-domain-verify=account.eddysjewelers.com,abc', reason: 'pending_domain_verification' },
        { type: 'CNAME', domain: 'x', value: 'y' },
      ]),
    ).toEqual([
      { type: 'CNAME', name: 'account.eddysjewelers.com', host: 'account', value: 'cname.vercel-dns.com' },
      { type: 'TXT', name: '_vercel.eddysjewelers.com', host: '_vercel', value: 'vc-domain-verify=account.eddysjewelers.com,abc' },
    ])
  })
})

describe('portalDomainLive', () => {
  it('needs BOTH verified and DNS right (HTTPS can be issued)', () => {
    expect(portalDomainLive({ verified: true, misconfigured: false })).toBe(true)
    expect(portalDomainLive({ verified: true, misconfigured: true })).toBe(false)
    expect(portalDomainLive({ verified: false, misconfigured: false })).toBe(false)
    // Config not read: never live on a guess.
    expect(portalDomainLive({ verified: true, misconfigured: null })).toBe(false)
  })
})

describe('portalHostDecision (what a shop\'s own portal host serves)', () => {
  it('the portal, the email link landing and no-tenant only', () => {
    for (const p of ['/portal', '/portal/login', '/portal/loans/1', '/portal/claim/abc', '/auth/confirm', '/no-tenant']) {
      expect(portalHostDecision(p), p).toBe('allow')
    }
  })
  it("'/' goes to the portal", () => {
    expect(portalHostDecision('/')).toBe('home')
  })
  it('never a staff, admin, public-store or other page', () => {
    for (const p of ['/dashboard', '/admin', '/admin/tenants', '/settings', '/pawn', '/login', '/s/eddys', '/developers', '/portals', '/portalx/a', '/auth/callback', '/magic-link', '/p/tok', '/repair/quick']) {
      expect(portalHostDecision(p), p).toBe('not_found')
    }
  })
})

describe('vercelErrorLine', () => {
  it('status + code + message, short', () => {
    expect(vercelErrorLine(409, { error: { code: 'domain_already_in_use', message: 'In use' } })).toBe('409 domain_already_in_use: In use')
    expect(vercelErrorLine(500, null)).toBe('500')
    expect(vercelErrorLine(400, { error: { message: 'x'.repeat(400) } }).length).toBe(300)
  })
})
