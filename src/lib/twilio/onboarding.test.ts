import { describe, expect, it } from 'vitest'
import {
  GATE_STEPS,
  PROFILE_STEPS,
  SECONDARY_PROFILE_POLICY_SID,
  adoptableProfile,
  canAdoptProfile,
  fetchCustomerProfileCall,
  stepsAfterAdopt,
  STEPS,
  attachmentKey,
  callAllowed,
  createCampaignCall,
  evaluationProblems,
  groupState,
  nextStep,
  normalizeEin,
  parseReview,
  prefillSamples,
  reviewErrors,
  sampleFromTemplate,
  toE164,
  transferNumberCall,
  urlForRecord,
  type NumberLookup,
  type TextingReview,
} from './onboarding'

const MAIN = 'AC' + 'a'.repeat(32)
const SUB = 'AC' + 'b'.repeat(32)
const OTHER = 'AC' + 'c'.repeat(32)

function validInput(): Record<string, unknown> {
  return {
    storeName: "Eddy's Jewelers",
    legalName: "Eddy's Jewelers Corp.",
    ein: '123456789',
    businessType: 'Corporation',
    industry: 'JEWELRY',
    companyType: 'private',
    street: '123 Main St',
    street2: '',
    city: 'Tampa',
    state: 'fl',
    zip: '33607',
    website: 'https://eddysjewelers.com',
    rep: { firstName: 'Ana', lastName: 'Diaz', title: 'President', jobPosition: 'CEO', email: 'Ana@Example.com', phone: '(813) 555-1234' },
    rep2: { firstName: '', lastName: '', title: '', jobPosition: '', email: '', phone: '' },
    notifyEmail: 'support@soljewelrysuite.com',
    useCase: 'ACCOUNT_NOTIFICATION',
    description: "Eddy's Jewelers texts its own customers about pawn loans, repairs and layaways.",
    messageFlow: "Customers agree at Eddy's Jewelers' counter when they open a pawn loan, repair ticket or layaway.",
    samples: [
      "Eddy's Jewelers: your pawn ticket [ticket_number] is due [due_date]. Reply STOP to opt out.",
      "Eddy's Jewelers: your repair [ticket_number] is ready for pickup.",
      '',
    ],
    privacyPolicyUrl: 'https://eddysjewelers.com/privacy',
    termsUrl: 'https://eddysjewelers.com/terms',
    number: { mode: 'buy', areaCode: '813' },
  }
}

function review(over: Record<string, unknown> = {}): TextingReview {
  const p = parseReview({ ...validInput(), ...over })
  if (!p.ok) throw new Error(JSON.stringify(p.errors))
  return p.review
}

describe('parseReview', () => {
  it('accepts a complete form and normalizes it', () => {
    const r = review()
    expect(r.ein).toBe('12-3456789')
    expect(r.state).toBe('FL')
    expect(r.rep.email).toBe('ana@example.com')
    expect(r.rep.phone).toBe('+18135551234')
    expect(r.rep2).toBeNull()
    expect(r.samples).toHaveLength(2)
  })

  it('checks the EIN, address, website, email and phone', () => {
    const p = parseReview({
      ...validInput(),
      ein: '12-345',
      state: 'XX',
      zip: '336',
      website: 'http://eddysjewelers.com',
      rep: { ...(validInput().rep as object), email: 'nope', phone: '555' },
    })
    expect(p.ok).toBe(false)
    if (p.ok) return
    expect(p.errors).toMatchObject({ ein: 'ein', state: 'state', zip: 'zip', website: 'https', 'rep.email': 'email', 'rep.phone': 'phone' })
  })

  it('wants 2-5 samples that name the store, one with opt-out wording', () => {
    const one = parseReview({ ...validInput(), samples: ["Eddy's Jewelers: hello there, your item is ready."] })
    expect(one.ok ? null : one.errors.samples).toBe('count')
    const noName = parseReview({ ...validInput(), samples: ['Your pawn is due soon. Reply STOP to opt out.', "Eddy's Jewelers: repair ready."] })
    expect(noName.ok ? null : noName.errors['samples.0']).toBe('store_name')
    const noStop = parseReview({ ...validInput(), samples: ["Eddy's Jewelers: your pawn is due soon.", "Eddy's Jewelers: your repair is ready."] })
    expect(noStop.ok ? null : noStop.errors.samples).toBe('opt_out')
    const long = parseReview({ ...validInput(), samples: [`Eddy's Jewelers ${'x'.repeat(1100)} STOP`, "Eddy's Jewelers: your repair is ready."] })
    expect(long.ok ? null : long.errors['samples.0']).toBe('length_20_1024')
  })

  it('a second representative is all or nothing', () => {
    const half = parseReview({ ...validInput(), rep2: { firstName: 'Bo' } })
    expect(half.ok).toBe(false)
    const full = review({ rep2: { firstName: 'Bo', lastName: 'Li', title: 'GM', jobPosition: 'GM', email: 'bo@example.com', phone: '+18135550000' } })
    expect(full.rep2?.jobPosition).toBe('GM')
  })

  it('an existing number must be a US E.164 number', () => {
    const r = review({ number: { mode: 'existing', phone: '(656) 232-0020', ackKey: '' } })
    expect(r.number).toEqual({ mode: 'existing', phone: '+16562320020', ackKey: '' })
    const bad = parseReview({ ...validInput(), number: { mode: 'existing', phone: '+44123' } })
    expect(bad.ok ? null : bad.errors['number.phone']).toBe('phone')
    const none = parseReview({ ...validInput(), number: {} })
    expect(none.ok ? null : none.errors['number.mode']).toBe('required')
  })
})

