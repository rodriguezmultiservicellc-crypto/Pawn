/**
 * The shop's look around every email it sends a customer (Eddy, 2026-12-15:
 * "they are general, they should match the company branding").
 *
 * Pure: `brandEmailHtml(inner, brand)` puts the message a template (or a
 * person) wrote inside the shop's own header and footer — its logo (or its
 * name on its colour), its accent colour (Settings > Online store), its
 * address, phone and website. The words of the message are not touched, and
 * the plain-text part of the email stays as it was.
 *
 * `sendEmail` (./send.ts) is the ONE place that calls this, so every email a
 * shop sends looks the same: reminders, tracking links, repair quotes, typed
 * messages, portal invites, test sends. Never wrap in a caller.
 *
 * Built for mail programs, not browsers: tables, inline styles, no <style>,
 * no web fonts, one remote image (the logo) that is fine to be blocked — the
 * shop's name is its alt text.
 */

import { escapeHtml } from '@/lib/comms/render'

/** The colour used when the shop has not chosen one (the same default as Settings > Online store). */
export const DEFAULT_EMAIL_ACCENT = '#0b1f3a'

export type EmailBrand = {
  /** The shop's trade name (DBA), else its legal name. */
  shopName: string
  /** Absolute https address of the logo, or null: the name is shown instead. */
  logoUrl: string | null
  /** #rrggbb, or null for the default. Anything else is ignored. */
  accentColor: string | null
  /** One line: street, city, state zip. */
  addressLine: string | null
  phone: string | null
  /** Absolute https address of the shop's own site, or null. */
  siteUrl: string | null
}

const HEX6 = /^#[0-9a-f]{6}$/i

/** The shop's colour when it is a real #rrggbb, else the default. */
export function emailAccent(color: string | null | undefined): string {
  const c = (color ?? '').trim()
  return HEX6.test(c) ? c.toLowerCase() : DEFAULT_EMAIL_ACCENT
}

/** White or near-black, whichever reads on that colour (WCAG relative luminance). */
export function readableOn(hex: string): '#ffffff' | '#111111' {
  const n = parseInt(emailAccent(hex).slice(1), 16)
  const lin = (v: number) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  }
  const l = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255)
  return l > 0.179 ? '#111111' : '#ffffff'
}

/** Only an https address goes into an href or a src. */
function httpsUrl(u: string | null | undefined): string | null {
  const s = (u ?? '').trim()
  return /^https:\/\/[^\s"'<>]+$/i.test(s) ? s : null
}

/** "https://www.shop.com/" → "shop.com", for the footer link's words. */
export function siteLabel(url: string): string {
  return url.replace(/^https:\/\/(www\.)?/i, '').replace(/\/+$/, '')
}

/** A whole page of its own (a campaign a shop designed) is sent as it is. */
export function isWholeHtmlDocument(html: string): boolean {
  return /<!doctype\s+html|<html[\s>]/i.test(html)
}

const FONT = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;"

/**
 * The message inside the shop's header and footer. `innerHtml` is already
 * safe HTML (render.ts escaped what went into it); everything taken from the
 * shop's record is escaped here.
 */
export function brandEmailHtml(innerHtml: string, brand: EmailBrand, language: 'en' | 'es' = 'en'): string {
  if (isWholeHtmlDocument(innerHtml)) return innerHtml

  const accent = emailAccent(brand.accentColor)
  const onAccent = readableOn(accent)
  const name = escapeHtml(brand.shopName.trim() || ' ')
  const logo = httpsUrl(brand.logoUrl)
  const site = httpsUrl(brand.siteUrl)

  // A logo was made for paper (rule 41: it prints on every receipt), so it
  // sits on white under a band of the shop's colour. No logo: the name, on
  // the colour.
  const header = logo
    ? `<tr><td style="background:${accent};height:6px;line-height:6px;font-size:0;">&nbsp;</td></tr>
<tr><td align="center" style="background:#ffffff;padding:28px 32px 8px 32px;">${
        site ? `<a href="${escapeHtml(site)}" style="text-decoration:none;">` : ''
      }<img src="${escapeHtml(logo)}" alt="${name}" height="64" style="display:inline-block;height:64px;max-height:64px;width:auto;max-width:260px;border:0;outline:none;${FONT}font-size:20px;font-weight:700;color:${accent};">${
        site ? '</a>' : ''
      }</td></tr>`
    : `<tr><td align="center" style="background:${accent};padding:26px 32px;${FONT}font-size:22px;line-height:1.25;font-weight:700;letter-spacing:.2px;color:${onAccent};">${
        site ? `<a href="${escapeHtml(site)}" style="color:${onAccent};text-decoration:none;">${name}</a>` : name
      }</td></tr>`

  const footerLines: string[] = [`<strong style="color:#3a3f47;">${name}</strong>`]
  if (brand.addressLine?.trim()) footerLines.push(escapeHtml(brand.addressLine.trim()))
  const contact: string[] = []
  if (brand.phone?.trim()) {
    const p = brand.phone.trim()
    contact.push(`<a href="tel:${escapeHtml(p.replace(/[^\d+]/g, ''))}" style="color:#6b7280;text-decoration:none;">${escapeHtml(p)}</a>`)
  }
  if (site) {
    // The shop's colour when it reads on white; a light colour would not.
    contact.push(`<a href="${escapeHtml(site)}" style="color:${onAccent === '#ffffff' ? accent : '#3a3f47'};text-decoration:underline;">${escapeHtml(siteLabel(site))}</a>`)
  }
  if (contact.length) footerLines.push(contact.join(' &nbsp;&middot;&nbsp; '))

  return `<!DOCTYPE html>
<html lang="${language === 'es' ? 'es' : 'en'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only">
<title>${name}</title>
</head>
<body style="margin:0;padding:0;background:#f3f4f6;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f3f4f6;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;">
${header}
<tr><td style="padding:28px 32px 28px 32px;${FONT}font-size:15px;line-height:1.6;color:#222222;">${innerHtml}</td></tr>
<tr><td style="padding:0 32px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-top:1px solid #e5e7eb;height:1px;line-height:1px;font-size:0;">&nbsp;</td></tr></table></td></tr>
<tr><td align="center" style="padding:20px 32px 26px 32px;${FONT}font-size:12px;line-height:1.7;color:#6b7280;">${footerLines.join('<br>')}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`
}
