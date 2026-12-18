/**
 * "Set up texting" — runs ONE step against Twilio (patches/0301). No database
 * and no credentials here: the HTTP call, the save and the Vault write are
 * passed in (onboarding-server.ts gives the real ones; the tests give fakes —
 * no test ever reaches Twilio).
 *
 * Every result is saved (deps.save / deps.saveSecret) the moment Twilio
 * answers, before the next call, so a stopped run continues where it was.
 * The steps that cost money or cannot be undone (subaccount, brand, campaign,
 * buying or moving a number, adding it to the service) first LOOK for what an
 * earlier, interrupted try may already have made, and adopt it.
 */

import type { TextingSetupPatch, TextingSetupRow } from '@/types/texting-setups'
import {
  addNumberToServiceCall,
  assignCall,
  attachmentKey,
  brandVerdict,
  businessInfoAttributes,
  buyNumberCall,
  campaignVerdict,
  createAddressCall,
  createAddressDocumentCall,
  createApiKeyCall,
  createBrandCall,
  createCampaignCall,
  createCustomerProfileCall,
  createEndUserCall,
  createServiceCall,
  createSubaccountCall,
  createTrustProductCall,
  evaluateCall,
  evaluationProblems,
  fetchBrandCall,
  fetchCustomerProfileCall,
  fetchCampaignCall,
  fetchServiceNumberCall,
  findNumberCall,
  findSubaccountCall,
  fetchSubaccountCall,
  listBrandsCall,
  listCampaignsCall,
  listServicesCall,
  removeNumberFromServiceCall,
  repAttributes,
  reviewErrors,
  searchNumbersCall,
  setupTag,
  submitBundleCall,
  transferNumberCall,
  twilioErrorText,
  urlForRecord,
  type NumberLookup,
  type StepKey,
  type TextingReview,
  type TwilioCall,
} from './onboarding'
import { createMarketingCampaignCall, createMarketingServiceCall, marketingTag, type MarketingReview, type MarketingStep } from './marketing'

/** status 0 = no answer (timeout / network); body = the parsed JSON or null. */
export type HttpResult = { status: number; body: unknown }
export type TwilioHttp = (call: TwilioCall) => Promise<HttpResult>

export type StepDeps = {
  http: TwilioHttp
  /** RMS's main account SID (Sol's Main key belongs to it). */
  mainSid: string
  /** Sol's approved PRIMARY customer profile (BU…) on the main account. */
  primaryProfileSid: string | null
  /** Persist results at once; throws when it could not. */
  save: (patch: TextingSetupPatch) => Promise<void>
  /** Persist a secret in Vault at once; throws when it could not. */
  saveSecret: (kind: 'auth_token' | 'api_key_secret', value: string) => Promise<void>
}

export type StepOutcome =
  | { kind: 'done' }
  /** A review gate still waiting on carriers / Twilio. */
  | { kind: 'wait' }
  /** A review gate whose status could not be READ (network, Twilio down): nothing changes, try later. */
  | { kind: 'unreadable'; error: string }
  | { kind: 'failed'; error: string }

class StepFail extends Error {}

const SID = (prefix: string) => new RegExp(`^${prefix}[0-9a-f]{32}$`)

function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
}

function sidOf(body: unknown, prefix: string): string {
  const sid = obj(body).sid
  if (typeof sid !== 'string' || !SID(prefix).test(sid)) throw new StepFail(`Twilio answered without a ${prefix}… SID`)
  return sid
}

async function call(deps: StepDeps, c: TwilioCall, okStatuses: number[] = []): Promise<HttpResult> {
  const res = await deps.http(c)
  if ((res.status >= 200 && res.status < 300) || okStatuses.includes(res.status)) return res
  throw new StepFail(twilioErrorText(res.status, res.body))
}

function need(v: string | null, what: string): string {
  if (!v) throw new StepFail(`missing ${what} (an earlier step did not finish)`)
  return v
}

