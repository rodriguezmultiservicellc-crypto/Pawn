import { describe, expect, it } from 'vitest'
import {
  AUDIENCE_MAX,
  buildAudience,
  campaignParts,
  campaignText,
  cleanAudienceFilter,
  cleanCampaign,
  cleanTopup,
  lowBalanceDue,
  lowLine,
  moneyText,
  rateText,
  sendVerdict,
  toCents,
  type AudienceCustomer,
} from './model'

const yes: Omit<AudienceCustomer, 'id' | 'phone'> = {
  noFollowups: false,
  isBanned: false,
  commPreference: 'sms',
  marketingOptIn: true,
  textConsent: 'yes',
  hasPhone: true,
  hasEmail: false,
  language: 'en',
}
const cust = (id: string, phone: string | null, extra: Partial<AudienceCustomer> = {}): AudienceCustomer => ({
  ...yes,
  id,
  phone,
  ...extra,
})

describe('campaignText', () => {
  it('names the store first and always ends with the STOP line', () => {
    expect(campaignText('20% off this weekend', 'en', "Eddy's Jewelers")).toBe(
      "Eddy's Jewelers: 20% off this weekend\n\nReply STOP to unsubscribe. Msg&Data Rates may apply.",
    )
    expect(campaignText("Eddy's Jewelers sale today", 'es', "Eddy's Jewelers")).toMatch(/^Eddy's Jewelers sale today\n\nResponda STOP/)
  })

  it('a STOP inside the words does not replace the footer', () => {
    expect(campaignText('Reply stop if you want', 'en', 'Sol')).toMatch(/Reply STOP to unsubscribe/)
  })

  it('counts parts on the text as sent', () => {
    expect(campaignParts('Hi', 'en', 'Sol')).toBe(1)
    expect(campaignParts('a'.repeat(120), 'en', 'Sol')).toBe(2) // + name + footer > 160
    expect(campaignParts('Está', 'es', 'Sol')).toBe(2) // UCS-2: footer alone is 72 characters
  })
})

describe('cleanCampaign', () => {
  it('requires a name and English words; Spanish is optional', () => {
    expect(cleanCampaign({ name: '', bodyEn: 'x', bodyEs: '' }, 'S')).toMatchObject({ ok: false, error: 'name_required' })
    expect(cleanCampaign({ name: 'A', bodyEn: ' ', bodyEs: '' }, 'S')).toMatchObject({ ok: false, error: 'body_required' })
    const ok = cleanCampaign({ name: ' Sale ', bodyEn: ' Hi ', bodyEs: '' }, 'S')
    expect(ok).toEqual({ ok: true, value: { name: 'Sale', bodyEn: 'Hi', bodyEs: null, partsEn: 1, partsEs: null } })
  })

  it('refuses a {{variable}} and words that are too long', () => {
    expect(cleanCampaign({ name: 'A', bodyEn: 'Hi {{first_name}}', bodyEs: '' }, 'S')).toMatchObject({ ok: false, error: 'unfilled_variable' })
    expect(cleanCampaign({ name: 'A', bodyEn: 'x', bodyEs: 'y'.repeat(601) }, 'S')).toMatchObject({ ok: false, error: 'body_too_long', field: 'bodyEs' })
  })
})

describe('cleanAudienceFilter', () => {
  it('falls back to the defaults for junk', () => {
    expect(cleanAudienceFilter({ language: 'fr', lastPurchaseDays: -2, birthdayMonth: 13, salesperson: 'x', excludeCampaigns: ['no'] })).toEqual({
      language: 'all',
      lastPurchase: 'any',
      lastPurchaseDays: 90,
      pawnCustomers: false,
      openLayaway: false,
      birthdayMonth: null,
      salesperson: 'any',
      excludeCampaigns: [],
    })
  })

  it('keeps good values', () => {
    const id = '0b4c2d8e-1111-4222-8333-444455556666'
    expect(
      cleanAudienceFilter({ language: 'es', lastPurchase: 'not_within', lastPurchaseDays: 30, pawnCustomers: true, birthdayMonth: 2, salesperson: id, excludeCampaigns: [id, id] }),
    ).toMatchObject({ language: 'es', lastPurchase: 'not_within', lastPurchaseDays: 30, pawnCustomers: true, birthdayMonth: 2, salesperson: id, excludeCampaigns: [id] })
  })
})

describe('buildAudience', () => {
  it('keeps only who may get a marketing text, one per phone', () => {
    const res = buildAudience(
      [
        cust('a', '(813) 555-0101'),
        cust('b', '813.555.0101'), // same phone
        cust('c', '8135550102', { textConsent: 'not_asked' }),
        cust('d', '8135550103', { marketingOptIn: false }),
        cust('e', '8135550104', { isBanned: true }),
        cust('f', null),
        cust('g', '8135550105', { language: 'es' }),
        cust('h', '8135550106'),
      ],
      new Set(['8135550106']),
    )
    expect(res.rows).toEqual([
      { customer_id: 'a', phone: '+18135550101', language: 'en' },
      { customer_id: 'g', phone: '+18135550105', language: 'es' },
    ])
    expect(res.leftOut).toEqual({ shared_phone: 1, no_text_consent: 1, no_marketing: 1, banned: 1, no_phone: 1, already_sent: 1 })
    expect(res.cut).toBe(0)
  })

  it('cuts the list at the maximum and says how many', () => {
    const many = Array.from({ length: AUDIENCE_MAX + 3 }, (_, i) => cust(`c${i}`, `813${String(1000000 + i)}`))
    const res = buildAudience(many, new Set())
    expect(res.rows).toHaveLength(AUDIENCE_MAX)
    expect(res.cut).toBe(3)
  })
})

describe('sendVerdict', () => {
  const now = (extra: Partial<AudienceCustomer> = {}) => ({ ...cust('a', '8135550101', extra), deleted: false })
  it('passes the same customer, same phone, still yes', () => {
    expect(sendVerdict({ phone: '+18135550101' }, now())).toEqual({ ok: true })
  })
  it('skips a customer who said no since, changed phone or is gone', () => {
    expect(sendVerdict({ phone: '+18135550101' }, now({ textConsent: 'no' }))).toEqual({ ok: false, reason: 'no_text_consent' })
    expect(sendVerdict({ phone: '+18135550101' }, now({ phone: '8135550199' }))).toEqual({ ok: false, reason: 'phone_changed' })
    expect(sendVerdict({ phone: '+18135550101' }, null)).toEqual({ ok: false, reason: 'customer_gone' })
    expect(sendVerdict({ phone: '+18135550101' }, { ...now(), deleted: true })).toEqual({ ok: false, reason: 'customer_gone' })
  })
})

describe('money', () => {
  it('reads database numbers as cents', () => {
    expect(toCents('12.3400')).toBe(1234)
    expect(toCents('0.0200')).toBe(2)
    expect(toCents('-0.0450')).toBe(-5)
    expect(toCents(null)).toBeNull()
    expect(toCents('x')).toBeNull()
  })
  it('writes money and rates', () => {
    expect(moneyText(1234)).toBe('$12.34')
    expect(moneyText(-120)).toBe('-$1.20')
    expect(rateText('0.0200')).toBe('$0.02')
    expect(rateText('0.0150')).toBe('$0.015')
  })
  it('top-up amounts are whole dollars 10-1000', () => {
    expect(cleanTopup('50')).toBe(50)
    expect(cleanTopup('$1,000')).toBe(1000)
    expect(cleanTopup('9')).toBeNull()
    expect(cleanTopup('12.5')).toBeNull()
  })
  it('low balance: the store line, else Sol default; told once until a top-up', () => {
    expect(lowLine(null, '5.0000')).toBe(500)
    expect(lowLine('20', '5')).toBe(2000)
    expect(lowBalanceDue(400, 500, null)).toBe(true)
    expect(lowBalanceDue(400, 500, '2026-12-17T00:00:00Z')).toBe(false)
    expect(lowBalanceDue(600, 500, null)).toBe(false)
    expect(lowBalanceDue(0, 0, null)).toBe(false)
  })
})

describe('withBalanceAfter', () => {
  it('works the balance back from now, newest line first', async () => {
    const { withBalanceAfter } = await import('./model')
    expect(withBalanceAfter(1000, [{ amountCents: -200 }, { amountCents: 1500 }, { amountCents: -300 }]).map((x) => x.after)).toEqual([1000, 1200, -300])
  })
})
