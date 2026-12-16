import 'server-only'

/**
 * The customer portal on the shop's own address (phase P2, patches/0273).
 * portal_domains has RLS on and NO policy: every function here is called
 * only after the owner check (Settings → Customer portal actions / page) or
 * reads only what is public anyway (which host belongs to which shop).
 *
 * Vercel first, then the row (a row never claims a host Sol could not add);
 * removing: Vercel first, then the row (a host still on Sol's project is
 * never forgotten). The rules are in ./own-domain.ts (pure, tested).
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import {
  cleanPortalHost,
  cnameTarget,
  portalDnsRecords,
  portalDomainLive,
  vercelErrorLine,
  type PortalDnsRecord,
  type PortalHostRefusal,
  type VercelChallenge,
} from './own-domain'
import { loadPortalAccess } from './access-server'
import { VercelDomains, vercelDomainsEnv } from './vercel-domains'

export type OwnAddressView = {
  /** The plan (or complimentary websites) gives the shop its own address. */
  allowed: boolean
  /** VERCEL_DOMAINS_TOKEN + VERCEL_PROJECT_ID are set: Sol can add domains. */
  setUp: boolean
  domain: null | {
    host: string
    status: 'pending' | 'live'
    records: PortalDnsRecord[]
    lastCheckedAt: string | null
    lastError: string | null
    liveAt: string | null
  }
}

type DomainRow = {
  tenant_id: string
  host: string
  status: string
  dns_target: string | null
  verification: unknown
  last_checked_at: string | null
  last_error: string | null
  live_at: string | null
}

const COLS = 'tenant_id, host, status, dns_target, verification, last_checked_at, last_error, live_at'

function challengesOf(v: unknown): VercelChallenge[] {
  return Array.isArray(v)
    ? v.filter((c): c is VercelChallenge => !!c && typeof c === 'object' && typeof (c as VercelChallenge).value === 'string')
    : []
}

async function readRow(tenantId: string): Promise<DomainRow | null> {
  const { data, error } = await createAdminClient().from('portal_domains').select(COLS).eq('tenant_id', tenantId).maybeSingle()
  if (error) throw new Error(`portal_domains: ${error.message}`)
  return data as DomainRow | null
}

function viewOf(row: DomainRow): NonNullable<OwnAddressView['domain']> {
  return {
    host: row.host,
    status: row.status === 'live' ? 'live' : 'pending',
    records: portalDnsRecords(row.host, cnameTarget(row.dns_target ? [{ rank: 1, value: row.dns_target }] : null), challengesOf(row.verification)),
    lastCheckedAt: row.last_checked_at,
    lastError: row.last_error,
    liveAt: row.live_at,
  }
}

export async function loadOwnAddress(tenantId: string): Promise<OwnAddressView> {
  const [access, row] = await Promise.all([loadPortalAccess(tenantId), readRow(tenantId)])
  return { allowed: access.ownDomain, setUp: vercelDomainsEnv() !== null, domain: row ? viewOf(row) : null }
}

export type OwnAddressError =
  | PortalHostRefusal
  | 'not_in_plan'
  | 'not_set_up'
  | 'has_one'
  | 'none'
  | 'taken'
  | 'store_domain'
  | 'website_address'
  | 'vercel_failed'
  | 'failed'

export type OwnAddressResult = { ok: true; status: 'pending' | 'live' } | { ok: false; error: OwnAddressError; detail?: string }

type Deps = { api?: VercelDomains }

function apiOf(deps: Deps): VercelDomains | null {
  if (deps.api) return deps.api
  const env = vercelDomainsEnv()
  return env ? new VercelDomains(env) : null
}

/** Is this host already something else's (another shop's portal, a store domain, a website)? */
async function hostInUse(tenantId: string, host: string): Promise<OwnAddressError | null> {
  const admin = createAdminClient()
  const [portal, store, sites] = await Promise.all([
    admin.from('portal_domains').select('tenant_id').eq('host', host).maybeSingle(),
    admin.from('tenants').select('id').eq('custom_domain', host).maybeSingle(),
    admin.from('storefront_sites').select('id').contains('hosts', [host]).is('deleted_at', null).limit(1),
  ])
  if (portal.error || store.error || sites.error) throw new Error('portal_domains: host check failed')
  if (portal.data && portal.data.tenant_id !== tenantId) return 'taken'
  if (store.data) return 'store_domain'
  if ((sites.data ?? []).length > 0) return 'website_address'
  return null
}

/**
 * Settings → Customer portal → Save: add the address to Sol's Vercel
 * project, keep it (pending), then check it once.
 */