function list(body: unknown, key: string): Record<string, unknown>[] {
  const v = obj(body)[key]
  return Array.isArray(v) ? v.map(obj) : []
}

/**
 * Run one step. `setup` is the row as read from the database just now (its
 * SIDs are the only Twilio objects this code acts on).
 */
export async function executeStep(
  step: StepKey,
  setup: TextingSetupRow,
  review: TextingReview,
  deps: StepDeps,
): Promise<StepOutcome> {
  try {
    return await run(step, setup, review, deps)
  } catch (e) {
    if (e instanceof StepFail) return { kind: 'failed', error: e.message }
    return { kind: 'failed', error: e instanceof Error ? e.message.slice(0, 300) : 'error' }
  }
}

async function run(step: StepKey, s: TextingSetupRow, r: TextingReview, deps: StepDeps): Promise<StepOutcome> {
  const done: StepOutcome = { kind: 'done' }
  switch (step) {
    case 'subaccount': {
      // An earlier try may have made it and stopped before saving: find it by
      // the tag only Sol gives (never another subaccount of the account).
      const found = await call(deps, findSubaccountCall(s.id))
      const mine = list(found.body, 'accounts').filter((a) => a.friendly_name === setupTag(s.id) && a.owner_account_sid === deps.mainSid)
      if (mine.length > 1) throw new StepFail('more than one subaccount carries this setup\'s name — close the extra one in Twilio first')
      let account = mine[0]
      if (!account) account = obj((await call(deps, createSubaccountCall(s.id))).body)
      const sid = sidOf(account, 'AC')
      if (sid === deps.mainSid) throw new StepFail('Twilio answered with the main account')
      // Found in the list (an earlier try made it): the list leaves the auth
      // token out — read that one subaccount on its own to get it.
      if (typeof account.auth_token !== 'string' || !account.auth_token) {
        account = obj((await call(deps, fetchSubaccountCall(sid))).body)
        if (sidOf(account, 'AC') !== sid) throw new StepFail('Twilio answered with another account')
      }
      const token = account.auth_token
      if (typeof token !== 'string' || token.length < 16) throw new StepFail('Twilio did not give the subaccount\'s auth token')
      await deps.saveSecret('auth_token', token)
      await deps.save({ subaccount_sid: sid })
      return done
    }
    case 'api_key': {
      const res = await call(deps, createApiKeyCall(need(s.subaccount_sid, 'subaccount')))
      const sid = sidOf(res.body, 'SK')
      const secret = obj(res.body).secret
      if (typeof secret !== 'string' || secret.length < 16) throw new StepFail('Twilio did not give the API key secret')
      await deps.saveSecret('api_key_secret', secret)
      await deps.save({ api_key_sid: sid })
      return done
    }
    case 'address': {
      const res = await call(deps, createAddressCall(need(s.subaccount_sid, 'subaccount'), r))
      await deps.save({ address_sid: sidOf(res.body, 'AD') })
      return done
    }
    case 'customer_profile': {
      const res = await call(deps, createCustomerProfileCall(r))
      await deps.save({ customer_profile_sid: sidOf(res.body, 'BU') })
      return done
    }
    case 'business_info': {
      const res = await call(deps, createEndUserCall('customer_profile_business_information', `${r.legalName} business`, businessInfoAttributes(r)))
      await deps.save({ business_info_sid: sidOf(res.body, 'IT') })
      return done
    }
    case 'business_info_assign':
      await call(deps, assignCall('CustomerProfiles', need(s.customer_profile_sid, 'customer profile'), need(s.business_info_sid, 'business info')))
      return done
    case 'rep1': {
      const res = await call(deps, createEndUserCall('authorized_representative_1', `${r.rep.firstName} ${r.rep.lastName}`, repAttributes(r.rep)))
      await deps.save({ rep1_sid: sidOf(res.body, 'IT') })
      return done
    }
    case 'rep1_assign':
      await call(deps, assignCall('CustomerProfiles', need(s.customer_profile_sid, 'customer profile'), need(s.rep1_sid, 'representative')))
      return done
    case 'rep2': {
      if (!r.rep2) return done
      const res = await call(deps, createEndUserCall('authorized_representative_2', `${r.rep2.firstName} ${r.rep2.lastName}`, repAttributes(r.rep2)))
      await deps.save({ rep2_sid: sidOf(res.body, 'IT') })
      return done
    }
    case 'rep2_assign':
      if (!r.rep2) return done
      await call(deps, assignCall('CustomerProfiles', need(s.customer_profile_sid, 'customer profile'), need(s.rep2_sid, 'second representative')))
      return done
    case 'address_document': {
      const res = await call(deps, createAddressDocumentCall(need(s.address_sid, 'address'), r))
      await deps.save({ address_document_sid: sidOf(res.body, 'RD') })
      return done
    }
    case 'address_document_assign':
      await call(deps, assignCall('CustomerProfiles', need(s.customer_profile_sid, 'customer profile'), need(s.address_document_sid, 'address document')))
      return done
    case 'primary_assign': {
      const primary = deps.primaryProfileSid
      if (!primary || !SID('BU').test(primary)) throw new StepFail('Sol\'s primary customer profile is not set (TWILIO_PRIMARY_PROFILE_SID)')
      await call(deps, assignCall('CustomerProfiles', need(s.customer_profile_sid, 'customer profile'), primary))
      return done
    }
    case 'profile_evaluate': {
      const res = await call(deps, evaluateCall('CustomerProfiles', need(s.customer_profile_sid, 'customer profile')))
      const problems = evaluationProblems(res.body)
      if (problems) throw new StepFail(problems)
      return done
    }
    case 'profile_submit':
      await call(deps, submitBundleCall('CustomerProfiles', need(s.customer_profile_sid, 'customer profile')))
      return done
    case 'trust_product': {
      const res = await call(deps, createTrustProductCall(r))
      await deps.save({ trust_product_sid: sidOf(res.body, 'BU') })
      return done
    }
    case 'messaging_profile': {
      const res = await call(deps, createEndUserCall('us_a2p_messaging_profile_information', `${r.legalName} A2P profile`, { company_type: r.companyType }))
      await deps.save({ messaging_profile_sid: sidOf(res.body, 'IT') })
      return done
    }
    case 'messaging_profile_assign':
      await call(deps, assignCall('TrustProducts', need(s.trust_product_sid, 'trust product'), need(s.messaging_profile_sid, 'messaging profile')))
      return done
    case 'trust_product_profile_assign':
      await call(deps, assignCall('TrustProducts', need(s.trust_product_sid, 'trust product'), need(s.customer_profile_sid, 'customer profile')))
      return done
    case 'trust_product_evaluate': {
      const res = await call(deps, evaluateCall('TrustProducts', need(s.trust_product_sid, 'trust product')))
      const problems = evaluationProblems(res.body)
      if (problems) throw new StepFail(problems)
      return done
    }
    case 'trust_product_submit':
      await call(deps, submitBundleCall('TrustProducts', need(s.trust_product_sid, 'trust product')))
      return done
    case 'brand': {
      const profile = need(s.customer_profile_sid, 'customer profile')
      const trust = need(s.trust_product_sid, 'trust product')
      // A brand costs money: adopt one an interrupted try already made.
      const existing = list((await call(deps, listBrandsCall())).body, 'data').find((b) => b.customer_profile_bundle_sid === profile)
      const brand = existing ?? obj((await call(deps, createBrandCall(profile, trust))).body)
      await deps.save({
        brand_registration_sid: sidOf(brand, 'BN'),
        brand_status: typeof brand.status === 'string' ? brand.status.slice(0, 40) : null,
      })
      return done
    }
    case 'profile_review': {
      const res = await readGate(deps, fetchCustomerProfileCall(need(s.customer_profile_sid, 'customer profile')))
      if ('unreadable' in res) return { kind: 'unreadable', error: res.unreadable }
      const p = obj(res.body)
      const status = typeof p.status === 'string' ? p.status : ''
      if (status === 'twilio-approved') return done
      if (status === 'twilio-rejected') throw new StepFail(`Business profile rejected by Twilio: ${reviewErrors(p)}`)
      return { kind: 'wait' }
    }
    case 'brand_review': {
      const res = await readGate(deps, fetchBrandCall(need(s.brand_registration_sid, 'brand')))
      if ('unreadable' in res) return { kind: 'unreadable', error: res.unreadable }
      const b = obj(res.body)
      const status = typeof b.status === 'string' ? b.status.slice(0, 40) : null
      await deps.save({ brand_status: status, reviewed_at: new Date().toISOString() })
      const v = brandVerdict(b.status)
      if (v === 'failed') throw new StepFail(`Brand ${status}: ${reviewErrors(b)}`)
      return v === 'approved' ? done : { kind: 'wait' }
    }
    case 'messaging_service': {
      const tag = setupTag(s.id)
      let page: string | undefined
      for (let i = 0; i < 10; i++) {
        const res = await call(deps, listServicesCall('sub_key', page))
        const hit = list(res.body, 'services').find((x) => x.friendly_name === tag)
        if (hit) {
          await deps.save({ messaging_service_sid: sidOf(hit, 'MG') })
          return done
        }
        const next = obj(obj(res.body).meta).next_page_url
        if (typeof next !== 'string' || !next.startsWith('https://messaging.twilio.com/')) break
        page = next
      }
      const res = await call(deps, createServiceCall(s.id))
      await deps.save({ messaging_service_sid: sidOf(res.body, 'MG') })
      return done
    }
    case 'campaign': {
      const service = need(s.messaging_service_sid, 'messaging service')
      const brand = need(s.brand_registration_sid, 'brand')
      // A campaign costs money: adopt one an interrupted try already made.
      const existing = list((await call(deps, listCampaignsCall(service))).body, 'compliance').find((c) => typeof c.sid === 'string')
      const campaign = existing ?? obj((await call(deps, createCampaignCall(service, brand, r))).body)
      await deps.save({
        campaign_sid: sidOf(campaign, 'QE'),
        campaign_status: typeof campaign.campaign_status === 'string' ? campaign.campaign_status.slice(0, 40) : null,
      })
      return done
    }
    case 'number':
      return r.number.mode === 'buy' ? buyNumber(s, r.number.areaCode, deps) : moveNumber(s, r.number.phone, r.number.ackKey, deps)
    case 'number_to_service': {
      const service = need(s.messaging_service_sid, 'messaging service')
      const number = need(s.phone_number_sid, 'number')
      const there = await call(deps, fetchServiceNumberCall(service, number, 'sub_key'), [404])
      if (there.status !== 404) return done
      await call(deps, addNumberToServiceCall(service, number))
      return done
    }
    case 'campaign_review': {
      const res = await readGate(deps, fetchCampaignCall(need(s.messaging_service_sid, 'messaging service'), need(s.campaign_sid, 'campaign')))
      if ('unreadable' in res) return { kind: 'unreadable', error: res.unreadable }
      const c = obj(res.body)
      const status = typeof c.campaign_status === 'string' ? c.campaign_status.slice(0, 40) : null
      await deps.save({ campaign_status: status, reviewed_at: new Date().toISOString() })
      const v = campaignVerdict(c.campaign_status)
      if (v === 'failed') throw new StepFail(`Campaign ${status}: ${reviewErrors(c)}`)
      return v === 'approved' ? done : { kind: 'wait' }
    }
  }
}

