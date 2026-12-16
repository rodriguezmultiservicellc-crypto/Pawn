'use server'

import { headers } from 'next/headers'
import { cleanSandboxRequest, sandboxCode, type SandboxField } from '@/lib/storefront/sandbox'
import { claimSandboxToken, requestSandboxToken } from '@/lib/storefront/sandbox-server'
import { siteEnv } from '@/lib/storefront/site-addresses-server'

/**
 * /developers/sandbox (patches/0267): public, no sign-in. Anyone may ask for a
 * sandbox token — it only ever touches the demo shop. Abuse is held off by the
 * database's rate limits (per IP hash, per email, everyone) and the emailed
 * one-time link; the token is returned ONCE, to the person holding the link.
 */

export type SandboxRequestError = SandboxField | 'rate_limited' | 'unavailable' | 'email_failed' | 'generic'

async function callerIp(): Promise<string> {
  const h = await headers()
  const fwd = h.get('x-forwarded-for')?.split(',')[0]?.trim()
  return fwd || h.get('x-real-ip')?.trim() || 'unknown'
}

export async function requestSandboxTokenAction(
  raw: unknown,
  lang: unknown,
): Promise<{ ok: true } | { ok: false; error: SandboxRequestError }> {
  const form = cleanSandboxRequest(raw, siteEnv())
  if (!form.ok) return { ok: false, error: form.field }
  try {
    const r = await requestSandboxToken({ form: form.value, ip: await callerIp(), lang: lang === 'es' ? 'es' : 'en' })
    return r === 'sent' ? { ok: true } : { ok: false, error: r }
  } catch (e) {
    console.error('[developers.sandbox] request', e instanceof Error ? e.message : e)
    return { ok: false, error: 'generic' }
  }
}

export async function claimSandboxTokenAction(
  rawCode: unknown,
): Promise<{ ok: true; token: string; host: string } | { ok: false; error: 'invalid' | 'unavailable' | 'generic' }> {
  const code = sandboxCode(rawCode)
  if (!code) return { ok: false, error: 'invalid' }
  try {
    const r = await claimSandboxToken(code)
    return r.ok ? { ok: true, token: r.token, host: r.host } : r
  } catch (e) {
    console.error('[developers.sandbox] claim', e instanceof Error ? e.message : e)
    return { ok: false, error: 'generic' }
  }
}
