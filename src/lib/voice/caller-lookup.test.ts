import { describe, expect, it } from 'vitest'
import { callerSummary, layawayByNameAnswer, layawayByNumberAnswer, layawayNumberKeys, searchableName, voiceName, type CallerLayaway, type CallerRepair } from './caller-lookup'

const L = (o: Partial<CallerLayaway>): CallerLayaway => ({
  id: 'l1',
  status: 'active',
  balance_remaining: '437.5000',
  first_payment_due: '2026-12-30',
  layaway_number: 'L-000042',
  tracking_number: '41200',
  ...o,
})
const R = (o: Partial<CallerRepair>): CallerRepair => ({
  ticket_number: 'RT-000007',
  tracking_number: '41025',
  status: 'in_progress',
  item_description: '14K chain, clasp',
  title: null,
  balance_due: '35.0000',
  ...o,
})

describe('names', () => {
  it('ignores case, accents and extra spaces (mirrors voice_name_key)', () => {
    expect(voiceName('  Éddy  Rodríguez-Pérez ')).toBe('eddy rodriguez perez')
  })
  it('needs a full name to search', () => {
    expect(searchableName('Eddy')).toBeNull()
    expect(searchableName('Al Bo')).toBe('al bo')
  })
})

describe('layaway numbers', () => {
  it('reads L-000042, 42 and an envelope', () => {
    expect(layawayNumberKeys('L-000042')).toMatchObject({ layaway: 'L-000042' })
    expect(layawayNumberKeys('42')).toMatchObject({ layaway: 'L-000042' })
    expect(layawayNumberKeys('41200')?.envelopes).toContain('41200')
  })
})

describe('layaway answers', () => {
  it('gives the balance only for an open layaway', () => {
    const a = layawayByNumberAnswer([L({})])
    expect(a).toMatchObject({ found: true, status: 'open', balance_due: '$437.50' })
  })
  it('never describes a layaway that is not open', () => {
    for (const status of ['completed', 'cancelled', 'defaulted']) {
      const a = layawayByNumberAnswer([L({ status })])
      expect(a.status).toBe('not_open')
      expect(a.balance_due).toBeUndefined()
      expect(a.say).not.toMatch(/paid|cancel|default/i)
      expect(a.say).toContain('full name')
    }
    expect(layawayByNumberAnswer([]).status).toBe('not_open')
  })
  it('by name: one open = balance; several = ask the number; none = message', () => {
    expect(layawayByNameAnswer([L({}), L({ id: 'x', status: 'completed' })]).status).toBe('open')
    expect(layawayByNameAnswer([L({}), L({ id: 'x' })]).status).toBe('several')
    expect(layawayByNameAnswer([L({ status: 'completed' })]).status).toBe('no_name_match')
  })
})

describe('by the caller’s phone', () => {
  it('unknown phone: asks for a number', () => {
    expect(callerSummary(0, [R({})], [L({})])).toMatchObject({ found: false })
  })
  it('lists only open repairs and open layaways, never pawns', () => {
    const s = callerSummary(1, [R({}), R({ tracking_number: '1', status: 'picked_up' }), R({ tracking_number: '2', status: 'ready' })], [L({}), L({ id: 'c', status: 'cancelled', layaway_number: 'L-000001' })])
    expect(s.repairs).toHaveLength(2)
    expect(s.repairs[0]).toContain('41025')
    expect(s.repairs[0]).toContain('$35.00')
    expect(s.repairs[1]).toContain('ready for pickup')
    expect(s.layaways).toEqual(['Layaway L-000042: open; balance left $437.50.'])
    expect(s.say).toContain('Never mention pawn')
  })
  it('a customer with nothing open', () => {
    expect(callerSummary(1, [R({ status: 'picked_up' })], []).say).toContain('no open repairs or layaways')
  })
})
