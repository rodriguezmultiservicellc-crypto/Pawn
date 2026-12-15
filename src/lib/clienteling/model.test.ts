import { describe, expect, it } from 'vitest'
import {
  autoAssignVerdict,
  cleanDate,
  cleanPreferences,
  clientelingStaffIds,
  dateText,
  mayChangeSalesperson,
  salespersonHow,
} from './model'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

describe('autoAssignVerdict', () => {
  const ok = { moduleOn: true, customerId: 'c1', hasSalesperson: false, imported: false, canUse: true }

  it('assigns a customer with no salesperson to the clerk who rang them', () => {
    expect(autoAssignVerdict(ok)).toEqual({ assign: true })
  })

  it('refuses, saying why, in this order', () => {
    expect(autoAssignVerdict({ ...ok, moduleOn: false })).toEqual({ assign: false, why: 'module_off' })
    expect(autoAssignVerdict({ ...ok, customerId: null })).toEqual({ assign: false, why: 'no_customer' })
    expect(autoAssignVerdict({ ...ok, imported: true })).toEqual({ assign: false, why: 'imported' })
    expect(autoAssignVerdict({ ...ok, hasSalesperson: true })).toEqual({ assign: false, why: 'has_salesperson' })
    expect(autoAssignVerdict({ ...ok, canUse: false })).toEqual({ assign: false, why: 'no_permission' })
  })
})

describe('clientelingStaffIds: the mirror of the database\'s clienteling_is_staff()', () => {
  const row = (user_id: string | null, role: string, quick_intake_only = false) => ({ user_id, role, quick_intake_only })
  const canUse = (id: string) => ['owner', 'clerk', 'locked', 'both'].includes(id)

  it('this store: active staff who hold the key — never a client or a phone locked to quick intake', () => {
    const ids = clientelingStaffIds({
      store: [row('owner', 'owner'), row('clerk', 'pawn_clerk'), row('tech', 'repair_tech'), row('locked', 'pawn_clerk', true), row('portal', 'client'), row(null, 'manager')],
      hq: [],
      canUse,
    })
    expect(ids).toEqual(['owner', 'clerk'])
  })

  it('adds the chain admins of the HQ, who hold every key without a row at the store', () => {
    const ids = clientelingStaffIds({
      store: [row('clerk', 'pawn_clerk')],
      hq: [row('chain', 'chain_admin'), row('hq-manager', 'manager'), row('hq-locked', 'chain_admin', true)],
      canUse,
    })
    expect(ids).toEqual(['clerk', 'chain'])
  })

  it('a person with both rows is listed once', () => {
    const ids = clientelingStaffIds({ store: [row('both', 'manager')], hq: [row('both', 'chain_admin')], canUse })
    expect(ids).toEqual(['both'])
  })

  it('a chain admin with their own row at the store is judged by that row', () => {
    const hq = (id: string) => [row(id, 'chain_admin')]
    expect(clientelingStaffIds({ store: [row('tech', 'repair_tech')], hq: hq('tech'), canUse })).toEqual([])
    expect(clientelingStaffIds({ store: [row('locked', 'pawn_clerk', true)], hq: hq('locked'), canUse })).toEqual([])
    expect(clientelingStaffIds({ store: [row('portal', 'client')], hq: hq('portal'), canUse })).toEqual([])
    // No active row at the store (the lists hold active rows only): the HQ row counts.
    expect(clientelingStaffIds({ store: [], hq: hq('tech'), canUse })).toEqual(['tech'])
  })
})

describe('mayChangeSalesperson', () => {
  it('anyone with the CRM may take an unassigned customer or give away their own', () => {
    expect(mayChangeSalesperson({ current: null, userId: 'me', canManage: false })).toBe(true)
    expect(mayChangeSalesperson({ current: 'me', userId: 'me', canManage: false })).toBe(true)
  })

  it("someone else's customer needs the manage permission", () => {
    expect(mayChangeSalesperson({ current: 'ana', userId: 'me', canManage: false })).toBe(false)
    expect(mayChangeSalesperson({ current: 'ana', userId: 'me', canManage: true })).toBe(true)
  })
})

describe('salespersonHow', () => {
  it('says how a change by hand is recorded', () => {
    expect(salespersonHow({ current: null, to: 'me', userId: 'me' })).toBe('claimed')
    expect(salespersonHow({ current: 'me', to: 'ana', userId: 'me' })).toBe('handed_over')
    expect(salespersonHow({ current: 'me', to: null, userId: 'me' })).toBe('handed_over')
    expect(salespersonHow({ current: 'ana', to: 'me', userId: 'me' })).toBe('manager')
    expect(salespersonHow({ current: null, to: 'ana', userId: 'me' })).toBe('manager')
  })
})

