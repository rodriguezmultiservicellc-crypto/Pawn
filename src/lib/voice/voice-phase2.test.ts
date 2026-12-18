import { describe, expect, it } from 'vitest'
import { cleanTransferSchedule, readTransferSchedule, shopClock, transferNumberAt } from './transfer-schedule'
import { phoneDigits10, pickRepair, repairAnswer, repairNumberKeys, type RepairForAnswer } from './repair-answer'

const TZ = 'America/New_York'
// Thursday 2026-12-17 15:30 in New York = 20:30 UTC.
const THU_1530 = Date.parse('2026-12-17T20:30:00Z')
const THU_2000 = Date.parse('2026-12-18T01:00:00Z')
const SAT_1000 = Date.parse('2026-12-19T15:00:00Z')

describe('transfer schedule', () => {
  it('cleans typed rules', () => {
    const r = cleanTransferSchedule([{ days: ['mon', 'tue', 'xx'], from: '09:00', to: '18:00', number: '(813) 555-0929' }], '+12707477479')
    expect(r).toEqual({ ok: true, rules: [{ days: ['mon', 'tue'], from: '09:00', to: '18:00', number: '+18135550929' }] })
  })
  it('refuses bad rows, naming the row', () => {
    expect(cleanTransferSchedule([{ days: [], from: '09:00', to: '10:00', number: '8135550929' }], null)).toEqual({ ok: false, error: 'schedule_days', row: 1 })
    expect(cleanTransferSchedule([{ days: ['mon'], from: '18:00', to: '09:00', number: '8135550929' }], null)).toEqual({ ok: false, error: 'schedule_time', row: 1 })
    expect(cleanTransferSchedule([{ days: ['mon'], from: '9:00', to: '10:00', number: '8135550929' }], null)).toMatchObject({ error: 'schedule_time' })
    expect(cleanTransferSchedule([{ days: ['mon'], from: '09:00', to: '10:00', number: '12' }], null)).toMatchObject({ error: 'schedule_number' })
    expect(cleanTransferSchedule([{ days: ['mon'], from: '09:00', to: '10:00', number: '270 747 7479' }], '+12707477479')).toMatchObject({ error: 'schedule_is_ai' })
    expect(cleanTransferSchedule(Array.from({ length: 15 }, () => ({})), null)).toMatchObject({ error: 'schedule_too_long' })
  })
  it('reads the store clock in its timezone', () => {
    expect(shopClock(THU_1530, TZ)).toEqual({ day: 'thu', hhmm: '15:30' })
    expect(shopClock(THU_2000, TZ)).toEqual({ day: 'thu', hhmm: '20:00' })
  })
  it('picks the first rule that holds, else the default', () => {
    const rules = readTransferSchedule([
      { days: ['mon', 'tue', 'wed', 'thu', 'fri'], from: '09:00', to: '18:00', number: '+18135550929' },
      { days: ['thu'], from: '15:00', to: '16:00', number: '+18135550001' },
      { days: ['sat'], from: '10:00', to: '14:00', number: '+18135550002' },
      { junk: true },
    ])
    expect(rules).toHaveLength(3)
    expect(transferNumberAt(rules, '+18138763119', THU_1530, TZ)).toBe('+18135550929')
    expect(transferNumberAt(rules, '+18138763119', THU_2000, TZ)).toBe('+18138763119')
    expect(transferNumberAt(rules, null, SAT_1000, TZ)).toBe('+18135550002')
    expect(transferNumberAt([], '+18138763119', SAT_1000, TZ)).toBe('+18138763119')
  })
  it('the end time is not included', () => {
    const rules = readTransferSchedule([{ days: ['thu'], from: '09:00', to: '15:30', number: '+18135550929' }])
    expect(transferNumberAt(rules, null, THU_1530, TZ)).toBeNull()
  })
})

const T = (o: Partial<RepairForAnswer>): RepairForAnswer => ({
  id: 'a',
  status: 'in_progress',
  created_at: '2026-12-01T00:00:00Z',
  item_description: '14K gold ring, size from 7 to 8',
  title: 'Sizing',
  balance_due: '45.5000',
  customer_id: 'c1',
  ...o,
})

describe('repair status by phone', () => {
  it('reads a spoken number every stored way', () => {
    expect(repairNumberKeys('41025')).toEqual({ envelopes: ['41025'], ticket: 'RT-041025' })
    expect(repairNumberKeys('RT-000123')).toEqual({ envelopes: ['RT000123', '000123', '123', '0123'], ticket: 'RT-000123' })
    expect(repairNumberKeys('42')?.envelopes).toEqual(['42', '0042'])
    expect(repairNumberKeys('A-17')).toEqual({ envelopes: ['A17'], ticket: null })
    expect(repairNumberKeys('  ')).toBeNull()
  })
  it('picks the open ticket, else the newest closed one', () => {
    expect(pickRepair([])).toBe('none')
    expect(pickRepair([T({ status: 'voided' })])).toBe('none')
    expect(pickRepair([T({ id: 'old', status: 'picked_up' }), T({ id: 'new', status: 'ready' })])).toMatchObject({ id: 'new' })
    expect(pickRepair([T({ id: '1' }), T({ id: '2', status: 'ready' })])).toBe('several')
    expect(
      pickRepair([T({ id: 'a', status: 'picked_up', created_at: '2026-01-01' }), T({ id: 'b', status: 'picked_up', created_at: '2026-06-01' })]),
    ).toMatchObject({ id: 'b' })
  })
  it('a stranger hears only ready / not ready / picked up', () => {
    const a = repairAnswer(T({ status: 'ready' }), false)
    expect(a).toMatchObject({ found: true, status: 'ready', caller_is_customer: false })
    expect(a.item).toBeUndefined()
    expect(a.balance_due).toBeUndefined()
    expect(a.say).not.toContain('gold')
    expect(a.say).not.toContain('$')
    expect(repairAnswer(T({ status: 'needs_parts' }), false).status).toBe('in_progress')
    expect(repairAnswer(T({ status: 'abandoned' }), false).status).toBe('call_store')
    expect(repairAnswer('none', false).status).toBe('not_found')
  })
  it('the customer’s own phone also hears the item and the balance', () => {
    const a = repairAnswer(T({ status: 'ready' }), true)
    expect(a).toMatchObject({ caller_is_customer: true, item: '14K gold ring, size from 7 to 8', balance_due: '$45.50' })
    expect(a.say).toContain('$45.50')
    expect(repairAnswer(T({ status: 'awaiting_approval', balance_due: null }), true)).toMatchObject({ waiting_for_approval: true, status: 'in_progress' })
    expect(repairAnswer(T({ status: 'picked_up' }), true).balance_due).toBeUndefined()
  })
  it('phone digits', () => {
    expect(phoneDigits10('+1 (813) 647-5237')).toBe('8136475237')
    expect(phoneDigits10('123')).toBeNull()
  })
})