/** A review read: a failed READ is not a failed review. */
async function readGate(deps: StepDeps, c: TwilioCall): Promise<HttpResult | { unreadable: string }> {
  try {
    return await call(deps, c)
  } catch (e) {
    return { unreadable: e instanceof Error ? e.message : 'no answer' }
  }
}

async function buyNumber(s: TextingSetupRow, areaCode: string, deps: StepDeps): Promise<StepOutcome> {
  const sub = need(s.subaccount_sid, 'subaccount')
  // Bought before, stopped before saving: adopt it (Sol's tag on the number).
  const mine = list((await call(deps, findNumberCall(sub, 'sub_key', { friendlyName: setupTag(s.id) }))).body, 'incoming_phone_numbers')
  let bought = mine[0]
  if (!bought) {
    const offers = list((await call(deps, searchNumbersCall(sub, areaCode))).body, 'available_phone_numbers')
    const pick = offers.find((o) => typeof o.phone_number === 'string' && obj(o.capabilities).sms !== false)
    if (!pick) throw new StepFail(`no local number with texting is available in area code ${areaCode} — pick another area code`)
    bought = obj((await call(deps, buyNumberCall(sub, String(pick.phone_number), s.id))).body)
  }
  await deps.save({ phone_number_sid: sidOf(bought, 'PN'), phone_number: String(bought.phone_number ?? '') || null, number_mode: 'buy' })
  return { kind: 'done' }
}