describe('nextStep', () => {
  it('runs in order, never repeats a done step, and skips the second representative when not given', () => {
    const r = review()
    expect(nextStep({ steps_done: [], review: r })).toBe('subaccount')
    expect(nextStep({ steps_done: ['subaccount'], review: r })).toBe('api_key')
    const upToRep1 = STEPS.slice(0, STEPS.indexOf('rep1_assign') + 1)
    expect(nextStep({ steps_done: upToRep1, review: r })).toBe('address_document')
    const r2 = review({ rep2: { firstName: 'Bo', lastName: 'Li', title: 'GM', jobPosition: 'GM', email: 'bo@example.com', phone: '+18135550000' } })
    expect(nextStep({ steps_done: upToRep1, review: r2 })).toBe('rep2')
    expect(nextStep({ steps_done: [...STEPS], review: r })).toBeNull()
  })

  it('a stopped run continues where it stopped (a later step done out of order does not skip an earlier one)', () => {
    expect(nextStep({ steps_done: ['subaccount', 'address'], review: review() })).toBe('api_key')
  })

  it('groups', () => {
    const r = review()
    const g = { steps: ['subaccount', 'api_key', 'address'] as never }
    expect(groupState(g, { steps_done: [], review: r })).toBe('current')
    expect(groupState(g, { steps_done: ['subaccount', 'api_key', 'address'], review: r })).toBe('done')
  })
})