export async function saveOwnAddress(
  input: { tenantId: string; userId: string; raw: string },
  deps: Deps = {},
): Promise<OwnAddressResult> {
  const access = await loadPortalAccess(input.tenantId)
  if (!access.ownDomain) return { ok: false, error: 'not_in_plan' }
  const api = apiOf(deps)
  if (!api) return { ok: false, error: 'not_set_up' }
  const cleaned = cleanPortalHost(input.raw, {
    appUrl: process.env.NEXT_PUBLIC_APP_URL,
    baseDomain: process.env.NEXT_PUBLIC_BASE_DOMAIN,
  })
  if (!cleaned.ok) return { ok: false, error: cleaned.reason }
  const host = cleaned.host

  const existing = await readRow(input.tenantId)
  if (existing && existing.host !== host) return { ok: false, error: 'has_one' }
  if (existing) return checkOwnAddress({ tenantId: input.tenantId, userId: input.userId }, deps)

  const inUse = await hostInUse(input.tenantId, host)
  if (inUse) return { ok: false, error: inUse }

  // 1. Sol's Vercel project. 409 = already on a project: fine only when it
  //    is OURS (a retry after a failed save) — GET on our project says so.
  const added = await api.addDomain(host)
  let addedNow = false
  let verification: VercelChallenge[] = []
  if (added.ok) {
    addedNow = true
    verification = challengesOf(added.data.verification)
  } else if (added.status === 409) {
    const mine = await api.getDomain(host)
    if (!mine.ok) return { ok: false, error: 'taken', detail: vercelErrorLine(added.status, added.body) }
    verification = challengesOf(mine.data.verification)
  } else {
    console.error('[portal.domain] add', vercelErrorLine(added.status, added.body))
    return { ok: false, error: 'vercel_failed', detail: vercelErrorLine(added.status, added.body) }
  }

  // 2. The row (pending). A failure here takes the host back off Vercel when
  //    this call put it there, so nothing is left half-added.
  const { error } = await createAdminClient()
    .from('portal_domains')
    .insert({ tenant_id: input.tenantId, host, status: 'pending', verification, created_by: input.userId })
  if (error) {
    if (addedNow) await api.removeDomain(host).catch(() => null)
    console.error('[portal.domain] insert', error.message)
    return { ok: false, error: error.code === '23505' ? 'taken' : 'failed' }
  }
  await logAudit({
    tenantId: input.tenantId,
    userId: input.userId,
    action: 'portal_domain_add',
    tableName: 'portal_domains',
    recordId: input.tenantId,
    changes: { host },
  })
  return checkOwnAddress({ tenantId: input.tenantId, userId: input.userId }, deps)
}

/**
 * Settings → Customer portal → Check now (and right after Save): ask Vercel
 * whether the domain is verified for Sol's project and its DNS lets HTTPS be
 * issued; keep what Vercel said.
 */
export async function checkOwnAddress(input: { tenantId: string; userId: string | null }, deps: Deps = {}): Promise<OwnAddressResult> {
  const row = await readRow(input.tenantId)
  if (!row) return { ok: false, error: 'none' }
  const api = apiOf(deps)
  if (!api) return { ok: false, error: 'not_set_up' }

  let got = await api.getDomain(row.host)
  let problem: string | null = null
  if (!got.ok) {
    problem = vercelErrorLine(got.status, got.body)
  } else if (!got.data.verified) {
    const v = await api.verifyDomain(row.host)
    if (v.ok && v.data.verified) got = { ...got, data: { ...got.data, verified: true } }
    else if (!v.ok) problem = vercelErrorLine(v.status, v.body)
  }
  const config = await api.domainConfig(row.host)
  if (!config.ok && !problem) problem = vercelErrorLine(config.status, config.body)

  const verified = got.ok && got.data.verified === true
  const misconfigured = config.ok ? config.data.misconfigured === true : null
  const live = portalDomainLive({ verified, misconfigured })
  const now = new Date().toISOString()
  const status = live ? 'live' : 'pending'
  const { error } = await createAdminClient()
    .from('portal_domains')
    .update({
      status,
      live_at: live ? (row.live_at ?? now) : null,
      dns_target: config.ok ? cnameTarget(config.data.recommendedCNAME) : row.dns_target,
      verification: got.ok ? challengesOf(got.data.verification) : challengesOf(row.verification),
      last_checked_at: now,
      last_error: live ? null : (problem ?? (misconfigured ? 'dns_not_ready' : null)),
      updated_at: now,
    })
    .eq('tenant_id', input.tenantId)
    .eq('host', row.host)
  if (error) {
    console.error('[portal.domain] update', error.message)
    return { ok: false, error: 'failed' }
  }
  if (status !== row.status) {
    await logAudit({
      tenantId: input.tenantId,
      userId: input.userId,
      action: 'portal_domain_state',
      tableName: 'portal_domains',
      recordId: input.tenantId,
      changes: { host: row.host, from: row.status, to: status },
    })
  }
  return { ok: true, status }
}

/** Settings → Customer portal → Remove: off Sol's Vercel project, then forgotten. */
export async function removeOwnAddress(input: { tenantId: string; userId: string }, deps: Deps = {}): Promise<{ ok: true } | { ok: false; error: OwnAddressError; detail?: string }> {
  const row = await readRow(input.tenantId)
  if (!row) return { ok: true }
  const api = apiOf(deps)
  if (!api) return { ok: false, error: 'not_set_up' }
  const res = await api.removeDomain(row.host)
  // 404 = not on the project any more: nothing left to take off.
  if (!res.ok && res.status !== 404) {
    console.error('[portal.domain] remove', vercelErrorLine(res.status, res.body))
    return { ok: false, error: 'vercel_failed', detail: vercelErrorLine(res.status, res.body) }
  }
  const { error } = await createAdminClient().from('portal_domains').delete().eq('tenant_id', input.tenantId).eq('host', row.host)
  if (error) {
    console.error('[portal.domain] delete', error.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({
    tenantId: input.tenantId,
    userId: input.userId,
    action: 'portal_domain_remove',
    tableName: 'portal_domains',
    recordId: input.tenantId,
    changes: { host: row.host, was: row.status },
  })
  return { ok: true }
}
