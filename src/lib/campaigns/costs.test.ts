import { describe, expect, it } from 'vitest'
import {
  campaignCost,
  carrierShare,
  dayDue,
  parseTwilioMessage,
  parseUsage,
  readyToRecord,
  toUnits,
  unitsText,
  unitsToDecimal,
  utcDay,
  type CampaignDayRow,
  type CostDay,
} from './costs'

describe('units', () => {
  it('reads Twilio prices as positive costs, keeping four decimals', () => {
    expect(toUnits('-0.00830')).toBe(83)
    expect(toUnits('0.0083')).toBe(83)
    expect(toUnits('-0.04150')).toBe(415)
    expect(toUnits('0.025')).toBe(250)
    expect(toUnits(null)).toBeNull()
    expect(toUnits('abc')).toBeNull()
  })
  it('writes units back', () => {
    expect(unitsToDecimal(83)).toBe('0.0083')
    expect(unitsToDecimal(12345)).toBe('1.2345')
    expect(unitsToDecimal(-250)).toBe('-0.0250')
    expect(unitsText(12345)).toBe('$1.23')
    expect(unitsText(83, 4)).toBe('$0.0083')
    expect(unitsText(-500)).toBe('-$0.05')
  })
})

describe('parseTwilioMessage', () => {
  it('reads segments, price and status', () => {
    expect(parseTwilioMessage({ num_segments: '3', price: '-0.02490', price_unit: 'USD', status: 'delivered' })).toEqual({
      parts: 3,
      priceUnits: 249,
      status: 'delivered',
    })
  })
  it('a price not set yet is null', () => {
    expect(parseTwilioMessage({ num_segments: '1', price: null, price_unit: 'USD', status: 'sent' }).priceUnits).toBeNull()
  })
  it('never adds another currency to dollars', () => {
    expect(parseTwilioMessage({ num_segments: '1', price: '-0.05', price_unit: 'EUR', status: 'delivered' }).priceUnits).toBeNull()
  })
  it('junk is null', () => {
    expect(parseTwilioMessage({ num_segments: 'x' })).toEqual({ parts: null, priceUnits: null, status: null })
    expect(parseTwilioMessage(null)).toEqual({ parts: null, priceUnits: null, status: null })
  })
})

describe('readyToRecord', () => {
  const now = new Date('2026-12-18T12:00:00Z')
  it('records a text with its price at once', () => {
    expect(readyToRecord({ parts: 1, priceUnits: 83, status: 'delivered' }, '2026-12-18T11:00:00Z', now)).toBe(true)
  })
  it('waits for the price up to 48 hours', () => {
    expect(readyToRecord({ parts: 1, priceUnits: null, status: 'sent' }, '2026-12-17T12:00:01Z', now)).toBe(false)
    expect(readyToRecord({ parts: 1, priceUnits: null, status: 'failed' }, '2026-12-16T12:00:00Z', now)).toBe(true)
  })
})

describe('parseUsage', () => {
  it('reads the first record', () => {
    expect(parseUsage({ usage_records: [{ count: '120', count_unit: 'segments', price: '1.00', price_unit: 'usd' }] })).toEqual({
      count: 120,
      countUnit: 'segments',
      priceUnits: 10000,
    })
  })
  it('takes the segments when Twilio gives them (the live answer, 2026-12-18)', () => {
    expect(
      parseUsage({ usage_records: [{ count: '40', count_unit: 'messages', usage: '95', usage_unit: 'segments', price: '0.78850', price_unit: 'usd' }] }),
    ).toEqual({ count: 95, countUnit: 'segments', priceUnits: 7885 })
  })
  it('a day with no usage is zero', () => {
    expect(parseUsage({ usage_records: [] })).toEqual({ count: 0, countUnit: null, priceUnits: 0 })
  })
  it('an answer without a list is unreadable', () => {
    expect(parseUsage({})).toBeNull()
    expect(parseUsage(null)).toBeNull()
  })
})

