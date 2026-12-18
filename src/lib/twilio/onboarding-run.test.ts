import { describe, expect, it } from 'vitest'
import type { TextingSetupPatch, TextingSetupRow } from '@/types/texting-setups'
import { STEPS, attachmentKey, nextStep, parseReview, type StepKey, type TextingReview, type TwilioCall } from './onboarding'
import { executeMarketingStep, executeStep, lookupMainNumber, type HttpResult, type StepDeps } from './onboarding-run'
import { MARKETING_STEPS, defaultMarketingReview, nextMarketingStep, notMarketingWord, parseMarketingReview } from './marketing'

// Every Twilio call here is FAKE: a router over method + URL. Nothing reaches Twilio.

const MAIN = 'AC' + 'a'.repeat(32)
const SUB = 'AC' + 'b'.repeat(32)
const sid = (p: string, c: string) => p + c.repeat(32)
const SETUP_ID = '11111111-2222-3333-4444-555555555555'

function reviewOf(over: Record<string, unknown> = {}): TextingReview {
  const p = parseReview({
    storeName: "Eddy's Jewelers",
    legalName: "Eddy's Jewelers Corp.",
    ein: '12-3456789',
    businessType: 'Corporation',
    industry: 'JEWELRY',
    companyType: 'private',
    street: '123 Main St',
    city: 'Tampa',
    state: 'FL',
    zip: '33607',
    website: 'https://eddysjewelers.com',
    rep: { firstName: 'Ana', lastName: 'Diaz', title: 'President', jobPosition: 'CEO', email: 'ana@example.com', phone: '+18135551234' },
    notifyEmail: 'support@soljewelrysuite.com',
    useCase: 'ACCOUNT_NOTIFICATION',
    description: "Eddy's Jewelers texts its own customers about pawn loans, repairs and layaways.",
    messageFlow: "Customers agree at Eddy's Jewelers' counter when they open a pawn loan, repair ticket or layaway.",
    samples: ["Eddy's Jewelers: your pawn is due [due_date]. Reply STOP to opt out.", "Eddy's Jewelers: your repair is ready."],
    privacyPolicyUrl: 'https://eddysjewelers.com/privacy',
    termsUrl: 'https://eddysjewelers.com/terms',
    number: { mode: 'buy', areaCode: '813' },
    ...over,
  })
  if (!p.ok) throw new Error(JSON.stringify(p.errors))
  return p.review
}

function emptyRow(): TextingSetupRow {
  return {
    id: SETUP_ID, tenant_id: 't', status: 'running', current_step: null, steps_done: [], lease_until: null, review: null,
    submitted_at: 'x', submitted_by: 'u', subaccount_sid: null, api_key_sid: null, address_sid: null, customer_profile_sid: null,
    business_info_sid: null, rep1_sid: null, rep2_sid: null, address_document_sid: null, trust_product_sid: null,
    messaging_profile_sid: null, brand_registration_sid: null, messaging_service_sid: null, campaign_sid: null,
    phone_number_sid: null, phone_number: null, number_mode: null, number_previous: null, brand_status: null,
    campaign_status: null, reviewed_at: null, last_error: null, last_error_at: null, sending_switched_at: null, sending_switched_by: null, sending_previous: null,
    marketing_review: null, marketing_submitted_at: null, marketing_submitted_by: null, marketing_status: 'none', marketing_steps_done: [],
    marketing_lease_until: null, marketing_service_sid: null, marketing_campaign_sid: null, marketing_number_sid: null, marketing_number: null,
    marketing_campaign_status: null, marketing_reviewed_at: null, marketing_last_error: null, marketing_last_error_at: null, marketing_failed_campaigns: [],
    created_at: 'x', created_by: null,
    updated_at: 'x', updated_by: null,
  }
}

type Route = (c: TwilioCall) => HttpResult | undefined

