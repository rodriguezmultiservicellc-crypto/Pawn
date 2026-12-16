/**
 * The customer portal on the shop's own address (phase P2 of
 * docs/superpowers/plans/2026-12-16-portal-on-website.md). Pure — tested.
 *
 * The owner types account.<their domain>; Sol adds it to Sol's own Vercel
 * project (rule 17), the shop adds ONE CNAME, and the address is live once
 * Vercel says the domain is verified for the project AND not misconfigured
 * ("configured AND we can automatically generate a TLS certificate" —
 * GET /v6/domains/{domain}/config). That host then serves ONLY that shop's
 * portal (portalHostDecision, used by src/proxy.ts).
 */

import { cleanDomainInput, isAppHost, rootDomainOf, VERCEL_CNAME_TARGET } from '@/lib/store/custom-domain'

export type PortalHostRefusal = 'invalid' | 'root_domain' | 'sol_host'

/**
 * A host the owner typed → the lowercase host, or why not. It must be a
 * SUBDOMAIN (a root cannot carry a CNAME) and never one of Sol's own hosts.
 * patches/0273's CHECK on portal_domains.host is the same shape — change both.
 */
export function cleanPortalHost(
  raw: string,
  env: { appUrl?: string; baseDomain?: string },
): { ok: true; host: string } | { ok: false; reason: PortalHostRefusal } {
  const host = cleanDomainInput(raw.trim())
  if (!host || host.length > 253) return { ok: false, reason: 'invalid' }
  if (isAppHost(host, env)) return { ok: false, reason: 'sol_host' }
  if (host === rootDomainOf(host)) return { ok: false, reason: 'root_domain' }
  return { ok: true, host }
}

export type VercelChallenge = { type: string; domain: string; value: string; reason?: string }

export type PortalDnsRecord = {
  type: 'CNAME' | 'TXT'
  /** Full name, e.g. account.example.com */
  name: string
  /** What most DNS panels want in "Name / Host": relative to the root domain. */
  host: string
  value: string
}

/** Vercel's preferred CNAME (rank 1) when it gave one, else the general one. */
export function cnameTarget(recommended: ReadonlyArray<{ rank: number; value: string }> | null | undefined): string {
  const best = [...(recommended ?? [])].filter((r) => typeof r.value === 'string' && r.value).sort((a, b) => a.rank - b.rank)[0]
  return (best?.value ?? VERCEL_CNAME_TARGET).replace(/\.$/, '')
}

/**
 * The records the shop adds: the CNAME, plus any TXT Vercel asks for to
 * prove the domain (only when it is in use on another Vercel account).
 */
export function portalDnsRecords(host: string, target: string, challenges: ReadonlyArray<VercelChallenge>): PortalDnsRecord[] {
  const root = rootDomainOf(host)
  const rel = (full: string) => (full === root ? '@' : full.endsWith(`.${root}`) ? full.slice(0, -(root.length + 1)) : full)
  const out: PortalDnsRecord[] = [{ type: 'CNAME', name: host, host: rel(host), value: target }]
  for (const c of challenges) {
    if (c.type?.toUpperCase() !== 'TXT' || !c.domain || !c.value) continue
    const name = c.domain.toLowerCase().replace(/\.$/, '')
    out.push({ type: 'TXT', name, host: rel(name), value: c.value })
  }
  return out
}

/** Live = verified for Sol's project AND DNS right with HTTPS issuable. */
export function portalDomainLive(input: { verified: boolean; misconfigured: boolean | null }): boolean {
  return input.verified && input.misconfigured === false
}

/**
 * What a request on a shop's own portal host may open (src/proxy.ts):
 *   - the portal itself (/portal, /portal/…: sign-in, claim, pages),
 *   - /auth/confirm (the email sign-in link lands there, then the bridge),
 *   - /no-tenant (where the portal sends a signed-in person with no portal);
 * '/' goes to the portal; EVERYTHING else (staff, admin, /s/, /developers…)
 * is not found on that host. /api is outside the proxy: each API route keeps
 * its own check, and that host's cookies can only be a portal customer's.
 */
export function portalHostDecision(pathname: string): 'allow' | 'home' | 'not_found' {
  if (pathname === '/' || pathname === '') return 'home'
  if (pathname === '/portal' || pathname.startsWith('/portal/')) return 'allow'
  if (pathname === '/auth/confirm' || pathname === '/no-tenant') return 'allow'
  return 'not_found'
}

/** A short, safe line of what went wrong with Vercel (never a token). */
export function vercelErrorLine(status: number, body: unknown): string {
  const err = (body as { error?: { code?: unknown; message?: unknown } } | null)?.error
  const code = typeof err?.code === 'string' ? err.code : null
  const msg = typeof err?.message === 'string' ? err.message : null
  return `${status}${code ? ` ${code}` : ''}${msg ? `: ${msg}` : ''}`.slice(0, 300)
}
