/**
 * The store's MARKETING texting registration (patches/0310, rule 83) — the
 * rules, pure and tested. Text campaigns are marketing; the store's own A2P
 * campaign is account notifications (reminders), and sending marketing on it
 * breaks that registration. So each store gets a SECOND registration under
 * the same brand, in the same subaccount:
 *   mkt_service           a second Messaging Service (one A2P campaign per
 *                         service), its incoming texts to Sol's inbound route
 *                         (so a STOP to it is recorded at once);
 *   mkt_campaign          a MARKETING A2P campaign on it (carriers review it);
 *   mkt_number            a new local number (a number belongs to ONE service);
 *   mkt_number_to_service the number into that service;
 *   mkt_campaign_review   wait for the carriers' VERIFIED.
 * Campaign texts go out ONLY through that service, ONLY once verified
 * (text_campaign_registration_ok). The calls run under the store's own
 * subaccount key, through the same fence as "Set up texting" (callAllowed).
 *
 * Endpoints: https://www.twilio.com/docs/messaging/api/service-resource
 * (FriendlyName, InboundRequestUrl, InboundMethod),
 * https://www.twilio.com/docs/messaging/api/usapptoperson-resource
 * (UsAppToPersonUsecase MARKETING) — the same builders' shapes as onboarding.ts.
 */

import { MESSAGING, hasEmbeddedLinks, hasEmbeddedPhone, type TextingReview, type TwilioCall } from './onboarding'

export const MARKETING_STEPS = ['mkt_service', 'mkt_campaign', 'mkt_number', 'mkt_number_to_service', 'mkt_campaign_review'] as const
export type MarketingStep = (typeof MARKETING_STEPS)[number]

export const MARKETING_GATE: MarketingStep = 'mkt_campaign_review'

export function nextMarketingStep(done: readonly string[]): MarketingStep | null {
  for (const s of MARKETING_STEPS) if (!done.includes(s)) return s
  return null
}

export type MarketingReview = {
  description: string
  messageFlow: string
  samples: string[]
  areaCode: string
}

const OPT_OUT = /\bstop\b|opt[\s-]?out|unsubscribe|\bparar\b/i

/**
 * Words that make reviewers read a MARKETING campaign as mixed (Eddy's
 * Jewelers' first one FAILED, USE_CASE_DESCRIPTION, for "holiday hours"):
 * store hours, reminders, account / order / pickup notices. Refused in the
 * description and the samples, so the same rejection cannot happen twice.
 */
const NOT_MARKETING = /\b(hours|reminders?|appointments?|accounts?|payments?|due dates?|pick ?ups?|ready for pickup|order status|notifications?|alerts?|verification|passcodes?)\b/i

/** The first non-marketing word in a text, or null. */
export function notMarketingWord(text: string): string | null {
  const m = NOT_MARKETING.exec(text)
  return m ? m[0] : null
}

export function parseMarketingReview(input: unknown, storeName: string): { ok: true; review: MarketingReview } | { ok: false; errors: Record<string, string> } {
  const r = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
  const errors: Record<string, string> = {}
  const description = str(r.description)
  if (description.length < 40 || description.length > 4096) errors.description = 'length_40_4096'
  else if (notMarketingWord(description)) errors.description = 'not_marketing'
  const messageFlow = str(r.messageFlow)
  if (messageFlow.length < 40 || messageFlow.length > 2048) errors.messageFlow = 'length_40_2048'
  const samples = Array.isArray(r.samples) ? r.samples.map(str).filter((s) => s.length > 0) : []
  if (samples.length < 2 || samples.length > 5) errors.samples = 'count'
  samples.forEach((s, i) => {
    if (s.length < 20 || s.length > 1024) errors[`samples.${i}`] = 'length_20_1024'
    else if (storeName && !s.toLowerCase().includes(storeName.toLowerCase())) errors[`samples.${i}`] = 'store_name'
    else if (notMarketingWord(s)) errors[`samples.${i}`] = 'not_marketing'
  })
  if (samples.length >= 2 && !samples.some((s) => OPT_OUT.test(s))) errors.samples = 'opt_out'
  const areaCode = str(r.areaCode)
  if (!/^[2-9][0-9]{2}$/.test(areaCode)) errors.areaCode = 'area_code'
  if (Object.keys(errors).length) return { ok: false, errors }
  return { ok: true, review: { description, messageFlow, samples, areaCode } }
}