function fakeTwilio(extra: Route[] = []) {
  const calls: TwilioCall[] = []
  const state = { brandStatus: 'PENDING', campaignStatus: 'IN_PROGRESS', brands: [] as unknown[], campaigns: [] as unknown[] }
  const routes: Route[] = [
    ...extra,
    (c) => (c.method === 'GET' && c.url.includes('/Accounts.json?FriendlyName=') ? { status: 200, body: { accounts: [] } } : undefined),
    (c) => (c.method === 'POST' && c.url.endsWith('/2010-04-01/Accounts.json') ? { status: 201, body: { sid: SUB, auth_token: 'tok_' + 'x'.repeat(28), owner_account_sid: MAIN } } : undefined),
    (c) => (c.url.endsWith('/Keys.json') ? { status: 201, body: { sid: sid('SK', '1'), secret: 's'.repeat(32) } } : undefined),
    (c) => (c.url.endsWith('/Addresses.json') ? { status: 201, body: { sid: sid('AD', '1') } } : undefined),
    (c) => (c.method === 'POST' && c.url.endsWith('/v1/CustomerProfiles') ? { status: 201, body: { sid: sid('BU', '1') } } : undefined),
    // Twilio's review of the business profile (profile_review): approved in these runs.
    (c) => (c.method === 'GET' && /\/v1\/CustomerProfiles\/BU[0-9a-f]+$/.test(c.url) ? { status: 200, body: { sid: c.url.split('/').pop(), status: 'twilio-approved' } } : undefined),
    (c) => (c.method === 'POST' && c.url.endsWith('/v1/TrustProducts') ? { status: 201, body: { sid: sid('BU', '2') } } : undefined),
    (c) => (c.url.endsWith('/v1/EndUsers') ? { status: 201, body: { sid: sid('IT', c.form?.get('Type') === 'authorized_representative_1' ? '2' : c.form?.get('Type') === 'us_a2p_messaging_profile_information' ? '3' : '1') } } : undefined),
    (c) => (c.url.endsWith('/v1/SupportingDocuments') ? { status: 201, body: { sid: sid('RD', '1') } } : undefined),
    (c) => (c.url.endsWith('/EntityAssignments') ? { status: 201, body: { sid: sid('BV', '1') } } : undefined),
    (c) => (c.url.endsWith('/Evaluations') ? { status: 201, body: { status: 'compliant', results: [] } } : undefined),
    (c) => (c.method === 'POST' && /\/v1\/(CustomerProfiles|TrustProducts)\/BU/.test(c.url) ? { status: 200, body: { status: 'pending-review' } } : undefined),
    (c) => (c.method === 'GET' && c.url.includes('/a2p/BrandRegistrations?') ? { status: 200, body: { data: state.brands } } : undefined),
    (c) => {
      if (c.method !== 'POST' || !c.url.endsWith('/a2p/BrandRegistrations')) return undefined
      const b = { sid: sid('BN', '1'), status: 'PENDING', customer_profile_bundle_sid: c.form?.get('CustomerProfileBundleSid') }
      state.brands.push(b)
      return { status: 201, body: b }
    },
    (c) => (c.method === 'GET' && c.url.includes('/a2p/BrandRegistrations/BN') ? { status: 200, body: { status: state.brandStatus, errors: [{ code: 30794, description: 'Tax ID mismatch' }] } } : undefined),
    (c) => (c.method === 'GET' && c.url.includes('/v1/Services?') ? { status: 200, body: { services: [], meta: { next_page_url: null } } } : undefined),
    (c) => (c.method === 'POST' && c.url.endsWith('/v1/Services') ? { status: 201, body: { sid: sid('MG', '1') } } : undefined),
    (c) => (c.method === 'GET' && c.url.endsWith('/Compliance/Usa2p') ? { status: 200, body: { compliance: state.campaigns } } : undefined),
    (c) => {
      if (c.method !== 'POST' || !c.url.endsWith('/Compliance/Usa2p')) return undefined
      const q = { sid: sid('QE', '1'), campaign_status: 'PENDING' }
      state.campaigns.push(q)
      return { status: 201, body: q }
    },
    (c) => (c.method === 'GET' && c.url.includes('/Compliance/Usa2p/QE') ? { status: 200, body: { campaign_status: state.campaignStatus, errors: [] } } : undefined),
    (c) => (c.method === 'GET' && c.url.includes('/IncomingPhoneNumbers.json?') ? { status: 200, body: { incoming_phone_numbers: [] } } : undefined),
    (c) => (c.url.includes('/AvailablePhoneNumbers/US/Local.json') ? { status: 200, body: { available_phone_numbers: [{ phone_number: '+18135550001', capabilities: { sms: true } }] } } : undefined),
    (c) => (c.method === 'POST' && c.url.endsWith('/IncomingPhoneNumbers.json') ? { status: 201, body: { sid: sid('PN', '1'), phone_number: c.form?.get('PhoneNumber') } } : undefined),
    (c) => (c.method === 'GET' && /\/Services\/MG[0-9a-f]+\/PhoneNumbers\/PN/.test(c.url) ? { status: 404, body: { code: 20404 } } : undefined),
    (c) => (c.method === 'POST' && c.url.endsWith('/PhoneNumbers') ? { status: 201, body: { sid: sid('PN', '1') } } : undefined),
  ]
  const http = async (c: TwilioCall): Promise<HttpResult> => {
    calls.push(c)
    for (const r of routes) {
      const res = r(c)
      if (res) return res
    }
    return { status: 500, body: { code: 0, message: `no fake route for ${c.method} ${c.url}` } }
  }
  return { http, calls, state }
}