describe('callAllowed', () => {
  it('lets the Main key create subaccounts and act on the main account only', () => {
    expect(callAllowed({ method: 'POST', url: 'https://api.twilio.com/2010-04-01/Accounts.json', auth: 'main' }, MAIN, null)).toBe(true)
    // The secondary auth token reaches the account list ONLY (create / find a subaccount).
    expect(callAllowed({ method: 'POST', url: 'https://api.twilio.com/2010-04-01/Accounts.json', auth: 'main_token' }, MAIN, null)).toBe(true)
    expect(callAllowed({ method: 'GET', url: 'https://api.twilio.com/2010-04-01/Accounts.json?FriendlyName=x', auth: 'main_token' }, MAIN, null)).toBe(true)
    expect(callAllowed({ method: 'GET', url: `https://api.twilio.com/2010-04-01/Accounts/${MAIN}/IncomingPhoneNumbers.json`, auth: 'main_token' }, MAIN, SUB)).toBe(false)
    expect(callAllowed({ method: 'POST', url: `https://api.twilio.com/2010-04-01/Accounts/${SUB}/Keys.json`, auth: 'main_token' }, MAIN, SUB)).toBe(false)
    expect(callAllowed({ method: 'GET', url: 'https://trusthub.twilio.com/v1/CustomerProfiles', auth: 'main_token' }, MAIN, SUB)).toBe(false)
    // Reading ONE subaccount (for its auth token) — never the main account, never a write.
    expect(callAllowed({ method: 'GET', url: `https://api.twilio.com/2010-04-01/Accounts/${SUB}.json`, auth: 'main_token' }, MAIN, null)).toBe(true)
    expect(callAllowed({ method: 'GET', url: `https://api.twilio.com/2010-04-01/Accounts/${MAIN}.json`, auth: 'main_token' }, MAIN, null)).toBe(false)
    expect(callAllowed({ method: 'POST', url: `https://api.twilio.com/2010-04-01/Accounts/${SUB}.json`, auth: 'main_token' }, MAIN, null)).toBe(false)
    expect(callAllowed(transferNumberCall(MAIN, 'PN' + '1'.repeat(32), SUB), MAIN, SUB)).toBe(true)
    expect(callAllowed({ method: 'GET', url: `https://api.twilio.com/2010-04-01/Accounts/${OTHER}/IncomingPhoneNumbers.json`, auth: 'main' }, MAIN, SUB)).toBe(false)
  })

  it('subaccount credentials reach ONLY the recorded subaccount', () => {
    expect(callAllowed({ method: 'GET', url: `https://api.twilio.com/2010-04-01/Accounts/${SUB}/IncomingPhoneNumbers.json`, auth: 'sub_key' }, MAIN, SUB)).toBe(true)
    expect(callAllowed({ method: 'GET', url: `https://api.twilio.com/2010-04-01/Accounts/${OTHER}/IncomingPhoneNumbers.json`, auth: 'sub_key' }, MAIN, SUB)).toBe(false)
    expect(callAllowed({ method: 'GET', url: `https://api.twilio.com/2010-04-01/Accounts/${MAIN}/IncomingPhoneNumbers.json`, auth: 'sub_key' }, MAIN, SUB)).toBe(false)
    expect(callAllowed({ method: 'POST', url: 'https://trusthub.twilio.com/v1/EndUsers', auth: 'sub_key' }, MAIN, null)).toBe(false)
    expect(callAllowed({ method: 'POST', url: 'https://trusthub.twilio.com/v1/EndUsers', auth: 'sub_key' }, MAIN, MAIN)).toBe(false)
    expect(callAllowed({ method: 'POST', url: 'https://api.twilio.com/2010-04-01/Accounts.json', auth: 'sub_key' }, MAIN, SUB)).toBe(false)
  })

  it('only Twilio hosts over https', () => {
    expect(callAllowed({ method: 'GET', url: 'https://evil.example.com/v1/x', auth: 'main' }, MAIN, null)).toBe(false)
    expect(callAllowed({ method: 'GET', url: 'http://messaging.twilio.com/v1/Services', auth: 'main' }, MAIN, null)).toBe(false)
  })
})

describe('request bodies', () => {
  it('the campaign sends every sample as its own MessageSamples', () => {
    const c = createCampaignCall('MG' + '1'.repeat(32), 'BN' + '2'.repeat(32), review())
    expect(c.url).toBe(`https://messaging.twilio.com/v1/Services/MG${'1'.repeat(32)}/Compliance/Usa2p`)
    expect(c.form?.getAll('MessageSamples')).toHaveLength(2)
    expect(c.form?.get('UsAppToPersonUsecase')).toBe('ACCOUNT_NOTIFICATION')
    expect(c.form?.get('HasEmbeddedLinks')).toBe('false')
    expect(c.form?.get('PrivacyPolicyUrl')).toBe('https://eddysjewelers.com/privacy')
  })
})

describe('samples from templates', () => {
  it('fills the shop, brackets the rest, and adds STOP when none says it', () => {
    expect(sampleFromTemplate('Hi {{customer_name}}, {{shop_name}} here. Call {{shop_phone}}.', { shopName: 'Eddy', shopPhone: '813-555-1234' })).toBe(
      'Hi [customer_name], Eddy here. Call 813-555-1234.',
    )
    const out = prefillSamples(['Your repair {{ticket_number}} is ready at {{shop_name}}.', 'Layaway {{layaway_number}} payment due.'], {
      shopName: 'Eddy',
      shopPhone: '',
    })
    expect(out[0]).toMatch(/Reply STOP to opt out\.$/)
    expect(out[1].startsWith('Eddy: ')).toBe(true)
  })
})

describe('Twilio answers', () => {
  it('evaluation problems', () => {
    expect(evaluationProblems({ status: 'compliant', results: [] })).toBeNull()
    expect(
      evaluationProblems({
        status: 'noncompliant',
        results: [{ passed: false, friendly_name: 'Business', invalid: [{ friendly_name: 'Website', object_field: 'website_url', failure_reason: 'unreachable' }] }],
      }),
    ).toBe('Not compliant: Website — website_url — unreachable')
  })

  it('review errors', () => {
    expect(reviewErrors({ errors: [{ code: 30794, description: 'Tax ID mismatch', fields: ['ein'] }] })).toBe('30794: Tax ID mismatch (ein)')
    expect(reviewErrors({ errors: [], failure_reason: 'old reason' })).toBe('old reason')
  })
})

