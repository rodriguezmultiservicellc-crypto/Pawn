/**
 * Send a live hold's pay link from the SHOP'S OWN PHONE (Eddy, 2026-12-01:
 * "send link in sms or whatsapp" on Live sale; chose the shop phone over
 * Twilio). These only build links that open the device's Messages app or
 * WhatsApp with the message already written — the clerk presses Send there.
 * Nothing goes through Sol Pawn's messaging (rule 39 governs what the SYSTEM
 * sends); no phone is stored.
 *
 * Pure — tested in live-share.test.ts.
 */

/**
 * A phone as typed → its international digits (no "+"), or null.
 * 10 digits = a US / Canada number (country code 1 added). With a leading
 * "+" or "00", any 8-15 digit international number.
 */
export function sharePhoneDigits(raw: string): string | null {
  const s = raw.trim()
  if (!s) return null
  const intl = s.startsWith('+') || s.startsWith('00')
  let d = s.replace(/\D/g, '')
  if (s.startsWith('00')) d = d.slice(2)
  if (!intl) {
    if (d.length === 10) return `1${d}`
    if (d.length === 11 && d.startsWith('1')) return d
    return null
  }
  return d.length >= 8 && d.length <= 15 ? d : null
}

/** Opens the device's Messages app. "?&body=" is read by both iPhone and Android. */
export function smsHref(digits: string, body: string): string {
  return `sms:+${digits}?&body=${encodeURIComponent(body)}`
}

/** Opens WhatsApp (app or web) on that number with the message written. */
export function whatsappHref(digits: string, body: string): string {
  return `https://wa.me/${digits}?text=${encodeURIComponent(body)}`
}

/**
 * The message, in English AND Spanish (rule 6: the buyer has no language
 * on file): the lines the caller picked (pay link, then Zelle / layaway /
 * online store when they apply), all English first, a blank line, then all
 * Spanish. Placeholders {name} are filled from vars.
 */
export function liveShareMessage(
  lines: ReadonlyArray<{ en: string; es: string }>,
  vars: Record<string, string>,
): string {
  const fill = (tpl: string) => tpl.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m)
  const lang = (k: 'en' | 'es') => lines.map((l) => fill(l[k])).join('\n')
  return `${lang('en')}\n\n${lang('es')}`
}
