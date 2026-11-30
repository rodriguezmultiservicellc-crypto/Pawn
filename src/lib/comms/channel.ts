/**
 * Which channel a message goes out on — the consent rule lives here
 * (patches/0142, Eddy 2026-11-30): no text (SMS or WhatsApp) goes to a
 * customer whose `text_consent` is not 'yes'.
 *
 *   1. comm_preference 'none' → no contact at all.
 *   2. The preferred channel (or the one a clerk forced) is a text and the
 *      customer has not agreed → email instead when one is on file and the
 *      clerk did not force the channel; otherwise refused.
 *   3. The preferred channel has no destination on file → the other one
 *      (a text only with consent).
 *
 * A test send from Settings goes to the address typed there (`toOverride`)
 * and skips the customer's consent — it is not going to the customer.
 */

import type { CommPreference, MessageChannel, TextConsent } from '@/types/database-aliases'

export type ChannelChoice =
  | { ok: true; channel: MessageChannel }
  | { ok: false; reason: 'opted_out_preference' | 'no_text_consent' }

export function isTextChannel(channel: MessageChannel): boolean {
  return channel === 'sms' || channel === 'whatsapp'
}

export function chooseChannel(args: {
  preference: CommPreference | null
  consent: TextConsent
  hasPhone: boolean
  hasEmail: boolean
  channelOverride?: MessageChannel
  toOverride?: boolean
}): ChannelChoice {
  const mayText = args.toOverride === true || args.consent === 'yes'

  if (args.channelOverride) {
    if (isTextChannel(args.channelOverride) && !mayText) return { ok: false, reason: 'no_text_consent' }
    return { ok: true, channel: args.channelOverride }
  }

  const pref = args.preference ?? 'sms'
  if (pref === 'none') return { ok: false, reason: 'opted_out_preference' }
  let channel = pref as MessageChannel

  if (channel === 'email' && !args.hasEmail && args.hasPhone) channel = 'sms'
  else if (channel !== 'email' && !args.hasPhone && args.hasEmail) channel = 'email'

  if (isTextChannel(channel) && !mayText) {
    if (args.hasEmail) return { ok: true, channel: 'email' }
    return { ok: false, reason: 'no_text_consent' }
  }
  return { ok: true, channel }
}