describe('existing number', () => {
  const base: NumberLookup = {
    found: true, phone: '+16562320020', sid: 'PN' + '1'.repeat(32), accountSid: MAIN, friendlyName: null,
    smsUrl: null, voiceUrl: null, smsApplicationSid: null, voiceApplicationSid: null, trunkSid: null,
    messagingService: null, servicesChecked: true,
  }
  it('nothing attached = an empty key; anything attached = a key naming it', () => {
    expect(attachmentKey(base)).toBe('')
    const used = { ...base, smsUrl: 'https://lunaazul.example.com/api/twilio', messagingService: { sid: 'MG' + '9'.repeat(32), name: 'Luna Azul' } }
    expect(attachmentKey(used)).toContain('Luna Azul')
    expect(attachmentKey(used)).toContain('lunaazul.example.com')
    expect(attachmentKey({ ...base, servicesChecked: false })).not.toBe('')
  })
  it('a URL is kept without its query', () => {
    expect(urlForRecord('https://x.example.com/hook?token=abc')).toBe('https://x.example.com/hook')
  })
})

describe('small helpers', () => {
  it('EIN and phone', () => {
    expect(normalizeEin('12 3456789')).toBe('12-3456789')
    expect(normalizeEin('1234')).toBeNull()
    expect(toE164('656.232.0020')).toBe('+16562320020')
    expect(toE164('+1 (656) 232-0020')).toBe('+16562320020')
  })
})

describe('adopting a business profile made in the console', () => {
  const BU = 'BU' + 'a'.repeat(32)
  it('the profile steps run from customer_profile to profile_submit', () => {
    expect(PROFILE_STEPS[0]).toBe('customer_profile')
    expect(PROFILE_STEPS[PROFILE_STEPS.length - 1]).toBe('profile_submit')
  })
  it('accepts only a submitted secondary profile of that SID', () => {
    expect(adoptableProfile(BU, { sid: BU, policy_sid: SECONDARY_PROFILE_POLICY_SID, status: 'in-review' })).toEqual({ ok: true, status: 'in-review' })
    expect(adoptableProfile(BU, { sid: BU, policy_sid: SECONDARY_PROFILE_POLICY_SID, status: 'twilio-approved' })).toMatchObject({ ok: true })
    expect(adoptableProfile(BU, { sid: BU, policy_sid: SECONDARY_PROFILE_POLICY_SID, status: 'draft' })).toEqual({ ok: false, error: 'not_submitted' })
    expect(adoptableProfile(BU, { sid: BU, policy_sid: 'RN' + 'b'.repeat(32), status: 'in-review' })).toEqual({ ok: false, error: 'not_secondary' })
    expect(adoptableProfile(BU, { sid: 'BU' + 'c'.repeat(32) })).toEqual({ ok: false, error: 'not_found' })
  })
  it('marks every profile step done once, and only while they are next', () => {
    const after = stepsAfterAdopt(['subaccount', 'api_key', 'address', 'customer_profile'])
    expect(after.filter((s) => s === 'customer_profile')).toHaveLength(1)
    for (const s of PROFILE_STEPS) expect(after).toContain(s)
    expect(canAdoptProfile({ steps_done: ['subaccount', 'api_key', 'address'], review: null, customer_profile_sid: null })).toBe(true)
    expect(canAdoptProfile({ steps_done: ['subaccount', 'api_key', 'address'], review: null, customer_profile_sid: BU })).toBe(false)
    expect(canAdoptProfile({ steps_done: ['subaccount'], review: null, customer_profile_sid: null })).toBe(false)
  })
  it('reads the profile with the subaccount key only', () => {
    const c = fetchCustomerProfileCall(BU)
    expect(c.auth).toBe('sub_key')
    expect(c.url).toBe(`https://trusthub.twilio.com/v1/CustomerProfiles/${BU}`)
  })
})

describe('waiting for Twilio to review the business profile', () => {
  it('comes right after the profile is submitted, before the A2P messaging profile, and is a review gate', () => {
    expect(STEPS.indexOf('profile_review')).toBe(STEPS.indexOf('profile_submit') + 1)
    expect(STEPS.indexOf('profile_review')).toBeLessThan(STEPS.indexOf('trust_product_evaluate'))
    expect(GATE_STEPS.has('profile_review')).toBe(true)
    // An adopted profile still waits for its review.
    expect(stepsAfterAdopt([])).not.toContain('profile_review')
  })
})