function harness(fake: ReturnType<typeof fakeTwilio>) {
  let row = emptyRow()
  const secrets: Record<string, string> = {}
  const deps: StepDeps = {
    http: fake.http,
    mainSid: MAIN,
    primaryProfileSid: sid('BU', '9'),
    save: async (patch: TextingSetupPatch) => {
      row = { ...row, ...patch } as TextingSetupRow
    },
    saveSecret: async (kind, value) => {
      secrets[kind] = value
    },
  }
  return {
    deps,
    secrets,
    get row() {
      return row
    },
    async step(review: TextingReview): Promise<{ step: StepKey | null; kind: string; error?: string }> {
      const step = nextStep({ steps_done: row.steps_done, review })
      if (!step) return { step: null, kind: 'none' }
      const out = await executeStep(step, row, review, deps)
      if (out.kind === 'done') row = { ...row, steps_done: [...row.steps_done, step] }
      return { step, kind: out.kind, error: 'error' in out ? out.error : undefined }
    },
  }
}

describe('executeStep — a whole run against a fake Twilio', () => {
  it('makes everything in order, saves each SID and both secrets, and waits on the two reviews', async () => {
    const fake = fakeTwilio()
    const h = harness(fake)
    const r = reviewOf()
    let last
    for (let i = 0; i < 40; i++) {
      last = await h.step(r)
      if (last.kind !== 'done') break
    }
    expect(last).toMatchObject({ step: 'brand_review', kind: 'wait' })
    expect(h.row.subaccount_sid).toBe(SUB)
    expect(h.secrets).toEqual({ auth_token: 'tok_' + 'x'.repeat(28), api_key_secret: 's'.repeat(32) })
    expect(h.row.brand_registration_sid).toBe(sid('BN', '1'))
    // The subaccount is the only call on the main key so far.
    // Finding / creating the subaccount uses the secondary auth token (an API key gets no auth_token back).
    expect(fake.calls.filter((c) => c.auth === 'main_token').map((c) => c.method)).toEqual(['GET', 'POST'])
    expect(fake.calls.filter((c) => c.auth === 'sub_token').length).toBe(1)
    // Primary profile linked to the secondary.
    expect(fake.calls.some((c) => c.url.endsWith('/EntityAssignments') && c.form?.get('ObjectSid') === sid('BU', '9'))).toBe(true)

    fake.state.brandStatus = 'APPROVED'
    for (let i = 0; i < 10; i++) {
      last = await h.step(r)
      if (last.kind !== 'done') break
    }
    expect(last).toMatchObject({ step: 'campaign_review', kind: 'wait' })
    expect(h.row.phone_number).toBe('+18135550001')
    expect(h.row.campaign_sid).toBe(sid('QE', '1'))

    fake.state.campaignStatus = 'VERIFIED'
    expect(await h.step(r)).toMatchObject({ step: 'campaign_review', kind: 'done' })
    expect(nextStep({ steps_done: h.row.steps_done, review: r })).toBeNull()
    expect(h.row.steps_done).toEqual(STEPS.filter((s) => s !== 'rep2' && s !== 'rep2_assign'))
  })

  it('a subaccount an earlier try made is found by name and read alone for its auth token, never made twice', async () => {
    const fake = fakeTwilio([
      (c) =>
        c.method === 'GET' && c.url.includes('/Accounts.json?FriendlyName=')
          ? { status: 200, body: { accounts: [{ sid: SUB, friendly_name: c.url.split('FriendlyName=')[1] ? decodeURIComponent(c.url.split('FriendlyName=')[1]) : '', owner_account_sid: MAIN }] } }
          : undefined,
      (c) => (c.method === 'GET' && c.url.endsWith(`/Accounts/${SUB}.json`) ? { status: 200, body: { sid: SUB, auth_token: 'tok_' + 'y'.repeat(28), owner_account_sid: MAIN } } : undefined),
    ])
    const h = harness(fake)
    const s = await h.step(reviewOf())
    expect(s).toMatchObject({ step: 'subaccount', kind: 'done' })
    expect(h.row.subaccount_sid).toBe(SUB)
    expect(h.secrets.auth_token).toBe('tok_' + 'y'.repeat(28))
    expect(fake.calls.some((c) => c.method === 'POST' && c.url.endsWith('/2010-04-01/Accounts.json'))).toBe(false)
    expect(fake.calls.filter((c) => c.auth === 'main_token').map((c) => c.method)).toEqual(['GET', 'GET'])
  })

  it('a brand made by an interrupted try is adopted, never registered twice', async () => {
    const fake = fakeTwilio()
    fake.state.brands.push({ sid: sid('BN', '7'), status: 'IN_REVIEW', customer_profile_bundle_sid: sid('BU', '1') })
    const h = harness(fake)
    const r = reviewOf()
    for (let i = 0; i < 40; i++) {
      const s = await h.step(r)
      if (s.step === 'brand') break
    }
    expect(h.row.brand_registration_sid).toBe(sid('BN', '7'))
    expect(fake.calls.some((c) => c.method === 'POST' && c.url.endsWith('/a2p/BrandRegistrations'))).toBe(false)
  })

  it('a failed brand stops with Twilio\'s reason; an unreadable review changes nothing', async () => {
    const fake = fakeTwilio()
    const h = harness(fake)
    const r = reviewOf()
    for (let i = 0; i < 40; i++) if ((await h.step(r)).kind !== 'done') break
    fake.state.brandStatus = 'FAILED'
    const failed = await h.step(r)
    expect(failed.kind).toBe('failed')
    expect(failed.error).toContain('Tax ID mismatch')

    const down = harness(fakeTwilio([(c) => (c.url.includes('/a2p/BrandRegistrations/BN') ? { status: 0, body: { message: 'timeout' } } : undefined)]))
    for (let i = 0; i < 40; i++) {
      const s = await down.step(r)
      if (s.step === 'brand_review') {
        expect(s.kind).toBe('unreadable')
        break
      }
    }
  })

  it('a noncompliant evaluation stops the run', async () => {
    const fake = fakeTwilio([
      (c) => (c.url.endsWith('/Evaluations') ? { status: 201, body: { status: 'noncompliant', results: [{ passed: false, friendly_name: 'Business', invalid: [{ object_field: 'website_url', failure_reason: 'unreachable' }] }] } } : undefined),
    ])
    const h = harness(fake)
    let last
    for (let i = 0; i < 40; i++) {
      last = await h.step(reviewOf())
      if (last.kind !== 'done') break
    }
    expect(last).toMatchObject({ step: 'profile_evaluate', kind: 'failed' })
    expect(last?.error).toContain('website_url')
  })

  it('a Twilio error is kept as its code + message', async () => {
    const fake = fakeTwilio([(c) => (c.url.endsWith('/Addresses.json') ? { status: 400, body: { code: 21615, message: 'Address not valid' } } : undefined)])
    const h = harness(fake)
    let last
    for (let i = 0; i < 10; i++) {
      last = await h.step(reviewOf())
      if (last.kind !== 'done') break
    }
    expect(last).toMatchObject({ step: 'address', kind: 'failed', error: 'Twilio 21615: Address not valid' })
  })
})

