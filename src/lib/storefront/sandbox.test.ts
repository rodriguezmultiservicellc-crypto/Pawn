import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  SANDBOX_LIMITS,
  cleanSandboxRequest,
  sandboxClaimUrl,
  sandboxCode,
  sandboxEmail,
  webhookExpired,
} from './sandbox'

const env = { appUrl: 'https://app.soljewelrysuite.com', baseDomain: 'soljewelrysuite.com' }
const ok = { email: ' Dev@Example.COM ', purpose: 'A website for a jewelry store', host: 'https://dev.example.com/shop' }

describe('cleanSandboxRequest', () => {
  it('normalizes the email and takes the host of a typed address', () => {
    expect(cleanSandboxRequest(ok, env)).toEqual({
      ok: true,
      value: { email: 'dev@example.com', purpose: 'A website for a jewelry store', host: 'dev.example.com' },
    })
  })
  it('names the field it refuses', () => {
    expect(cleanSandboxRequest({ ...ok, email: 'nope' }, env)).toEqual({ ok: false, field: 'email' })
    expect(cleanSandboxRequest({ ...ok, purpose: 'short' }, env)).toEqual({ ok: false, field: 'purpose' })
    expect(cleanSandboxRequest({ ...ok, purpose: 'x'.repeat(501) }, env)).toEqual({ ok: false, field: 'purpose' })
    for (const host of ['localhost', '127.0.0.1', 'app.soljewelrysuite.com', 'example.com:8080', '', 'not a host']) {
      expect(cleanSandboxRequest({ ...ok, host }, env), host).toEqual({ ok: false, field: 'host' })
    }
    expect(cleanSandboxRequest(null, env)).toEqual({ ok: false, field: 'email' })
  })
})

describe('the link', () => {
  it('carries a 43-character code; anything else is not a code', () => {
    const code = 'A'.repeat(43)
    expect(sandboxClaimUrl('https://app.x/', code, 'es')).toBe(`https://app.x/developers/sandbox?code=${code}&lang=es`)
    expect(sandboxCode(code)).toBe(code)
    expect(sandboxCode('A'.repeat(42))).toBeNull()
    expect(sandboxCode(undefined)).toBeNull()
  })
  it('the email is English and Spanish and escapes the host', () => {
    const m = sandboxEmail({ link: 'https://app.x/developers/sandbox?code=a&lang=en', host: 'a<b>.com' })
    expect(m.text).toContain('Español')
    expect(m.text).toContain(`${SANDBOX_LIMITS.linkMinutes} minutes`)
    expect(m.html).toContain('a&lt;b&gt;.com')
  })
})

describe('webhookExpired', () => {
  it('a demo webhook lives a week', () => {
    const now = new Date('2026-12-20T00:00:00Z')
    expect(webhookExpired(null, now)).toBe(false)
    expect(webhookExpired('2026-12-14T00:00:00Z', now)).toBe(false)
    expect(webhookExpired('2026-12-12T23:00:00Z', now)).toBe(true)
  })
})

describe('SANDBOX_LIMITS match the database (patches/0267)', () => {
  const sql = readFileSync(join(process.cwd(), 'patches', '0267-storefront-sandbox.sql'), 'utf8')
  it('per IP, per email, everyone, the link', () => {
    expect(sql).toContain(`created_at > now() - interval '1 hour') >= ${SANDBOX_LIMITS.perIpPerHour}`)
    expect(sql).toContain(`created_at > now() - interval '24 hours') >= ${SANDBOX_LIMITS.perEmailPerDay}`)
    expect(sql).toContain(`WHERE created_at > now() - interval '1 hour') >= ${SANDBOX_LIMITS.allPerHour}`)
    expect(sql).toContain(`now() + interval '${SANDBOX_LIMITS.linkMinutes / 60} hour'`)
  })
})
