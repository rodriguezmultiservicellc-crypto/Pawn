/**
 * The Vercel REST calls for a shop's own portal address — on SOL'S OWN
 * Vercel project only (rule 17), server only. Checked against Vercel's docs
 * (2026-12-16):
 *   POST   /v10/projects/{idOrName}/domains            { name }  → { name, verified, verification[] }
 *          (409 = already on a project; 400 domain invalid)
 *   GET    /v9/projects/{idOrName}/domains/{domain}             → { verified, verification[] }
 *   POST   /v9/projects/{idOrName}/domains/{domain}/verify      → { verified } (400 = TXT missing / wrong)
 *   DELETE /v9/projects/{idOrName}/domains/{domain}
 *   GET    /v6/domains/{domain}/config?projectIdOrName=…        → { misconfigured, recommendedCNAME[] }
 * every one with ?teamId= when the project is a team's.
 *
 * Env: VERCEL_DOMAINS_TOKEN (a token that may change the project's domains
 * — NEVER the read-only VERCEL_API_TOKEN of System health), VERCEL_PROJECT_ID,
 * VERCEL_TEAM_ID (optional). Without the token or the project nothing is
 * called and the screen says "Not set up yet".
 *
 * `fetchImpl` is injectable: tests never call Vercel.
 */

import type { VercelChallenge } from './own-domain'

const API = 'https://api.vercel.com'
const TIMEOUT_MS = 10_000

export type VercelDomainsEnv = { token: string; projectId: string; teamId: string | null }

export function vercelDomainsEnv(env: Record<string, string | undefined> = process.env): VercelDomainsEnv | null {
  const token = env.VERCEL_DOMAINS_TOKEN?.trim()
  const projectId = env.VERCEL_PROJECT_ID?.trim()
  if (!token || !projectId) return null
  return { token, projectId, teamId: env.VERCEL_TEAM_ID?.trim() || null }
}

export type VercelAnswer<T> = { ok: true; status: number; data: T } | { ok: false; status: number; body: unknown }

export type ProjectDomain = { name: string; verified: boolean; verification?: VercelChallenge[] }
export type DomainConfig = {
  misconfigured: boolean
  recommendedCNAME?: Array<{ rank: number; value: string }>
  configuredBy?: string | null
}

type FetchLike = (url: string, init: RequestInit) => Promise<Response>

export class VercelDomains {
  constructor(
    private readonly env: VercelDomainsEnv,
    private readonly fetchImpl: FetchLike = fetch,
  ) {}

  private url(path: string, extra: Record<string, string> = {}): string {
    const q = new URLSearchParams(extra)
    if (this.env.teamId) q.set('teamId', this.env.teamId)
    const qs = q.toString()
    return `${API}${path}${qs ? `?${qs}` : ''}`
  }

  private async call<T>(method: string, path: string, opts: { body?: unknown; query?: Record<string, string> } = {}): Promise<VercelAnswer<T>> {
    const res = await this.fetchImpl(this.url(path, opts.query), {
      method,
      headers: {
        Authorization: `Bearer ${this.env.token}`,
        'Content-Type': 'application/json',
      },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    let body: unknown = null
    try {
      body = await res.json()
    } catch {
      body = null
    }
    return res.ok ? { ok: true, status: res.status, data: body as T } : { ok: false, status: res.status, body }
  }

  private project(): string {
    return encodeURIComponent(this.env.projectId)
  }

  addDomain(host: string) {
    return this.call<ProjectDomain>('POST', `/v10/projects/${this.project()}/domains`, { body: { name: host } })
  }

  getDomain(host: string) {
    return this.call<ProjectDomain>('GET', `/v9/projects/${this.project()}/domains/${encodeURIComponent(host)}`)
  }

  verifyDomain(host: string) {
    return this.call<ProjectDomain>('POST', `/v9/projects/${this.project()}/domains/${encodeURIComponent(host)}/verify`)
  }

  removeDomain(host: string) {
    return this.call<Record<string, never>>('DELETE', `/v9/projects/${this.project()}/domains/${encodeURIComponent(host)}`)
  }

  domainConfig(host: string) {
    return this.call<DomainConfig>('GET', `/v6/domains/${encodeURIComponent(host)}/config`, {
      query: { projectIdOrName: this.env.projectId },
    })
  }
}
