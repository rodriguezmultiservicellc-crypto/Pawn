/**
 * "Set up texting" — the rules (pure, tested). Sol registers ONE store as its
 * own business under Sol (ISV) in RMS's Twilio account: a subaccount, a
 * secondary customer profile, an A2P trust product, a brand, a Messaging
 * Service, a campaign and a number (plan
 * docs/superpowers/plans/2026-12-17-sol-texting-isv.md, steps 2-3; patches/0301).
 *
 * What lives here: the step list and `nextStep` (resumable — a step in
 * `steps_done` is never run again), the review form and its validation
 * (`parseReview`), the Twilio request bodies built from the frozen review, and
 * small readers of Twilio's answers. The calls themselves are run by
 * onboarding-run.ts (one step per call) through onboarding-server.ts.
 *
 * Every endpoint, parameter and value was checked against Twilio's docs on
 * 2026-12-17; the doc URL sits above each builder. Main docs:
 *  - https://www.twilio.com/docs/messaging/compliance/a2p-10dlc/onboarding-isv-api
 *  - https://www.twilio.com/docs/messaging/compliance/a2p-10dlc/onboarding-isv
 *  - https://www.twilio.com/docs/messaging/compliance/a2p-10dlc/collect-business-info
 */

export const API_2010 = 'https://api.twilio.com/2010-04-01'
export const TRUSTHUB = 'https://trusthub.twilio.com/v1'
export const MESSAGING = 'https://messaging.twilio.com/v1'

/**
 * Policy SIDs given by Twilio's ISV API guide
 * (https://www.twilio.com/docs/messaging/compliance/a2p-10dlc/onboarding-isv-api):
 * the Secondary Customer Profile policy (steps 1.1 + 1.10) and the A2P
 * messaging profile / TrustProduct policy (steps 2.1 + 2.5). Fixed values of
 * Twilio's, the same for every ISV.
 */
export const SECONDARY_PROFILE_POLICY_SID = 'RNdfbf3fae0e1107f8aded0e7cead80bf5'
export const A2P_TRUST_PRODUCT_POLICY_SID = 'RNb0d4771c2c98518d916a3d4cd70a8f8b'

// ── Steps ────────────────────────────────────────────────────────────────

export const STEPS = [
  // The store's own Twilio account, under RMS's (Sol's Main key).
  'subaccount',
  // A Standard API key INSIDE the subaccount: Twilio's subdomain APIs
  // (TrustHub, Messaging) must be called with the subaccount's own credentials.
  'api_key',
  'address',
  // Secondary customer profile (TrustHub).
  'customer_profile',
  'business_info',
  'business_info_assign',
  'rep1',
  'rep1_assign',
  'rep2',
  'rep2_assign',
  'address_document',
  'address_document_assign',
  'primary_assign',
  'profile_evaluate',
  'profile_submit',
  // Twilio reviews the business profile (seen 2026-12-17: the A2P messaging
  // profile's evaluation fails "Secondary Customer Profile Bundle Proof" while
  // it is still pending). Waits like the brand / campaign reviews.
  'profile_review',
  // A2P messaging profile (TrustProduct).
  'trust_product',
  'messaging_profile',
  'messaging_profile_assign',
  'trust_product_profile_assign',
  'trust_product_evaluate',
  'trust_product_submit',
  // Brand (costs money; carriers review it — days).
  'brand',
  'brand_review',
  // Only once the brand is APPROVED (Twilio: "Do not continue … until the
  // BrandRegistration's status is APPROVED").
  'messaging_service',
  'campaign',
  'number',
  'number_to_service',
  'campaign_review',
] as const

export type StepKey = (typeof STEPS)[number]

/** Steps that only READ Twilio's review status and wait for it. */
export const GATE_STEPS: ReadonlySet<StepKey> = new Set<StepKey>(['profile_review', 'brand_review', 'campaign_review'])

/** The groups the card shows (one line each). */
export const STEP_GROUPS: ReadonlyArray<{ key: string; steps: StepKey[] }> = [
  { key: 'account', steps: ['subaccount', 'api_key', 'address'] },
  {
    key: 'profile',
    steps: [
      'customer_profile', 'business_info', 'business_info_assign', 'rep1', 'rep1_assign', 'rep2', 'rep2_assign',
      'address_document', 'address_document_assign', 'primary_assign', 'profile_evaluate', 'profile_submit',
      'profile_review',
    ],
  },
  {
    key: 'trust',
    steps: [
      'trust_product', 'messaging_profile', 'messaging_profile_assign', 'trust_product_profile_assign',
      'trust_product_evaluate', 'trust_product_submit',
    ],
  },
  { key: 'brand', steps: ['brand', 'brand_review'] },
  { key: 'service', steps: ['messaging_service', 'campaign'] },
  { key: 'number', steps: ['number', 'number_to_service'] },
  { key: 'campaign', steps: ['campaign_review'] },
]

/** A step that does not apply to this review (a second representative not given). */
export function stepSkipped(step: StepKey, review: Pick<TextingReview, 'rep2'> | null): boolean {
  return (step === 'rep2' || step === 'rep2_assign') && !review?.rep2
}

/**
 * The next step to run, or null when every step is done. A done step is
 * never repeated; a skipped one is passed over. Steps run strictly in order:
 * a step after one not yet done is never offered.
 */