describe('days', () => {
  const now = new Date('2026-12-18T05:00:00Z')
  it('uses the UTC day', () => {
    expect(utcDay('2026-12-17T23:30:00-05:00')).toBe('2026-12-18')
  })
  it('reads only a day that is over, not too old, and rereads for 3 days', () => {
    expect(dayDue('2026-12-18', null, now)).toBe(false)
    expect(dayDue('2026-12-17', null, now)).toBe(true)
    expect(dayDue('2026-11-01', null, now)).toBe(false)
    expect(dayDue('2026-12-15', '2026-12-17T00:00:00Z', now)).toBe(true)
    expect(dayDue('2026-12-10', '2026-12-15T00:00:00Z', now)).toBe(false)
  })
})

describe('carrierShare', () => {
  const day: CostDay = { outboundCount: 200, outboundUnit: 'segments', carrierFeesUnits: 8000 }
  it('shares the day by parts when Twilio counts segments', () => {
    expect(carrierShare(day, { texts: 50, parts: 100 })).toBe(4000)
  })
  it('shares by texts when Twilio counts messages', () => {
    expect(carrierShare({ ...day, outboundUnit: 'messages' }, { texts: 50, parts: 100 })).toBe(2000)
  })
  it('never more than the whole day', () => {
    expect(carrierShare(day, { texts: 300, parts: 400 })).toBe(8000)
  })
  it('unknown when the unit or the day is unknown', () => {
    expect(carrierShare({ ...day, outboundUnit: 'calls' }, { texts: 1, parts: 1 })).toBeNull()
    expect(carrierShare(undefined, { texts: 1, parts: 1 })).toBeNull()
    expect(carrierShare({ ...day, carrierFeesUnits: null }, { texts: 1, parts: 1 })).toBeNull()
  })
  it('no fees is zero', () => {
    expect(carrierShare({ outboundCount: 0, outboundUnit: null, carrierFeesUnits: 0 }, { texts: 1, parts: 1 })).toBe(0)
  })
})

describe('campaignCost', () => {
  const row = (over: Partial<CampaignDayRow>): CampaignDayRow => ({
    day: '2026-12-17',
    texts: 1,
    checked: 1,
    chargedUnits: 250,
    chargedCheckedUnits: 250,
    twilioUnits: 83,
    checkedParts: 1,
    undercounted: 0,
    overcounted: 0,
    ...over,
  })
  const days = new Map<string, CostDay>([['2026-12-17', { outboundCount: 8, outboundUnit: 'segments', carrierFeesUnits: 320 }]])

  it('the Luna Azul case: Twilio counted more parts than Sol charged', () => {
    // two texts charged 1 part each; Twilio counted 1 and 5
    const r = campaignCost([row({ texts: 2, checked: 2, chargedUnits: 500, chargedCheckedUnits: 500, twilioUnits: 83 + 415, checkedParts: 6, undercounted: 1 })], days)
    expect(r.undercounted).toBe(1)
    expect(r.carrierUnits).toBe(240) // 320 × 6 / 8
    expect(r.costUnits).toBe(83 + 415 + 240)
    expect(r.marginUnits).toBe(500 - 738)
    expect(r.complete).toBe(true)
  })
  it('margin over the checked texts only; waiting ones are counted', () => {
    const r = campaignCost([row({ texts: 2, checked: 1, chargedUnits: 500 })], days)
    expect(r.waiting).toBe(1)
    expect(r.chargedUnits).toBe(500)
    expect(r.marginUnits).toBe(250 - (83 + 40))
    expect(r.complete).toBe(false)
  })
  it('a day without Twilio usage makes the cost unknown, never zero', () => {
    const r = campaignCost([row({}), row({ day: '2026-12-16' })], days)
    expect(r.carrierUnits).toBeNull()
    expect(r.costUnits).toBeNull()
    expect(r.marginUnits).toBeNull()
    expect(r.complete).toBe(false)
  })
  it('a day with nothing read yet needs no usage', () => {
    const r = campaignCost([row({ day: '2026-12-16', checked: 0, chargedCheckedUnits: 0, twilioUnits: 0, checkedParts: 0 })], days)
    expect(r.carrierUnits).toBe(0)
    expect(r.complete).toBe(false)
  })
  it('no text read back yet: cost and margin unknown, never $0 (Christmas Sale, 2026-12-18)', () => {
    const r = campaignCost([row({ checked: 0, chargedCheckedUnits: 0, twilioUnits: 0, checkedParts: 0 })], days)
    expect(r.waiting).toBe(1)
    expect(r.costUnits).toBeNull()
    expect(r.marginUnits).toBeNull()
  })
})