/**
 * Move an EXISTING number of the main account into the store's subaccount.
 * Refused when what it is attached to now differs from what the person
 * acknowledged on the review form. What it was attached to is saved BEFORE
 * anything changes.
 */
async function moveNumber(s: TextingSetupRow, phone: string, ackKey: string, deps: StepDeps): Promise<StepOutcome> {
  const sub = need(s.subaccount_sid, 'subaccount')
  // Moved before, stopped before saving: it is in the subaccount already.
  const inSub = list((await call(deps, findNumberCall(sub, 'sub_key', { phone }))).body, 'incoming_phone_numbers').find((n) => n.phone_number === phone)
  if (inSub) {
    await deps.save({ phone_number_sid: sidOf(inSub, 'PN'), phone_number: phone, number_mode: 'existing' })
    return { kind: 'done' }
  }
  const lookup = await lookupMainNumber(phone, deps.http, deps.mainSid)
  if (!lookup.found || !lookup.sid) throw new StepFail(`${phone} is not a number of the main account`)
  if (attachmentKey(lookup) !== ackKey) {
    throw new StepFail(`what ${phone} is attached to changed since the review — look it up again and confirm`)
  }
  if (!s.number_previous) await deps.save({ number_previous: previousOf(lookup) })
  if (lookup.messagingService) {
    await call(deps, removeNumberFromServiceCall(lookup.messagingService.sid, lookup.sid), [404])
  }
  const moved = obj((await call(deps, transferNumberCall(deps.mainSid, lookup.sid, sub))).body)
  if (moved.account_sid !== sub) throw new StepFail(`Twilio did not confirm ${phone} moved to the store's subaccount`)
  await deps.save({ phone_number_sid: lookup.sid, phone_number: phone, number_mode: 'existing' })
  return { kind: 'done' }
}