/** Starting words (English: they go to Twilio and the carriers' reviewers). */
export function defaultMarketingReview(storeName: string, areaCode: string): MarketingReview {
  return {
    description: `${storeName} sends occasional promotional texts to its own customers who opted in to marketing messages: store sales, discounts, new arrivals and in-store events. Messages are sent between 9 AM and 8 PM local time.`,
    messageFlow: `Customers opt in to marketing texts in person at ${storeName}: the clerk asks whether they want to receive promotional text messages and records the answer, with who recorded it and when, in the store's system. Only customers who agreed to texts AND to marketing are sent promotions. Every message names ${storeName} and ends with "Reply STOP to unsubscribe. Msg&Data Rates may apply."; HELP gets the store's phone.`,
    samples: [
      `${storeName}: Our winter sale starts Friday — 20% off all gold chains through Sunday. Reply STOP to unsubscribe. Msg&Data Rates may apply.`,
      `${storeName}: New engagement rings just arrived. Come see them this week! Reply STOP to unsubscribe. Msg&Data Rates may apply.`,
    ],
    areaCode,
  }
}

/**
 * Delete a FAILED marketing campaign before a new one goes on the same
 * Messaging Service (patches/0321): Twilio documents no update of a campaign,
 * only create / fetch / list / delete.
 * https://www.twilio.com/docs/messaging/api/usapptoperson-resource
 */
export function deleteMarketingCampaignCall(serviceSid: string, campaignSid: string): TwilioCall {
  return { method: 'DELETE', url: `${MESSAGING}/Services/${serviceSid}/Compliance/Usa2p/${campaignSid}`, auth: 'sub_key' }
}

/** The FriendlyName of what Sol makes for a store's marketing registration (how a retry finds it). */
export function marketingTag(setupId: string): string {
  return `Sol marketing ${setupId}`
}

// https://www.twilio.com/docs/messaging/api/service-resource — create with the inbound URL.
export function createMarketingServiceCall(setupId: string, inboundUrl: string): TwilioCall {
  const f = new URLSearchParams()
  f.append('FriendlyName', marketingTag(setupId))
  f.append('InboundRequestUrl', inboundUrl)
  f.append('InboundMethod', 'POST')
  f.append('UseInboundWebhookOnNumber', 'false')
  return { method: 'POST', url: `${MESSAGING}/Services`, auth: 'sub_key', form: f }
}

// https://www.twilio.com/docs/messaging/api/usapptoperson-resource — the MARKETING campaign.
export function createMarketingCampaignCall(serviceSid: string, brandSid: string, main: TextingReview, m: MarketingReview): TwilioCall {
  const f = new URLSearchParams()
  f.append('BrandRegistrationSid', brandSid)
  f.append('Description', m.description)
  f.append('MessageFlow', m.messageFlow)
  f.append('UsAppToPersonUsecase', 'MARKETING')
  f.append('HasEmbeddedLinks', String(hasEmbeddedLinks(m.samples)))
  f.append('HasEmbeddedPhone', String(hasEmbeddedPhone(m.samples)))
  f.append('PrivacyPolicyUrl', main.privacyPolicyUrl)
  f.append('TermsAndConditionsUrl', main.termsUrl)
  for (const s of m.samples) f.append('MessageSamples', s)
  return { method: 'POST', url: `${MESSAGING}/Services/${serviceSid}/Compliance/Usa2p`, auth: 'sub_key', form: f }
}
