/**
 * Send a live hold's pay link from the SHOP'S OWN PHONE (Eddy, 2026-12-01:
 * "send link in sms or whatsapp" on Live sale; chose the shop phone over
 * Twilio). These only build links that open the device's Messages app or
 * WhatsApp with the message already written — the clerk presses Send there.
 * Nothing goes through Sol Jewelry Suite's messaging (rule 39 governs what the SYSTEM
 * sends); no phone is stored.
 *
 * Pure — tested in live-share.test.ts.
 *
 * Since patches/0199 (Eddy, 2026-12-04) the same message can ALSO go through
 * Twilio — only after the clerk records that the buyer asked for it
 * (live_text_consents), through dispatchLiveOrderText (lib/comms/dispatch).
 */

import { en } from '@/lib/i18n/en'
import { es } from '@/lib/i18n/es'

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

/** A hold may become a layaway: it has pieces and every one is "Layaway OK". */
export function holdLayawayOk(items: ReadonlyArray<{ layawayAllowed: boolean }>): boolean {
  return items.length > 0 && items.every((i) => i.layawayAllowed)
}

/**
 * A live hold's pay-link message, from the hold's facts — the ONE place its
 * lines are picked: the device's Text / WhatsApp links (browser) and the
 * Twilio text (textLivePayLinkAction, server) both call it, so the buyer
 * gets the same words either way. Pay link; Zelle when the shop takes it;
 * layaway when every piece may go on layaway (with the default term's
 * down % and days when there is one); the online store when public.
 */
export function livePayLinkMessage(h: {
  shopName: string
  orderNumber: string
  /** Already formatted ("$600.00"). */
  total: string
  link: string
  zelleOn: boolean
  layawayOk: boolean
  /** The default layaway term: down % as typed ("20") and days, or null. */
  term: { downPct: string; days: number } | null
  storeUrl: string | null
}): string {
  const pick = (k: 'shareMessage' | 'shareZelleLine' | 'shareLayawayLine' | 'shareLayawayLineNoTerms' | 'shareStoreLine') => ({
    en: en.liveSale[k],
    es: es.liveSale[k],
  })
  const lines = [pick('shareMessage')]
  if (h.zelleOn) lines.push(pick('shareZelleLine'))
  if (h.layawayOk) lines.push(pick(h.term ? 'shareLayawayLine' : 'shareLayawayLineNoTerms'))
  if (h.storeUrl) lines.push(pick('shareStoreLine'))
  return liveShareMessage(lines, {
    shop: h.shopName,
    number: h.orderNumber,
    total: h.total,
    link: h.link,
    store: h.storeUrl ?? '',
    down: h.term?.downPct ?? '',
    days: h.term ? String(h.term.days) : '',
  })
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