/** What number_previous keeps (no query strings — they may carry tokens). */
export function previousOf(l: NumberLookup): Record<string, unknown> {
  return {
    phone: l.phone,
    sid: l.sid,
    account_sid: l.accountSid,
    friendly_name: l.friendlyName,
    sms_url: l.smsUrl,
    voice_url: l.voiceUrl,
    sms_application_sid: l.smsApplicationSid,
    voice_application_sid: l.voiceApplicationSid,
    trunk_sid: l.trunkSid,
    messaging_service: l.messagingService,
    looked_up_at: new Date().toISOString(),
  }
}

/**
 * READ-ONLY: a number of the main account and what it serves now — its
 * webhooks and the main account's messaging service holding it. Uses only
 * Sol's Main key on main-account resources.
 * https://www.twilio.com/docs/phone-numbers/api/incomingphonenumber-resource (list, PhoneNumber filter)
 * https://www.twilio.com/docs/messaging/api/service-resource (list)
 * https://www.twilio.com/docs/messaging/api/phonenumber-resource (fetch: 404 = not in that service)
 */
export async function lookupMainNumber(phone: string, http: TwilioHttp, mainSid: string): Promise<NumberLookup> {
  const empty: NumberLookup = {
    found: false, phone, sid: null, accountSid: null, friendlyName: null, smsUrl: null, voiceUrl: null,
    smsApplicationSid: null, voiceApplicationSid: null, trunkSid: null, messagingService: null, servicesChecked: true,
  }
  const res = await http(findNumberCall(mainSid, 'main', { phone }))
  if (res.status < 200 || res.status >= 300) throw new StepFail(twilioErrorText(res.status, res.body))
  const n = list(res.body, 'incoming_phone_numbers').find((x) => x.phone_number === phone)
  if (!n || typeof n.sid !== 'string' || !SID('PN').test(n.sid)) return empty
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null)
  const out: NumberLookup = {
    ...empty,
    found: true,
    sid: n.sid,
    accountSid: str(n.account_sid),
    friendlyName: str(n.friendly_name),
    smsUrl: urlForRecord(n.sms_url),
    voiceUrl: urlForRecord(n.voice_url),
    smsApplicationSid: str(n.sms_application_sid),
    voiceApplicationSid: str(n.voice_application_sid),
    trunkSid: str(n.trunk_sid),
  }
  // Which of the main account's messaging services holds it (at most 10 pages of 50).
  let page: string | undefined
  for (let i = 0; i < 10; i++) {
    const sv = await http(listServicesCall('main', page))
    if (sv.status < 200 || sv.status >= 300) {
      out.servicesChecked = false
      return out
    }
    for (const svc of list(sv.body, 'services')) {
      if (typeof svc.sid !== 'string' || !SID('MG').test(svc.sid)) continue
      const there = await http(fetchServiceNumberCall(svc.sid, n.sid, 'main'))
      if (there.status >= 200 && there.status < 300) {
        out.messagingService = { sid: svc.sid, name: str(svc.friendly_name) ?? svc.sid }
        return out
      }
      if (there.status !== 404) out.servicesChecked = false
    }
    const next = obj(obj(sv.body).meta).next_page_url
    if (typeof next !== 'string' || !next.startsWith('https://messaging.twilio.com/')) return out
    page = next
  }
  out.servicesChecked = false
  return out
}

