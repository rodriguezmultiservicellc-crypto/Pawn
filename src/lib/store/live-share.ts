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
 * on file). Each template takes {shop} {number} {total} {link}. When the
 * shop's online store is open, each language adds its store line ({store}).
 */
export function liveShareMessage(
  templates: { en: string; es: string; storeEn: string; storeEs: string },
  vars: { shop: string; number: string; total: string; link: string; store: string | null },
): string {
  const fill = (tpl: string) =>
    tpl
      .replaceAll('{shop}', vars.shop)
      .replaceAll('{number}', vars.number)
      .replaceAll('{total}', vars.total)
      .replaceAll('{link}', vars.link)
      .replaceAll('{store}', vars.store ?? '')
  const part = (main: string, store: string) =>
    vars.store ? `${fill(main)}\n${fill(store)}` : fill(main)
  return `${part(templates.en, templates.storeEn)}\n\n${part(templates.es, templates.storeEs)}`
}
