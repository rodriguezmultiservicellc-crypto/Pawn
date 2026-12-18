import { describe, expect, it } from 'vitest'
import {
  hasBench,
  parseMoney,
  sendoutDue,
  sendoutErrorCode,
  sendoutErrorItem,
  startWeight,
  workshopModeOf,
} from './sendout'

describe('sendoutErrorCode', () => {
  it('keeps a known code and drops its detail', () => {
    expect(sendoutErrorCode('repair_sendout_item_already_out:2')).toBe('repair_sendout_item_already_out')
    expect(sendoutErrorCode('repair_at_workshop')).toBe('repair_at_workshop')
  })
  it('turns anything else into failed', () => {
    expect(sendoutErrorCode('duplicate key value violates…')).toBe('failed')
    expect(sendoutErrorCode(null)).toBe('failed')
  })
  it('reads the item number', () => {
    expect(sendoutErrorItem('repair_sendout_weight_required:3')).toBe(3)
    expect(sendoutErrorItem('repair_sendout_ticket_status:ready')).toBeNull()
  })
})

describe('sendoutDue', () => {
  it('only an open send-out with a date is due', () => {
    expect(sendoutDue(null, '2026-12-19')).toBe('none')
    expect(sendoutDue('2026-12-01', '2026-12-19', 'returned')).toBe('none')
  })
  it('late, soon (today + 2 days), ok', () => {
    expect(sendoutDue('2026-12-18', '2026-12-19')).toBe('late')
    expect(sendoutDue('2026-12-19', '2026-12-19')).toBe('soon')
    expect(sendoutDue('2026-12-21', '2026-12-19')).toBe('soon')
    expect(sendoutDue('2026-12-22', '2026-12-19')).toBe('ok')
  })
  it('crosses a month', () => expect(sendoutDue('2027-01-01', '2026-12-30')).toBe('soon'))
})

describe('parseMoney', () => {
  it('blank = null, bad = undefined', () => {
    expect(parseMoney('')).toBeNull()
    expect(parseMoney('  ')).toBeNull()
    expect(parseMoney('abc')).toBeUndefined()
    expect(parseMoney('1.234')).toBeUndefined()
    expect(parseMoney('-5')).toBeUndefined()
  })
  it('reads dollars', () => {
    expect(parseMoney('$1,250.5')).toBe(1250.5)
    expect(parseMoney('40')).toBe(40)
  })
})

describe('mode and weights', () => {
  it('unknown mode = in_house; send_out has no bench', () => {
    expect(workshopModeOf('x')).toBe('in_house')
    expect(hasBench(workshopModeOf('send_out'))).toBe(false)
    expect(hasBench('both')).toBe(true)
  })
  it('starts from the weigh-in, else intake', () => {
    expect(startWeight({ received_weight_grams: 3.2, weight_grams: 3 })).toBe(3.2)
    expect(startWeight({ received_weight_grams: null, weight_grams: 3 })).toBe(3)
    expect(startWeight({ received_weight_grams: null, weight_grams: null })).toBeNull()
  })
})