// ── The MARKETING registration (patches/0310; marketing.ts) ──────────────

export type MarketingDeps = StepDeps & {
  /** Sol's inbound route for this store (/api/twilio/inbound/<tenant>): the marketing service's incoming texts. */
  inboundUrl: string
}

/** One marketing step. `setup` = the row read just now; only its SIDs are acted on. */
export async function executeMarketingStep(
  step: MarketingStep,
  setup: TextingSetupRow,
  main: TextingReview,
  review: MarketingReview,
  deps: MarketingDeps,
): Promise<StepOutcome> {
  try {
    return await runMarketing(step, setup, main, review, deps)
  } catch (e) {
    if (e instanceof StepFail) return { kind: 'failed', error: e.message }
    return { kind: 'failed', error: e instanceof Error ? e.message.slice(0, 300) : 'error' }
  }
}

async function runMarketing(step: MarketingStep, s: TextingSetupRow, main: TextingReview, m: MarketingReview, deps: MarketingDeps): Promise<StepOutcome> {
  const done: StepOutcome = { kind: 'done' }
  const numberTag = setupTag(`marketing ${s.id}`)
  switch (step) {
    case 'mkt_service': {
      // Made before, stopped before saving: adopt it (Sol's tag).
      const tag = marketingTag(s.id)
      let page: string | undefined
      for (let i = 0; i < 10; i++) {
        const res = await call(deps, listServicesCall('sub_key', page))
        const hit = list(res.body, 'services').find((x) => x.friendly_name === tag)
        if (hit) {
          await deps.save({ marketing_service_sid: sidOf(hit, 'MG') })
          return done
        }
        const next = obj(obj(res.body).meta).next_page_url
        if (typeof next !== 'string' || !next.startsWith('https://messaging.twilio.com/')) break
        page = next
      }
      const res = await call(deps, createMarketingServiceCall(s.id, deps.inboundUrl))
      await deps.save({ marketing_service_sid: sidOf(res.body, 'MG') })
      return done
    }
    case 'mkt_campaign': {
      const service = need(s.marketing_service_sid, 'marketing messaging service')
      const brand = need(s.brand_registration_sid, 'brand')
      // A campaign costs money: adopt one an interrupted try already made —
      // never one the carriers rejected (a resubmit deleted it; patches/0321).
      // Judged by its STATUS, never its SID: Twilio gives the new campaign on
      // the same service the SAME QE… SID as the deleted one (live, 2026-12-18).
      const listed = list((await call(deps, listCampaignsCall(service))).body, 'compliance')
      const existing = listed.find((c) => typeof c.sid === 'string' && campaignVerdict(c.campaign_status) !== 'failed')
      // Twilio removes a deleted campaign a little later: until it is gone the
      // service refuses a new one (20409). Wait — the hourly job (or Continue) tries again.
      const stillRemoving = 'Twilio is still removing the rejected campaign. Sol tries again within the hour, or press Continue in a minute.'
      if (!existing && listed.some((c) => typeof c.sid === 'string')) return { kind: 'unreadable', error: stillRemoving }
      let campaign = existing
      if (!campaign) {
        const made = await deps.http(createMarketingCampaignCall(service, brand, main, m))
        if (made.status === 409 || obj(made.body).code === 20409) return { kind: 'unreadable', error: stillRemoving }
        if (made.status < 200 || made.status >= 300) throw new StepFail(twilioErrorText(made.status, made.body))
        campaign = obj(made.body)
      }
      await deps.save({
        marketing_campaign_sid: sidOf(campaign, 'QE'),
        marketing_campaign_status: typeof campaign.campaign_status === 'string' ? campaign.campaign_status.slice(0, 40) : null,
      })
      return done
    }
    case 'mkt_number': {
      const sub = need(s.subaccount_sid, 'subaccount')
      const mine = list((await call(deps, findNumberCall(sub, 'sub_key', { friendlyName: numberTag }))).body, 'incoming_phone_numbers')
      let bought = mine[0]
      if (!bought) {
        const offers = list((await call(deps, searchNumbersCall(sub, m.areaCode))).body, 'available_phone_numbers')
        const pick = offers.find((o) => typeof o.phone_number === 'string' && obj(o.capabilities).sms !== false)
        if (!pick) throw new StepFail(`no local number with texting is available in area code ${m.areaCode} — pick another area code`)
        bought = obj((await call(deps, buyNumberCall(sub, String(pick.phone_number), `marketing ${s.id}`))).body)
      }
      await deps.save({ marketing_number_sid: sidOf(bought, 'PN'), marketing_number: String(bought.phone_number ?? '') || null })
      return done
    }
    case 'mkt_number_to_service': {
      const service = need(s.marketing_service_sid, 'marketing messaging service')
      const number = need(s.marketing_number_sid, 'marketing number')
      const there = await call(deps, fetchServiceNumberCall(service, number, 'sub_key'), [404])
      if (there.status !== 404) return done
      await call(deps, addNumberToServiceCall(service, number))
      return done
    }
    case 'mkt_campaign_review': {
      const res = await readGate(deps, fetchCampaignCall(need(s.marketing_service_sid, 'marketing messaging service'), need(s.marketing_campaign_sid, 'marketing campaign')))
      if ('unreadable' in res) return { kind: 'unreadable', error: res.unreadable }
      const c = obj(res.body)
      const status = typeof c.campaign_status === 'string' ? c.campaign_status.slice(0, 40) : null
      await deps.save({ marketing_campaign_status: status, marketing_reviewed_at: new Date().toISOString() })
      const v = campaignVerdict(c.campaign_status)
      if (v === 'failed') throw new StepFail(`Marketing campaign ${status}: ${reviewErrors(c)}`)
      return v === 'approved' ? done : { kind: 'wait' }
    }
  }
}

export { StepFail }