describe('an existing number of the main account', () => {
  const PN = sid('PN', '5')
  const LUNA = sid('MG', '8')
  const numberRoutes = (moved: { done: boolean }): Array<(c: TwilioCall) => HttpResult | undefined> => [
    (c) =>
      c.method === 'GET' && c.url.includes(`/Accounts/${MAIN}/IncomingPhoneNumbers.json?PhoneNumber=`)
        ? { status: 200, body: { incoming_phone_numbers: [{ sid: PN, phone_number: '+16562320020', account_sid: MAIN, sms_url: 'https://lunaazul.example.com/sms?k=1', voice_url: '' }] } }
        : undefined,
    (c) => (c.method === 'GET' && c.url.includes('/v1/Services?') && c.auth === 'main' ? { status: 200, body: { services: [{ sid: LUNA, friendly_name: 'Luna Azul' }], meta: { next_page_url: null } } } : undefined),
    (c) => (c.method === 'GET' && c.url.endsWith(`/Services/${LUNA}/PhoneNumbers/${PN}`) ? { status: 200, body: { sid: PN } } : undefined),
    (c) => (c.method === 'DELETE' && c.url.endsWith(`/Services/${LUNA}/PhoneNumbers/${PN}`) ? { status: 204, body: null } : undefined),
    (c) => {
      if (c.method !== 'POST' || !c.url.endsWith(`/Accounts/${MAIN}/IncomingPhoneNumbers/${PN}.json`)) return undefined
      moved.done = true
      return { status: 200, body: { sid: PN, account_sid: c.form?.get('AccountSid') } }
    },
  ]

  it('the lookup is read-only and names what it serves', async () => {
    const fake = fakeTwilio(numberRoutes({ done: false }))
    const l = await lookupMainNumber('+16562320020', fake.http, MAIN)
    expect(l).toMatchObject({ found: true, sid: PN, smsUrl: 'https://lunaazul.example.com/sms', messagingService: { sid: LUNA, name: 'Luna Azul' } })
    expect(fake.calls.every((c) => c.method === 'GET' && c.auth === 'main')).toBe(true)
  })

  it('moves only with the matching acknowledgement, records what it was attached to first', async () => {
    const moved = { done: false }
    const fake = fakeTwilio(numberRoutes(moved))
    const lookup = await lookupMainNumber('+16562320020', fake.http, MAIN)
    const good = reviewOf({ number: { mode: 'existing', phone: '+16562320020', ackKey: attachmentKey(lookup) } })
    const bad = reviewOf({ number: { mode: 'existing', phone: '+16562320020', ackKey: '' } })

    const ready: TextingSetupRow = { ...emptyRow(), subaccount_sid: SUB, api_key_sid: sid('SK', '1') }
    const hBad = harness(fake)
    const refused = await executeStep('number', ready, bad, hBad.deps)
    expect(refused.kind).toBe('failed')
    expect(moved.done).toBe(false)

    let row = ready
    const saves: TextingSetupPatch[] = []
    const out = await executeStep('number', row, good, {
      ...hBad.deps,
      save: async (p) => {
        saves.push(p)
        row = { ...row, ...p } as TextingSetupRow
      },
    })
    expect(out.kind).toBe('done')
    expect(moved.done).toBe(true)
    expect(saves[0].number_previous).toMatchObject({ sms_url: 'https://lunaazul.example.com/sms', messaging_service: { name: 'Luna Azul' } })
    expect(row).toMatchObject({ phone_number_sid: PN, phone_number: '+16562320020', number_mode: 'existing' })
    // Taken out of Luna Azul's service before the move, then moved with the main key to THIS subaccount.
    const writes = fake.calls.filter((c) => c.method !== 'GET')
    expect(writes.map((c) => c.method)).toEqual(['DELETE', 'POST'])
    expect(writes[1].form?.get('AccountSid')).toBe(SUB)
  })
})