export function nextStep(setup: { steps_done: readonly string[]; review: TextingReview | null }): StepKey | null {
  const done = new Set(setup.steps_done)
  for (const s of STEPS) {
    if (done.has(s) || stepSkipped(s, setup.review)) continue
    return s
  }
  return null
}

/**
 * The steps that make the store's business (secondary customer) profile. When
 * Twilio refuses to make it through the API (seen 2026-12-17: "Secondary
 * Customer Profile for direct_customer can only be created through Twilio
 * console" — RMS's primary is a direct customer), the profile is made by hand
 * in the store's subaccount and ADOPTED: these steps are then done.
 */
export const PROFILE_STEPS: readonly StepKey[] = STEPS.slice(STEPS.indexOf('customer_profile'), STEPS.indexOf('profile_submit') + 1)

/** A profile that may be adopted: submitted or approved, never a draft. */
export const ADOPTABLE_PROFILE_STATUSES: ReadonlySet<string> = new Set(['pending-review', 'in-review', 'twilio-approved'])

export type AdoptRefusal = 'bad_sid' | 'not_found' | 'not_secondary' | 'not_submitted' | 'not_now'

/** May this setup adopt a profile now? Only while the profile steps are next and none was made by the API. */
export function canAdoptProfile(setup: { steps_done: readonly string[]; review: TextingReview | null; customer_profile_sid: string | null }): boolean {
  const next = nextStep(setup)
  return !setup.customer_profile_sid && next !== null && PROFILE_STEPS.includes(next)
}

/** Checks Twilio's answer for the profile to adopt (read with the SUBACCOUNT's key — so it is the subaccount's). */
export function adoptableProfile(sid: string, body: unknown): { ok: true; status: string } | { ok: false; error: AdoptRefusal } {
  const b = (body && typeof body === 'object' ? body : {}) as { sid?: unknown; policy_sid?: unknown; status?: unknown }
  if (b.sid !== sid) return { ok: false, error: 'not_found' }
  if (b.policy_sid !== SECONDARY_PROFILE_POLICY_SID) return { ok: false, error: 'not_secondary' }
  if (typeof b.status !== 'string' || !ADOPTABLE_PROFILE_STATUSES.has(b.status)) return { ok: false, error: 'not_submitted' }
  return { ok: true, status: b.status }
}

/** steps_done after adopting: every profile step added once, order kept. */
export function stepsAfterAdopt(stepsDone: readonly string[]): string[] {
  const out = [...stepsDone]
  for (const s of PROFILE_STEPS) if (!out.includes(s)) out.push(s)
  return out
}

// https://www.twilio.com/docs/trust-hub/trusthub-rest-api/customer-profiles — GET one profile.
export function fetchCustomerProfileCall(profileSid: string): TwilioCall {
  return { method: 'GET', url: `${TRUSTHUB}/CustomerProfiles/${profileSid}`, auth: 'sub_key' }
}

export function groupState(
  group: { steps: StepKey[] },
  setup: { steps_done: readonly string[]; review: TextingReview | null },
): 'done' | 'current' | 'todo' {
  const next = nextStep(setup)
  const live = group.steps.filter((s) => !stepSkipped(s, setup.review))
  if (live.every((s) => setup.steps_done.includes(s))) return 'done'
  return next && live.includes(next) ? 'current' : 'todo'
}

// ── Review form ──────────────────────────────────────────────────────────

/** collect-business-info: business_type values (no sole proprietor — a Standard brand needs an EIN). */
export const BUSINESS_TYPES = ['Limited Liability Corporation', 'Corporation', 'Partnership', 'Co-operative', 'Non-profit Corporation'] as const
/** collect-business-info: business_industry (the two that fit a store). */
export const INDUSTRIES = ['JEWELRY', 'RETAIL'] as const
/** collect-business-info: authorized_representative job_position values. */
export const JOB_POSITIONS = ['Director', 'GM', 'VP', 'CEO', 'CFO', 'General Counsel', 'Other'] as const
/** collect-business-info: us_a2p_messaging_profile_information company_type (public needs stock data — not offered). */
export const COMPANY_TYPES = ['private', 'non-profit'] as const
/** usapptopersonusecase-resource: the codes that fit a store's reminders. */
export const USE_CASES = ['ACCOUNT_NOTIFICATION', 'CUSTOMER_CARE', 'MIXED'] as const

export const US_STATES = [
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME',
  'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'PR',
  'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY',
] as const

export type Rep = {
  firstName: string
  lastName: string
  title: string
  jobPosition: (typeof JOB_POSITIONS)[number]
  email: string
  phone: string
}

export type NumberChoice =
  | { mode: 'buy'; areaCode: string }
  | {
      mode: 'existing'
      phone: string
      /** attachmentKey() of the lookup the person saw and acknowledged ('' = nothing attached). */
      ackKey: string
    }

export type TextingReview = {
  storeName: string
  legalName: string
  ein: string
  businessType: (typeof BUSINESS_TYPES)[number]
  industry: (typeof INDUSTRIES)[number]
  companyType: (typeof COMPANY_TYPES)[number]
  street: string
  street2: string
  city: string
  state: string
  zip: string
  website: string
  rep: Rep
  rep2: Rep | null
  /** Sol's own email for Twilio's status notices (the guide: the ISV's, not the customer's). */
  notifyEmail: string
  useCase: (typeof USE_CASES)[number]
  description: string
  messageFlow: string
  samples: string[]
  privacyPolicyUrl: string
  termsUrl: string
  number: NumberChoice
}

