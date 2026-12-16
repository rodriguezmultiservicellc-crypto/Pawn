/**
 * The Storefront API SANDBOX (patches/0267; Eddy, 2026-12-16). Pure.
 *
 * A developer gets an `sf_test_…` token for the demo shop "Sol Demo Jewelers"
 * from /developers/sandbox: their email, what they are building and their
 * website's address → an emailed one-time link (1 hour) → the token, shown
 * ONCE. One active test website + token per email: a new one retires the
 * previous. Rate limits are the database's (storefront_sandbox_request) —
 * SANDBOX_LIMITS says them for the page; change both.
 */

import { cleanSiteAddresses, type SiteEnv } from './sites'

export const SANDBOX_LIMITS = {
  /** Requests per IP address per hour. */
  perIpPerHour: 5,
  /** Requests per email per 24 hours. */
  perEmailPerDay: 3,
  /** Requests from everyone per hour. */
  allPerHour: 100,
  /** The emailed link works this long. */
  linkMinutes: 60,
  /** A demo website's webhook is removed by the nightly reset after this many days. */
  webhookDays: 7,
} as const

/** Stripe's own TEST cards (test mode only — they never charge anyone). */
export const SANDBOX_TEST_CARDS = [
  { number: '4242 4242 4242 4242', result: 'approved' },
  { number: '4000 0000 0000 0002', result: 'declined' },
  { number: '4000 0025 0000 3155', result: '3ds' },
] as const

/** The demo shop's public slug (patches/0267). */
export const SANDBOX_SLUG = 'sol-demo-jewelers'

export type SandboxField = 'email' | 'purpose' | 'host'
export type SandboxForm = { email: string; purpose: string; host: string }

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

/** The request form, checked like the database will (email, 10–500 characters of purpose, one public host not Sol's). */
export function cleanSandboxRequest(
  raw: unknown,
  env: SiteEnv,
): { ok: true; value: SandboxForm } | { ok: false; field: SandboxField } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
  const email = str(r.email).toLowerCase()
  if (email.length < 6 || email.length > 254 || !EMAIL_RE.test(email)) return { ok: false, field: 'email' }
  const purpose = str(r.purpose)
  if (purpose.length < 10 || purpose.length > 500) return { ok: false, field: 'purpose' }
  const typed = str(r.host).replace(/^https?:\/\//i, '').replace(/\/.*$/, '')
  // The same rule as a real website's addresses (no IP, no port, not Sol's own).
  const checked = cleanSiteAddresses(
    { hosts: [typed], orderPageTemplate: `https://${typed.toLowerCase()}/orders/{token}`, productPageTemplate: null },
    env,
  )
  if (!checked.ok || checked.value.hosts.length !== 1) return { ok: false, field: 'host' }
  return { ok: true, value: { email, purpose, host: checked.value.hosts[0] } }
}

/** The address of the emailed link (code in the query, read once by the page's button — never on load). */
export function sandboxClaimUrl(appBase: string, code: string, lang: 'en' | 'es'): string {
  return `${appBase.replace(/\/+$/, '')}/developers/sandbox?code=${encodeURIComponent(code)}&lang=${lang}`
}

/** A code from the link: 43 base64url characters (32 random bytes), else null. */
export function sandboxCode(raw: unknown): string | null {
  return typeof raw === 'string' && /^[A-Za-z0-9_-]{43}$/.test(raw) ? raw : null
}

/** Is the sandbox's demo-website webhook old enough for the nightly reset to remove it? */
export function webhookExpired(setAt: string | null, now: Date): boolean {
  if (!setAt) return false
  return now.getTime() - new Date(setAt).getTime() > SANDBOX_LIMITS.webhookDays * 24 * 3600 * 1000
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

/** The email with the one-time link: English and Spanish on the same email (rule 6). */
export function sandboxEmail(args: { link: string; host: string }): { subject: string; text: string; html: string } {
  const en = [
    'Here is your link to get a Sol Storefront API sandbox token.',
    `Open it within ${SANDBOX_LIMITS.linkMinutes} minutes and press the button: the token is shown once. It works only on the demo store "Sol Demo Jewelers" (made-up pieces, Stripe test mode) for the website ${args.host}.`,
    'If you did not ask for it, ignore this email: nothing happens.',
  ]
  const es = [
    'Aquí está su enlace para obtener un token del sandbox del Storefront API de Sol.',
    `Ábralo antes de ${SANDBOX_LIMITS.linkMinutes} minutos y pulse el botón: el token se muestra una sola vez. Funciona solo en la tienda de prueba "Sol Demo Jewelers" (piezas inventadas, Stripe en modo de prueba) para el sitio web ${args.host}.`,
    'Si usted no lo pidió, ignore este correo: no pasa nada.',
  ]
  const p = (l: string) => `<p style="margin:0 0 12px">${esc(l)}</p>`
  const a = `<p style="margin:0 0 20px"><a href="${esc(args.link)}">${esc(args.link)}</a></p>`
  return {
    subject: 'Your Sol sandbox token link / Su enlace del token del sandbox de Sol',
    text: [...en, args.link, '', '— Español —', ...es, args.link].join('\n'),
    html:
      `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1e293b">${en.map(p).join('')}${a}` +
      `<hr style="border:none;border-top:1px solid #e2e8f0;margin:20px 0">${es.map(p).join('')}${a}</div>`,
  }
}