describe('executeMarketingStep — the marketing registration against a fake Twilio', () => {
  it('makes a second service (inbound to Sol), a MARKETING campaign and a new number, then waits for the carriers', async () => {
    const fake = fakeTwilio()
    const h = harness(fake)
    const main = reviewOf()
    const m = defaultMarketingReview(main.storeName, '813')
    let row: TextingSetupRow = { ...h.row, subaccount_sid: SUB, api_key_sid: sid('SK', '1'), brand_registration_sid: sid('BN', '1') }
    const deps = {
      ...h.deps,
      inboundUrl: 'https://app.example.com/api/twilio/inbound/t',
      save: async (patch: TextingSetupPatch) => {
        row = { ...row, ...patch } as TextingSetupRow
      },
    }
    for (const step of MARKETING_STEPS) {
      const out = await executeMarketingStep(step, row, main, m, deps)
      if (step === 'mkt_campaign_review') expect(out.kind).toBe('wait')
      else expect(out).toEqual({ kind: 'done' })
      row = { ...row, marketing_steps_done: [...row.marketing_steps_done, step] }
    }
    const service = fake.calls.find((c) => c.method === 'POST' && c.url.endsWith('/v1/Services'))
    expect(service?.form?.get('InboundRequestUrl')).toBe('https://app.example.com/api/twilio/inbound/t')
    expect(service?.form?.get('FriendlyName')).toBe(`Sol marketing ${SETUP_ID}`)
    const campaign = fake.calls.find((c) => c.method === 'POST' && c.url.endsWith('/Compliance/Usa2p'))
    expect(campaign?.form?.get('UsAppToPersonUsecase')).toBe('MARKETING')
    expect(row.marketing_service_sid).toBe(sid('MG', '1'))
    expect(row.marketing_campaign_sid).toBe(sid('QE', '1'))
    expect(row.marketing_number).toBe('+18135550001')
    // Every marketing call ran inside the store's subaccount.
    expect(fake.calls.every((c) => c.auth === 'sub_key')).toBe(true)

    fake.state.campaignStatus = 'VERIFIED'
    expect(await executeMarketingStep('mkt_campaign_review', row, main, m, deps)).toEqual({ kind: 'done' })
    expect(row.marketing_campaign_status).toBe('VERIFIED')
  })

  it('after a resubmit, once Twilio has removed the rejected campaign, a new one is made', async () => {
    const fake = fakeTwilio()
    const h = harness(fake)
    const main = reviewOf()
    const m = defaultMarketingReview(main.storeName, '813')
    const old = sid('QE', '9')
    fake.state.campaigns = []
    let row: TextingSetupRow = {
      ...h.row,
      subaccount_sid: SUB,
      api_key_sid: sid('SK', '1'),
      brand_registration_sid: sid('BN', '1'),
      marketing_service_sid: sid('MG', '1'),
      marketing_failed_campaigns: [{ sid: old, status: 'FAILED' }],
    }
    const deps = { ...h.deps, inboundUrl: 'https://app.example.com/api/twilio/inbound/t', save: async (p: TextingSetupPatch) => void (row = { ...row, ...p } as TextingSetupRow) }
    expect(await executeMarketingStep('mkt_campaign', row, main, m, deps)).toEqual({ kind: 'done' })
    expect(row.marketing_campaign_sid).not.toBe(old)
    expect(fake.calls.some((c) => c.method === 'POST' && c.url.endsWith('/Compliance/Usa2p'))).toBe(true)
  })

  it('adopts a live campaign even with the rejected one’s SID (Twilio reuses it on the same service)', async () => {
    const fake = fakeTwilio()
    const h = harness(fake)
    const main = reviewOf()
    const same = sid('QE', '9')
    fake.state.campaigns = [{ sid: same, campaign_status: 'IN_PROGRESS' }]
    let row: TextingSetupRow = { ...h.row, subaccount_sid: SUB, api_key_sid: sid('SK', '1'), brand_registration_sid: sid('BN', '1'), marketing_service_sid: sid('MG', '1'), marketing_failed_campaigns: [{ sid: same }] }
    const deps = { ...h.deps, inboundUrl: 'https://app.example.com/i', save: async (p: TextingSetupPatch) => void (row = { ...row, ...p } as TextingSetupRow) }
    expect(await executeMarketingStep('mkt_campaign', row, main, defaultMarketingReview(main.storeName, '813'), deps)).toEqual({ kind: 'done' })
    expect(row.marketing_campaign_sid).toBe(same)
    expect(fake.calls.some((c) => c.method === 'POST')).toBe(false)
  })

  it('waits (never stops) while Twilio is still removing the rejected campaign', async () => {
    const main = reviewOf()
    const m = defaultMarketingReview(main.storeName, '813')
    const old = sid('QE', '9')
    const base = (fake: ReturnType<typeof fakeTwilio>) => {
      const h = harness(fake)
      const row: TextingSetupRow = { ...h.row, subaccount_sid: SUB, api_key_sid: sid('SK', '1'), brand_registration_sid: sid('BN', '1'), marketing_service_sid: sid('MG', '1'), marketing_failed_campaigns: [{ sid: old }] }
      return { row, deps: { ...h.deps, inboundUrl: 'https://app.example.com/i', save: async () => {} } }
    }
    // Still listed: no create at all.
    const f1 = fakeTwilio()
    f1.state.campaigns = [{ sid: old, campaign_status: 'FAILED' }]
    const a1 = base(f1)
    expect((await executeMarketingStep('mkt_campaign', a1.row, main, m, a1.deps)).kind).toBe('unreadable')
    expect(f1.calls.some((c) => c.method === 'POST')).toBe(false)
    // Gone from the list but the service still refuses: 20409 = wait.
    const f2 = fakeTwilio([(c) => (c.method === 'POST' && c.url.endsWith('/Compliance/Usa2p') ? { status: 409, body: { code: 20409, message: 'There is already a Campaign' } } : undefined)])
    const a2 = base(f2)
    expect((await executeMarketingStep('mkt_campaign', a2.row, main, m, a2.deps)).kind).toBe('unreadable')
  })

  it('refuses words carriers read as non-marketing (the "holiday hours" rejection)', () => {
    const m = defaultMarketingReview("Eddy's Jewelers", '813')
    expect(notMarketingWord(m.description)).toBeNull()
    expect(m.samples.every((x) => notMarketingWord(x) === null)).toBe(true)
    const bad = parseMarketingReview({ ...m, description: `${m.description} Also holiday hours.` }, "Eddy's Jewelers")
    expect(bad).toEqual({ ok: false, errors: { description: 'not_marketing' } })
    const badSample = parseMarketingReview({ ...m, samples: [m.samples[0], "Eddy's Jewelers: your repair is ready for pickup. Reply STOP to unsubscribe."] }, "Eddy's Jewelers")
    expect(badSample).toMatchObject({ ok: false, errors: { 'samples.1': 'not_marketing' } })
  })

  it('checks the marketing form like the main one', () => {
    expect(parseMarketingReview(defaultMarketingReview("Eddy's Jewelers", '813'), "Eddy's Jewelers").ok).toBe(true)
    const bad = parseMarketingReview({ description: 'short', messageFlow: 'short', samples: ['no store name here at all ok', 'still no store name here ok'], areaCode: '1' }, "Eddy's Jewelers")
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(Object.keys(bad.errors).sort()).toEqual(['areaCode', 'description', 'messageFlow', 'samples', 'samples.0', 'samples.1'])
    expect(nextMarketingStep(['mkt_service'])).toBe('mkt_campaign')
    expect(nextMarketingStep([...MARKETING_STEPS])).toBeNull()
  })
})