const EMAIL = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/
const E164 = /^\+[1-9][0-9]{7,14}$/
const US_E164 = /^\+1[2-9][0-9]{9}$/
const OPT_OUT = /\bstop\b|opt[\s-]?out|unsubscribe|\bparar\b/i

/** "12-3456789" from 9 digits typed any way; null when not 9 digits. */
export function normalizeEin(raw: string): string | null {
  const digits = raw.replace(/[\s-]/g, '')
  if (!/^[0-9]{9}$/.test(digits)) return null
  return `${digits.slice(0, 2)}-${digits.slice(2)}`
}

export function einLast4(ein: string): string {
  return ein.replace(/\D/g, '').slice(-4)
}

/** A US phone typed any way as E.164 (+1…), else the trimmed input. */
export function toE164(raw: string): string {
  const t = raw.trim()
  const digits = t.replace(/\D/g, '')
  if (t.startsWith('+')) return `+${digits}`
  if (digits.length === 10) return `+1${digits}`
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`
  return t
}

function httpsUrl(raw: string): boolean {
  try {
    const u = new URL(raw)
    return u.protocol === 'https:' && u.hostname.includes('.') && !u.username && !u.password
  } catch {
    return false
  }
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : ''
}

function oneOf<T extends string>(list: readonly T[], v: unknown): T | null {
  return typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : null
}

function parseRep(raw: unknown, prefix: string, errors: Record<string, string>): Rep | null {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const rep = {
    firstName: str(r.firstName),
    lastName: str(r.lastName),
    title: str(r.title),
    jobPosition: oneOf(JOB_POSITIONS, r.jobPosition),
    email: str(r.email).toLowerCase(),
    phone: toE164(str(r.phone)),
  }
  if (rep.firstName.length < 1 || rep.firstName.length > 60) errors[`${prefix}.firstName`] = 'required'
  if (rep.lastName.length < 1 || rep.lastName.length > 60) errors[`${prefix}.lastName`] = 'required'
  if (rep.title.length < 1 || rep.title.length > 60) errors[`${prefix}.title`] = 'required'
  if (!rep.jobPosition) errors[`${prefix}.jobPosition`] = 'required'
  if (!EMAIL.test(rep.email) || rep.email.length > 200) errors[`${prefix}.email`] = 'email'
  if (!E164.test(rep.phone)) errors[`${prefix}.phone`] = 'phone'
  return rep.jobPosition ? ({ ...rep, jobPosition: rep.jobPosition } as Rep) : null
}

function repIsBlank(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return true
  return ['firstName', 'lastName', 'title', 'email', 'phone'].every((k) => !str((raw as Record<string, unknown>)[k]))
}

export type ParsedReview = { ok: true; review: TextingReview } | { ok: false; errors: Record<string, string> }

/**
 * The review form, checked. `errors` keys are field paths ('rep.email',
 * 'samples.1', 'number.phone'); values are short codes the screen translates.
 */
export function parseReview(input: unknown): ParsedReview {
  const r = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const errors: Record<string, string> = {}

  const storeName = str(r.storeName)
  if (storeName.length < 2 || storeName.length > 100) errors.storeName = 'required'
  const legalName = str(r.legalName)
  if (legalName.length < 2 || legalName.length > 255) errors.legalName = 'required'
  const ein = normalizeEin(str(r.ein))
  if (!ein) errors.ein = 'ein'
  const businessType = oneOf(BUSINESS_TYPES, r.businessType)
  if (!businessType) errors.businessType = 'required'
  const industry = oneOf(INDUSTRIES, r.industry)
  if (!industry) errors.industry = 'required'
  const companyType = oneOf(COMPANY_TYPES, r.companyType)
  if (!companyType) errors.companyType = 'required'

  const street = str(r.street)
  if (street.length < 3 || street.length > 100) errors.street = 'required'
  const street2 = str(r.street2)
  if (street2.length > 100) errors.street2 = 'too_long'
  const city = str(r.city)
  if (city.length < 2 || city.length > 60) errors.city = 'required'
  const state = str(r.state).toUpperCase()
  if (!(US_STATES as readonly string[]).includes(state)) errors.state = 'state'
  const zip = str(r.zip)
  if (!/^[0-9]{5}(-[0-9]{4})?$/.test(zip)) errors.zip = 'zip'
  const website = str(r.website)
  if (!httpsUrl(website)) errors.website = 'https'

  const rep = parseRep(r.rep, 'rep', errors)
  const rep2 = repIsBlank(r.rep2) ? null : parseRep(r.rep2, 'rep2', errors)

  const notifyEmail = str(r.notifyEmail).toLowerCase()
  if (!EMAIL.test(notifyEmail)) errors.notifyEmail = 'email'

  const useCase = oneOf(USE_CASES, r.useCase)
  if (!useCase) errors.useCase = 'required'
  // usapptoperson-resource: Description 40-4096, MessageFlow 40-2048.
  const description = str(r.description)
  if (description.length < 40 || description.length > 4096) errors.description = 'length_40_4096'
  const messageFlow = str(r.messageFlow)
  if (messageFlow.length < 40 || messageFlow.length > 2048) errors.messageFlow = 'length_40_2048'

  // usapptoperson-resource: MessageSamples 2-5, each 20-1024. The guide: name
  // the sender in every message, and opt-out language.
  const rawSamples = Array.isArray(r.samples) ? r.samples.map(str).filter((s) => s.length > 0) : []
  if (rawSamples.length < 2 || rawSamples.length > 5) errors.samples = 'count'
  rawSamples.forEach((s, i) => {
    if (s.length < 20 || s.length > 1024) errors[`samples.${i}`] = 'length_20_1024'
    else if (storeName && !s.toLowerCase().includes(storeName.toLowerCase())) errors[`samples.${i}`] = 'store_name'
  })
  if (rawSamples.length >= 2 && !rawSamples.some((s) => OPT_OUT.test(s))) errors.samples = 'opt_out'

  // The ISV guide (step 5.3): omitting these "will result in campaign rejection".
  const privacyPolicyUrl = str(r.privacyPolicyUrl)
  if (!httpsUrl(privacyPolicyUrl)) errors.privacyPolicyUrl = 'https'
  const termsUrl = str(r.termsUrl)
  if (!httpsUrl(termsUrl)) errors.termsUrl = 'https'

  const n = (r.number && typeof r.number === 'object' ? r.number : {}) as Record<string, unknown>
  let number: NumberChoice | null = null
  if (n.mode === 'buy') {
    const areaCode = str(n.areaCode)
    if (!/^[2-9][0-9]{2}$/.test(areaCode)) errors['number.areaCode'] = 'area_code'
    number = { mode: 'buy', areaCode }
  } else if (n.mode === 'existing') {
    const phone = toE164(str(n.phone))
    if (!US_E164.test(phone)) errors['number.phone'] = 'phone'
    number = { mode: 'existing', phone, ackKey: typeof n.ackKey === 'string' ? n.ackKey : '' }
  } else {
    errors['number.mode'] = 'required'
  }

  if (Object.keys(errors).length > 0 || !ein || !businessType || !industry || !companyType || !rep || !useCase || !number) {
    return { ok: false, errors }
  }
  return {
    ok: true,
    review: {
      storeName, legalName, ein, businessType, industry, companyType,
      street, street2, city, state, zip, website,
      rep, rep2, notifyEmail, useCase, description, messageFlow,
      samples: rawSamples, privacyPolicyUrl, termsUrl, number,
    },
  }
}

/**
 * A saved review read back (draft or frozen) — the same checks, so a row
 * edited by hand never feeds a request. null when it does not pass.
 */
export function reviewFromJson(raw: unknown): TextingReview | null {
  const p = parseReview(raw)
  return p.ok ? p.review : null
}

// ── Sample messages from the store's own templates ──────────────────────

/**
 * A reminder template made into a campaign sample: {{shop_name}} /
 * {{shop_phone}} filled, every other variable written as [variable] (the
 * guide: template values in brackets).
 */
export function sampleFromTemplate(body: string, vars: { shopName: string; shopPhone: string }): string {
  return body
    .replace(/\{\{\s*shop_name\s*\}\}/g, vars.shopName)
    .replace(/\{\{\s*shop_phone\s*\}\}/g, vars.shopPhone || '[phone]')
    .replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (_m, v: string) => `[${v}]`)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1024)
}

/** Samples prefilled for the form: names the store, and the first one says how to stop. */
export function prefillSamples(bodies: string[], vars: { shopName: string; shopPhone: string }): string[] {
  const out = bodies
    .map((b) => sampleFromTemplate(b, vars))
    .filter((s) => s.length >= 20)
    .map((s) => (s.toLowerCase().includes(vars.shopName.toLowerCase()) ? s : `${vars.shopName}: ${s}`))
    .slice(0, 3)
  if (out.length > 0 && !out.some((s) => OPT_OUT.test(s))) out[0] = `${out[0]} Reply STOP to opt out.`.slice(0, 1024)
  return out
}

/**
 * Starting words for the campaign's Description / MessageFlow. English on
 * purpose: they go to Twilio and the carriers' reviewers, not to a screen.
 * The superadmin edits them on the review form.
 */
export function defaultDescription(storeName: string): string {
  return `${storeName} texts its own customers about their business with the store: pawn loan due-date reminders, repair ready-for-pickup notices, layaway payment reminders, and answers to questions they asked. No marketing.`
}
export function defaultMessageFlow(storeName: string): string {
  return `Customers give their mobile number in person at ${storeName}'s counter when they open a pawn loan, repair ticket or layaway. The clerk asks whether they agree to receive text messages about it and records the answer in the store's system; only customers who said yes are texted. Every message names ${storeName}; customers can reply STOP at any time to opt out and HELP for help.`
}

export function hasEmbeddedLinks(samples: string[]): boolean {
  return samples.some((s) => /https?:\/\/|www\.|\[[a-z_]*link[a-z_]*\]/i.test(s))
}

export function hasEmbeddedPhone(samples: string[]): boolean {
  return samples.some((s) => /\(?[2-9][0-9]{2}\)?[\s.-]?[0-9]{3}[\s.-]?[0-9]{4}|\[[a-z_]*phone[a-z_]*\]/i.test(s))
}

// ── Twilio requests built from the review ────────────────────────────────

/** Which credentials a call runs under. */
export type CallAuth =
  /** Sol's Main API key on RMS's (main) account — main-account resources only. */
  | 'main'
  /**
   * RMS's account SID + Sol's SECONDARY auth token (TWILIO_AUTH_TOKEN_SECONDARY;
   * Eddy, 2026-12-17) — ONLY to create / find a store's subaccount: Twilio
   * returns the new subaccount's auth token only to an auth-token request, not
   * to an API key. The fence allows it on /2010-04-01/Accounts.json alone.
   */
  | 'main_token'
  /** The subaccount's own SID + auth token — only to make its API key. */
  | 'sub_token'
  /** The Standard API key Sol made inside the subaccount. */
  | 'sub_key'

export type TwilioCall = {
  method: 'GET' | 'POST' | 'DELETE'
  url: string
  auth: CallAuth
  form?: URLSearchParams
}

function form(entries: Array<[string, string]>): URLSearchParams {
  const f = new URLSearchParams()
  for (const [k, v] of entries) f.append(k, v)
  return f
}

/** The FriendlyName Sol gives what it makes for one setup (≤ 64; how a retry finds it again). */
export function setupTag(setupId: string): string {
  return `Sol texting ${setupId}`
}

// https://www.twilio.com/docs/iam/api/account — create / list subaccounts.
// Made with RMS's SID + Sol's SECONDARY auth token ('main_token'): with a Main
// API key Twilio creates the subaccount but leaves its auth_token out of the
// answer (seen live 2026-12-17), and Sol needs it once to make the
// subaccount's own key.
export function createSubaccountCall(setupId: string): TwilioCall {
  return { method: 'POST', url: `${API_2010}/Accounts.json`, auth: 'main_token', form: form([['FriendlyName', setupTag(setupId)]]) }
}
// GET /2010-04-01/Accounts/{Sub}.json with the secondary token: a subaccount
// found in the LIST comes without its auth_token; read alone, it carries it.
export function fetchSubaccountCall(subSid: string): TwilioCall {
  return { method: 'GET', url: `${API_2010}/Accounts/${subSid}.json`, auth: 'main_token' }
}
export function findSubaccountCall(setupId: string): TwilioCall {
  return { method: 'GET', url: `${API_2010}/Accounts.json?FriendlyName=${encodeURIComponent(setupTag(setupId))}`, auth: 'main_token' }
}

// https://www.twilio.com/docs/iam/api-keys/key-resource-v2010 — POST
// /2010-04-01/Accounts/{AccountSid}/Keys.json, FriendlyName; the answer holds
// sid (SK…) + secret, shown once. Run with the subaccount's own SID + token.
export function createApiKeyCall(subSid: string): TwilioCall {
  return { method: 'POST', url: `${API_2010}/Accounts/${subSid}/Keys.json`, auth: 'sub_token', form: form([['FriendlyName', 'Sol Jewelry Suite']]) }
}

// https://www.twilio.com/docs/usage/api/address — CustomerName, Street,
// City, Region, PostalCode, IsoCountry required; StreetSecondary optional.
export function createAddressCall(subSid: string, r: TextingReview): TwilioCall {
  const entries: Array<[string, string]> = [
    ['CustomerName', r.legalName],
    ['Street', r.street],
    ['City', r.city],
    ['Region', r.state],
    ['PostalCode', r.zip],
    ['IsoCountry', 'US'],
    ['FriendlyName', r.storeName.slice(0, 64)],
  ]
  if (r.street2) entries.push(['StreetSecondary', r.street2])
  return { method: 'POST', url: `${API_2010}/Accounts/${subSid}/Addresses.json`, auth: 'sub_key', form: form(entries) }
}

// onboarding-isv-api step 1.1 / https://www.twilio.com/docs/trust-hub/trusthub-rest-api/customer-profiles
export function createCustomerProfileCall(r: TextingReview): TwilioCall {
  return {
    method: 'POST',
    url: `${TRUSTHUB}/CustomerProfiles`,
    auth: 'sub_key',
    form: form([
      ['PolicySid', SECONDARY_PROFILE_POLICY_SID],
      ['FriendlyName', r.legalName.slice(0, 64)],
      ['Email', r.notifyEmail],
    ]),
  }
}

/** collect-business-info: customer_profile_business_information attributes. */
export function businessInfoAttributes(r: TextingReview): Record<string, string> {
  return {
    business_name: r.legalName,
    business_identity: 'direct_customer',
    business_type: r.businessType,
    business_industry: r.industry,
    business_registration_identifier: 'EIN',
    business_registration_number: r.ein,
    business_regions_of_operation: 'USA_AND_CANADA',
    website_url: r.website,
  }
}

/** collect-business-info: authorized_representative_N attributes. */
export function repAttributes(rep: Rep): Record<string, string> {
  return {
    first_name: rep.firstName,
    last_name: rep.lastName,
    email: rep.email,
    phone_number: rep.phone,
    business_title: rep.title,
    job_position: rep.jobPosition,
  }
}

// onboarding-isv-api steps 1.2 / 1.4 / 2.2 — https://www.twilio.com/docs/trust-hub/trusthub-rest-api/end-users
export function createEndUserCall(type: string, friendlyName: string, attributes: Record<string, string>): TwilioCall {
  return {
    method: 'POST',
    url: `${TRUSTHUB}/EndUsers`,
    auth: 'sub_key',
    form: form([
      ['Type', type],
      ['FriendlyName', friendlyName.slice(0, 64)],
      ['Attributes', JSON.stringify(attributes)],
    ]),
  }
}

// onboarding-isv-api step 1.7 — https://www.twilio.com/docs/trust-hub/trusthub-rest-api/supporting-documents
export function createAddressDocumentCall(addressSid: string, r: TextingReview): TwilioCall {
  return {
    method: 'POST',
    url: `${TRUSTHUB}/SupportingDocuments`,
    auth: 'sub_key',
    form: form([
      ['Type', 'customer_profile_address'],
      ['FriendlyName', `${r.storeName} address`.slice(0, 64)],
      ['Attributes', JSON.stringify({ address_sids: addressSid })],
    ]),
  }
}

// onboarding-isv-api steps 1.3 / 1.5 / 1.8 / 1.9 / 2.3 / 2.4 —
// https://www.twilio.com/docs/trust-hub/trusthub-rest-api/customer-profile-entity-assignments
// https://www.twilio.com/docs/trust-hub/trusthub-rest-api/trust-product-entity-assignments
export function assignCall(bundle: 'CustomerProfiles' | 'TrustProducts', bundleSid: string, objectSid: string): TwilioCall {
  return { method: 'POST', url: `${TRUSTHUB}/${bundle}/${bundleSid}/EntityAssignments`, auth: 'sub_key', form: form([['ObjectSid', objectSid]]) }
}

// onboarding-isv-api steps 1.10 / 2.5 —
// https://www.twilio.com/docs/trust-hub/trusthub-rest-api/customer-profile-evaluations
export function evaluateCall(bundle: 'CustomerProfiles' | 'TrustProducts', bundleSid: string): TwilioCall {
  const policy = bundle === 'CustomerProfiles' ? SECONDARY_PROFILE_POLICY_SID : A2P_TRUST_PRODUCT_POLICY_SID
  return { method: 'POST', url: `${TRUSTHUB}/${bundle}/${bundleSid}/Evaluations`, auth: 'sub_key', form: form([['PolicySid', policy]]) }
}

// onboarding-isv-api steps 1.11 / 2.6: Status=pending-review (the guide's
// prose says pending_review, its samples and the resource's enum say
// pending-review — the enum wins).
export function submitBundleCall(bundle: 'CustomerProfiles' | 'TrustProducts', bundleSid: string): TwilioCall {
  return { method: 'POST', url: `${TRUSTHUB}/${bundle}/${bundleSid}`, auth: 'sub_key', form: form([['Status', 'pending-review']]) }
}

// onboarding-isv-api step 2.1 — https://www.twilio.com/docs/trust-hub/trusthub-rest-api/trust-products
export function createTrustProductCall(r: TextingReview): TwilioCall {
  return {
    method: 'POST',
    url: `${TRUSTHUB}/TrustProducts`,
    auth: 'sub_key',
    form: form([
      ['PolicySid', A2P_TRUST_PRODUCT_POLICY_SID],
      ['FriendlyName', `${r.legalName} A2P`.slice(0, 64)],
      ['Email', r.notifyEmail],
    ]),
  }
}

// https://www.twilio.com/docs/messaging/api/brand-registration-resource —
// CustomerProfileBundleSid + A2PProfileBundleSid required; BrandType STANDARD.
// "This API request incurs fees."
export function createBrandCall(customerProfileSid: string, trustProductSid: string): TwilioCall {
  return {
    method: 'POST',
    url: `${MESSAGING}/a2p/BrandRegistrations`,
    auth: 'sub_key',
    form: form([
      ['CustomerProfileBundleSid', customerProfileSid],
      ['A2PProfileBundleSid', trustProductSid],
      ['BrandType', 'STANDARD'],
    ]),
  }
}
export function listBrandsCall(): TwilioCall {
  return { method: 'GET', url: `${MESSAGING}/a2p/BrandRegistrations?PageSize=50`, auth: 'sub_key' }
}
export function fetchBrandCall(brandSid: string): TwilioCall {
  return { method: 'GET', url: `${MESSAGING}/a2p/BrandRegistrations/${brandSid}`, auth: 'sub_key' }
}

// https://www.twilio.com/docs/messaging/api/service-resource — FriendlyName
// required (≤ 64). Inbound is left as Twilio's default here: switching the
// store's inbox to this number is plan step 5, not this one.
export function createServiceCall(setupId: string): TwilioCall {
  return { method: 'POST', url: `${MESSAGING}/Services`, auth: 'sub_key', form: form([['FriendlyName', setupTag(setupId)]]) }
}
export function listServicesCall(auth: CallAuth, pageUrl?: string): TwilioCall {
  return { method: 'GET', url: pageUrl ?? `${MESSAGING}/Services?PageSize=50`, auth }
}

// https://www.twilio.com/docs/messaging/api/usapptoperson-resource
// MessageSamples is sent once per sample. PrivacyPolicyUrl / TermsAndConditionsUrl:
// the ISV guide step 5.3, "omitting them will result in campaign rejection".
export function createCampaignCall(serviceSid: string, brandSid: string, r: TextingReview): TwilioCall {
  const entries: Array<[string, string]> = [
    ['BrandRegistrationSid', brandSid],
    ['Description', r.description],
    ['MessageFlow', r.messageFlow],
    ['UsAppToPersonUsecase', r.useCase],
    ['HasEmbeddedLinks', String(hasEmbeddedLinks(r.samples))],
    ['HasEmbeddedPhone', String(hasEmbeddedPhone(r.samples))],
    ['PrivacyPolicyUrl', r.privacyPolicyUrl],
    ['TermsAndConditionsUrl', r.termsUrl],
  ]
  for (const s of r.samples) entries.push(['MessageSamples', s])
  return { method: 'POST', url: `${MESSAGING}/Services/${serviceSid}/Compliance/Usa2p`, auth: 'sub_key', form: form(entries) }
}
export function listCampaignsCall(serviceSid: string): TwilioCall {
  return { method: 'GET', url: `${MESSAGING}/Services/${serviceSid}/Compliance/Usa2p`, auth: 'sub_key' }
}
export function fetchCampaignCall(serviceSid: string, campaignSid: string): TwilioCall {
  return { method: 'GET', url: `${MESSAGING}/Services/${serviceSid}/Compliance/Usa2p/${campaignSid}`, auth: 'sub_key' }
}

// https://www.twilio.com/docs/phone-numbers/api/availablephonenumberlocal-resource
export function searchNumbersCall(subSid: string, areaCode: string): TwilioCall {
  return {
    method: 'GET',
    url: `${API_2010}/Accounts/${subSid}/AvailablePhoneNumbers/US/Local.json?AreaCode=${areaCode}&SmsEnabled=true&PageSize=5`,
    auth: 'sub_key',
  }
}
// https://www.twilio.com/docs/phone-numbers/api/incomingphonenumber-resource — PhoneNumber (E.164), FriendlyName.
export function buyNumberCall(subSid: string, phone: string, setupId: string): TwilioCall {
  return {
    method: 'POST',
    url: `${API_2010}/Accounts/${subSid}/IncomingPhoneNumbers.json`,
    auth: 'sub_key',
    form: form([['PhoneNumber', phone], ['FriendlyName', setupTag(setupId)]]),
  }
}
/** Read a number on an account (2010 list filter PhoneNumber / FriendlyName). */
export function findNumberCall(accountSid: string, auth: CallAuth, by: { phone: string } | { friendlyName: string }): TwilioCall {
  const q = 'phone' in by ? `PhoneNumber=${encodeURIComponent(by.phone)}` : `FriendlyName=${encodeURIComponent(by.friendlyName)}`
  return { method: 'GET', url: `${API_2010}/Accounts/${accountSid}/IncomingPhoneNumbers.json?${q}`, auth }
}
// https://www.twilio.com/docs/iam/api/subaccounts — "set the parameter
// 'AccountSid' to the AccountSid of the account you want to own that number";
// "You must use your main account's credentials". Main account resource.
export function transferNumberCall(mainSid: string, numberSid: string, subSid: string): TwilioCall {
  return {
    method: 'POST',
    url: `${API_2010}/Accounts/${mainSid}/IncomingPhoneNumbers/${numberSid}.json`,
    auth: 'main',
    form: form([['AccountSid', subSid]]),
  }
}

// https://www.twilio.com/docs/messaging/api/phonenumber-resource
export function fetchServiceNumberCall(serviceSid: string, numberSid: string, auth: CallAuth): TwilioCall {
  return { method: 'GET', url: `${MESSAGING}/Services/${serviceSid}/PhoneNumbers/${numberSid}`, auth }
}
export function addNumberToServiceCall(serviceSid: string, numberSid: string): TwilioCall {
  return { method: 'POST', url: `${MESSAGING}/Services/${serviceSid}/PhoneNumbers`, auth: 'sub_key', form: form([['PhoneNumberSid', numberSid]]) }
}
export function removeNumberFromServiceCall(serviceSid: string, numberSid: string): TwilioCall {
  return { method: 'DELETE', url: `${MESSAGING}/Services/${serviceSid}/PhoneNumbers/${numberSid}`, auth: 'main' }
}

/**
 * The fence around every call (rule 17: never Luna Azul's subaccount, never
 * RMS's other resources by accident):
 *  - only Twilio's three API hosts, https;
 *  - a 2010 call names ONE account in its path: with Sol's Main key it must
 *    be the main account (or the subaccount list/create itself), with the
 *    subaccount's credentials it must be THE subaccount recorded on this
 *    setup;
 *  - a subdomain call (TrustHub, Messaging) acts on the account of its
 *    credentials, so with 'sub_*' it can only reach the recorded subaccount.
 */
export function callAllowed(c: TwilioCall, mainSid: string, subSid: string | null): boolean {
  let u: URL
  try {
    u = new URL(c.url)
  } catch {
    return false
  }
  if (u.protocol !== 'https:' || u.username || u.password) return false
  const host = u.host
  if (host !== 'api.twilio.com' && host !== 'trusthub.twilio.com' && host !== 'messaging.twilio.com') return false
  // The secondary auth token reaches the account list (create / find a subaccount)
  // and READING one subaccount (never the main account, never anything under it).
  if (c.auth === 'main_token') {
    if (host !== 'api.twilio.com') return false
    if (u.pathname === '/2010-04-01/Accounts.json') return true
    const one = /^\/2010-04-01\/Accounts\/(AC[0-9a-f]{32})\.json$/.exec(u.pathname)
    return !!one && c.method === 'GET' && one[1] !== mainSid
  }
  if (c.auth !== 'main' && (!subSid || !/^AC[0-9a-f]{32}$/.test(subSid) || subSid === mainSid)) return false
  if (host !== 'api.twilio.com') return true
  if (u.pathname === '/2010-04-01/Accounts.json') return c.auth === 'main'
  const m = /^\/2010-04-01\/Accounts\/(AC[0-9a-f]{32})(?:\/|\.json$)/.exec(u.pathname)
  if (!m) return false
  return c.auth === 'main' ? m[1] === mainSid : m[1] === subSid
}

// ── Reading Twilio's answers ──────────────────────────────────────────────

/** Twilio's error as one short line: "Twilio 21211: message" (never credentials — Twilio does not echo them). */
export function twilioErrorText(status: number, body: unknown): string {
  const b = (body && typeof body === 'object' ? body : {}) as { code?: unknown; message?: unknown }
  const code = typeof b.code === 'number' || typeof b.code === 'string' ? String(b.code) : null
  const msg = typeof b.message === 'string' ? b.message : status ? `HTTP ${status}` : 'no answer'
  return `Twilio${code ? ` ${code}` : ''}: ${msg}`.replace(/\s+/g, ' ').slice(0, 500)
}

/**
 * An Evaluation's problems (customer-profile-evaluations: results[].invalid[]),
 * one line; null when compliant.
 */
export function evaluationProblems(body: unknown): string | null {
  const b = (body && typeof body === 'object' ? body : {}) as { status?: unknown; results?: unknown }
  if (b.status === 'compliant') return null
  const lines: string[] = []
  for (const res of Array.isArray(b.results) ? b.results : []) {
    const r = (res ?? {}) as { passed?: unknown; friendly_name?: unknown; invalid?: unknown }
    if (r.passed === true) continue
    for (const inv of Array.isArray(r.invalid) ? r.invalid : []) {
      const i = (inv ?? {}) as { friendly_name?: unknown; object_field?: unknown; failure_reason?: unknown }
      lines.push([i.friendly_name ?? r.friendly_name, i.object_field, i.failure_reason].filter((x) => typeof x === 'string' && x).join(' — '))
    }
    if (!Array.isArray(r.invalid) || r.invalid.length === 0) if (typeof r.friendly_name === 'string') lines.push(r.friendly_name)
  }
  return `Not compliant: ${lines.join('; ') || String(b.status ?? 'unknown')}`.slice(0, 900)
}

/** brand-registration-resource / usapptoperson-resource: errors[] (failure_reason is deprecated). */
export function reviewErrors(body: unknown): string {
  const b = (body && typeof body === 'object' ? body : {}) as { errors?: unknown; failure_reason?: unknown }
  const parts: string[] = []
  for (const e of Array.isArray(b.errors) ? b.errors : []) {
    if (typeof e === 'string') parts.push(e)
    else if (e && typeof e === 'object') {
      const x = e as { code?: unknown; description?: unknown; message?: unknown; fields?: unknown }
      const text = [x.code, x.description ?? x.message].filter((v) => v != null && v !== '').join(': ')
      const fields = Array.isArray(x.fields) ? ` (${x.fields.join(', ')})` : ''
      if (text) parts.push(text + fields)
    }
  }
  if (parts.length === 0 && typeof b.failure_reason === 'string') parts.push(b.failure_reason)
  return (parts.join('; ') || 'no reason given').slice(0, 900)
}

/** Brand status → what the setup does. */
export function brandVerdict(status: unknown): 'approved' | 'failed' | 'waiting' {
  if (status === 'APPROVED') return 'approved'
  if (status === 'FAILED' || status === 'SUSPENDED' || status === 'DELETION_PENDING' || status === 'DELETION_FAILED') return 'failed'
  return 'waiting'
}

/** Campaign status (campaign_status) → what the setup does. */
export function campaignVerdict(status: unknown): 'approved' | 'failed' | 'waiting' {
  if (status === 'VERIFIED') return 'approved'
  if (status === 'FAILED') return 'failed'
  return 'waiting'
}

// ── An existing number of the main account ───────────────────────────────

/** A URL kept for the record without its query string (it may carry a token). */
export function urlForRecord(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null
  try {
    const u = new URL(raw)
    return `${u.origin}${u.pathname}`.slice(0, 300)
  } catch {
    return raw.split('?')[0].slice(0, 300)
  }
}

export function urlHost(raw: string | null): string | null {
  if (!raw) return null
  try {
    return new URL(raw).host
  } catch {
    return raw
  }
}

export type NumberLookup = {
  found: boolean
  phone: string
  sid: string | null
  accountSid: string | null
  friendlyName: string | null
  smsUrl: string | null
  voiceUrl: string | null
  smsApplicationSid: string | null
  voiceApplicationSid: string | null
  trunkSid: string | null
  messagingService: { sid: string; name: string } | null
  /** False when not every messaging service of the account could be checked. */
  servicesChecked: boolean
}

/** What the number serves now, as the screen lists it. */
export function attachments(l: NumberLookup): string[] {
  const out: string[] = []
  if (l.messagingService) out.push(`messaging service "${l.messagingService.name}" (${l.messagingService.sid})`)
  if (l.smsUrl) out.push(`incoming texts → ${urlHost(l.smsUrl)}`)
  if (l.voiceUrl) out.push(`incoming calls → ${urlHost(l.voiceUrl)}`)
  if (l.smsApplicationSid) out.push(`SMS app ${l.smsApplicationSid}`)
  if (l.voiceApplicationSid) out.push(`voice app ${l.voiceApplicationSid}`)
  if (l.trunkSid) out.push(`SIP trunk ${l.trunkSid}`)
  if (!l.servicesChecked) out.push('messaging services: not all could be checked')
  return out
}

/**
 * What the person acknowledged: '' when nothing is attached, else a stable
 * string of what is. Moving needs the same key at submit AND at the move.
 */
export function attachmentKey(l: NumberLookup): string {
  const a = attachments(l)
  return a.length === 0 ? '' : `${l.sid}|${a.join('|')}`
}