describe('cleanDate', () => {
  it('takes an anniversary with or without a year', () => {
    expect(cleanDate({ kind: 'anniversary', label: '', month: '6', day: '14', year: '2015' })).toEqual({
      ok: true,
      value: { kind: 'anniversary', label: null, month: 6, day: 14, year: 2015 },
    })
    expect(cleanDate({ kind: 'anniversary', label: '  ', month: '6', day: '14', year: '' })).toEqual({
      ok: true,
      value: { kind: 'anniversary', label: null, month: 6, day: 14, year: null },
    })
  })

  it('another date needs a label', () => {
    expect(cleanDate({ kind: 'other', label: '', month: '3', day: '1', year: '' })).toEqual({ ok: false, error: 'label_required' })
    expect(cleanDate({ kind: 'other', label: ' Graduation ', month: '3', day: '1', year: '' })).toEqual({
      ok: true,
      value: { kind: 'other', label: 'Graduation', month: 3, day: 1, year: null },
    })
  })

  it('refuses a day the month does not have; February 29 is a real date', () => {
    expect(cleanDate({ kind: 'anniversary', label: '', month: '2', day: '30', year: '' })).toEqual({ ok: false, error: 'bad_date' })
    expect(cleanDate({ kind: 'anniversary', label: '', month: '4', day: '31', year: '' })).toEqual({ ok: false, error: 'bad_date' })
    expect(cleanDate({ kind: 'anniversary', label: '', month: '2', day: '29', year: '' }).ok).toBe(true)
    expect(cleanDate({ kind: 'anniversary', label: '', month: '2', day: '29', year: '2015' })).toEqual({ ok: false, error: 'bad_date' })
    expect(cleanDate({ kind: 'anniversary', label: '', month: '2', day: '29', year: '2016' }).ok).toBe(true)
  })

  it('refuses junk', () => {
    expect(cleanDate({ kind: 'wedding', label: '', month: '6', day: '14', year: '' })).toEqual({ ok: false, error: 'bad_kind' })
    expect(cleanDate({ kind: 'anniversary', label: '', month: '13', day: '1', year: '' })).toEqual({ ok: false, error: 'bad_date' })
    expect(cleanDate({ kind: 'anniversary', label: '', month: '6', day: '1.5', year: '' })).toEqual({ ok: false, error: 'bad_date' })
    expect(cleanDate({ kind: 'anniversary', label: '', month: '6', day: '1', year: '1800' })).toEqual({ ok: false, error: 'bad_date' })
    expect(cleanDate({ kind: 'other', label: 'x'.repeat(61), month: '6', day: '1', year: '' })).toEqual({ ok: false, error: 'label_too_long' })
  })
})

describe('cleanPreferences', () => {
  const blank = { ring_size: '', partner_name: '', partner_ring_size: '', metals: [], style_notes: '', budget_min: '', budget_max: '', no_followups: false }

  it('empty text becomes nothing', () => {
    expect(cleanPreferences(blank)).toEqual({
      ok: true,
      value: { ring_size: null, partner_name: null, partner_ring_size: null, metals: [], style_notes: null, budget_min: null, budget_max: null, no_followups: false },
    })
  })

  it('keeps what was typed, trimmed, and only metals it knows, once each', () => {
    const r = cleanPreferences({ ...blank, ring_size: ' 6.5 ', partner_name: ' Ana ', metals: ['gold', 'rose_gold', 'gold', 'plastic'], budget_min: '500', budget_max: '1,200.50', no_followups: true })
    expect(r).toEqual({
      ok: true,
      value: { ring_size: '6.5', partner_name: 'Ana', partner_ring_size: null, metals: ['gold', 'rose_gold'], style_notes: null, budget_min: 500, budget_max: 1200.5, no_followups: true },
    })
  })

  it('refuses a budget that is not money, or a maximum below the minimum', () => {
    expect(cleanPreferences({ ...blank, budget_min: 'abc' })).toEqual({ ok: false, error: 'bad_budget' })
    expect(cleanPreferences({ ...blank, budget_min: '-5' })).toEqual({ ok: false, error: 'bad_budget' })
    expect(cleanPreferences({ ...blank, budget_min: '10.999' })).toEqual({ ok: false, error: 'bad_budget' })
    expect(cleanPreferences({ ...blank, budget_min: '900', budget_max: '500' })).toEqual({ ok: false, error: 'budget_order' })
  })

  it('refuses text past its limit', () => {
    expect(cleanPreferences({ ...blank, ring_size: 'x'.repeat(21) })).toEqual({ ok: false, error: 'too_long' })
    expect(cleanPreferences({ ...blank, style_notes: 'x'.repeat(1001) })).toEqual({ ok: false, error: 'too_long' })
  })
})

describe('dateText', () => {
  it('writes the month by name, with the year when there is one', () => {
    expect(dateText({ month: 6, day: 14, year: 2015 }, MONTHS)).toBe('June 14, 2015')
    expect(dateText({ month: 2, day: 29, year: null }, MONTHS)).toBe('February 29')
  })
})
