import { describe, expect, it } from 'vitest'
import {
  OPEN_STAGES,
  OPP_STAGES,
  canMoveStage,
  cents,
  cleanLostReason,
  cleanOpportunity,
  isOpenStage,
  mayActOnOpportunity,
  needsNextStep,
  opportunityRefusal,
  ownerTotals,
  pipelineColumns,
  pipelineFilter,
} from './opportunities'

const staff = new Set(['me', 'ana'])

describe('stages', () => {
  it('the open stages are the first four, in order', () => {
    expect(OPEN_STAGES).toEqual(['new', 'contacted', 'appointment', 'quoted'])
    expect(OPP_STAGES.slice(0, 4)).toEqual([...OPEN_STAGES])
    expect(isOpenStage('quoted')).toBe(true)
    expect(isOpenStage('won')).toBe(false)
    expect(isOpenStage('nonsense')).toBe(false)
  })

  it('an open stage moves to any other stage, forward or back', () => {
    expect(canMoveStage('new', 'quoted')).toBe(true)
    expect(canMoveStage('quoted', 'new')).toBe(true)
    expect(canMoveStage('contacted', 'won')).toBe(true)
    expect(canMoveStage('contacted', 'lost')).toBe(true)
  })

  it('nothing moves to where it is, out of a closed stage, or to a made-up stage', () => {
    expect(canMoveStage('new', 'new')).toBe(false)
    expect(canMoveStage('won', 'new')).toBe(false)
    expect(canMoveStage('lost', 'won')).toBe(false)
    expect(canMoveStage('new', 'done')).toBe(false)
    expect(canMoveStage('done', 'new')).toBe(false)
  })
})

describe('cleanOpportunity', () => {
  const ok = { title: ' Engagement ring ', kind: 'bridal', source: 'walk_in', estimated_value: '', expected_on: '' }

  it('trims, and leaves the optional fields empty', () => {
    expect(cleanOpportunity(ok)).toEqual({
      ok: true,
      value: { title: 'Engagement ring', kind: 'bridal', source: 'walk_in', estimated_value: null, expected_on: null },
    })
  })

  it('reads dollars typed the usual ways', () => {
    const v = (s: string) => cleanOpportunity({ ...ok, estimated_value: s })
    expect(v('4500')).toMatchObject({ ok: true, value: { estimated_value: 4500 } })
    expect(v('$4,500.50')).toMatchObject({ ok: true, value: { estimated_value: 4500.5 } })
    expect(v(' 0 ')).toMatchObject({ ok: true, value: { estimated_value: 0 } })
    expect(v('99999999.99')).toMatchObject({ ok: true, value: { estimated_value: 99999999.99 } })
  })

  it('refuses a value that is not dollars and cents, or too large', () => {
    for (const bad of ['abc', '-5', '4.505', '1e5', '100000000', '4,50', '.']) {
      expect(cleanOpportunity({ ...ok, estimated_value: bad })).toEqual({ ok: false, error: 'bad_value' })
    }
  })

  it('refuses each bad field with its own code', () => {
    expect(cleanOpportunity({ ...ok, title: '  ' })).toEqual({ ok: false, error: 'opp_title_required' })
    expect(cleanOpportunity({ ...ok, title: 'x'.repeat(121) })).toEqual({ ok: false, error: 'opp_title_too_long' })
    expect(cleanOpportunity({ ...ok, kind: 'ring' })).toEqual({ ok: false, error: 'bad_opp_kind' })
    expect(cleanOpportunity({ ...ok, source: 'tv' })).toEqual({ ok: false, error: 'bad_opp_source' })
    expect(cleanOpportunity({ ...ok, expected_on: '2026-02-30' })).toEqual({ ok: false, error: 'bad_expected_date' })
    expect(cleanOpportunity({ ...ok, expected_on: '1999-12-31' })).toEqual({ ok: false, error: 'bad_expected_date' })
  })

  it('keeps a real day', () => {
    expect(cleanOpportunity({ ...ok, expected_on: '2027-02-14' })).toMatchObject({ ok: true, value: { expected_on: '2027-02-14' } })
  })
})

describe('cleanLostReason', () => {
  it('needs words, at most 300 characters', () => {
    expect(cleanLostReason('  ')).toEqual({ ok: false, error: 'lost_reason_required' })
    expect(cleanLostReason('x'.repeat(301))).toEqual({ ok: false, error: 'lost_reason_too_long' })
    expect(cleanLostReason(' Bought elsewhere ')).toEqual({ ok: true, value: 'Bought elsewhere' })
  })
})

describe('who may act', () => {
  const base = { userId: 'me', canManage: false, activeStaff: staff }

  it('the owner, anyone when nobody has it or its owner left, a manager', () => {
    expect(mayActOnOpportunity({ ...base, ownerId: 'me' })).toBe(true)
    expect(mayActOnOpportunity({ ...base, ownerId: null })).toBe(true)
    expect(mayActOnOpportunity({ ...base, ownerId: 'gone' })).toBe(true)
    expect(mayActOnOpportunity({ ...base, ownerId: 'ana' })).toBe(false)
    expect(mayActOnOpportunity({ ...base, ownerId: 'ana', canManage: true })).toBe(true)
  })

  it('refuses in order: closed, changed since the page, not allowed', () => {
    const a = { ...base, stage: 'new', ownerId: 'me', expectedStage: 'new', expectedOwnerId: 'me' }
    expect(opportunityRefusal(a)).toBeNull()
    expect(opportunityRefusal({ ...a, stage: 'won' })).toBe('opp_closed')
    expect(opportunityRefusal({ ...a, stage: 'quoted' })).toBe('opp_changed')
    expect(opportunityRefusal({ ...a, ownerId: 'ana' })).toBe('opp_changed')
    expect(opportunityRefusal({ ...a, ownerId: 'ana', expectedOwnerId: 'ana' })).toBe('not_allowed')
  })

  it('a manager with a stale page is refused too', () => {
    expect(
      opportunityRefusal({ ...base, canManage: true, stage: 'quoted', ownerId: 'ana', expectedStage: 'new', expectedOwnerId: 'ana' }),
    ).toBe('opp_changed')
  })
})

describe('the Pipeline', () => {
  const row = (id: string, stage: string, owner: string | null, value: number | null, expected: string | null, kind = 'bridal') => ({
    id,
    stage,
    owner_id: owner,
    estimated_value: value,
    expected_on: expected,
    kind,
    created_at: `2026-12-0${id}T10:00:00Z`,
  })
  const rows = [
    row('1', 'new', 'me', 1000.1, null),
    row('2', 'new', 'ana', 2000.2, '2027-01-05'),
    row('3', 'quoted', null, null, '2026-12-20', 'custom'),
    row('4', 'new', 'gone', 0.2, '2026-12-25'),
    row('5', 'won', 'me', 9999, null),
  ]

  it('adds money in whole cents', () => {
    expect(cents(1000.1)).toBe(100010)
    expect(cents(null)).toBe(0)
    expect(cents(0.1) + cents(0.2)).toBe(30)
  })

  it('one column per open stage, in order; closed ones are left out', () => {
    const cols = pipelineColumns(rows)
    expect(cols.map((c) => c.stage)).toEqual(['new', 'contacted', 'appointment', 'quoted'])
    expect(cols[0].rows.map((r) => r.id)).toEqual(['4', '2', '1'])
    expect(cols[0].count).toBe(3)
    expect(cols[0].valueCents).toBe(100010 + 200020 + 20)
    expect(cols[1].rows).toEqual([])
    expect(cols[3].rows.map((r) => r.id)).toEqual(['3'])
  })

  it('"mine" is what I have and what nobody has (or its owner left)', () => {
    const mine = pipelineFilter(rows, { who: 'mine', kind: '', userId: 'me', activeStaff: staff })
    expect(mine.map((r) => r.id)).toEqual(['1', '3', '4', '5'])
    expect(pipelineFilter(rows, { who: 'all', kind: '', userId: 'me', activeStaff: staff })).toHaveLength(5)
    expect(pipelineFilter(rows, { who: 'all', kind: 'custom', userId: 'me', activeStaff: staff }).map((r) => r.id)).toEqual(['3'])
  })

  it('needs a next step: my open ones with no open follow-up', () => {
    expect(needsNextStep(rows, new Set<string>(), 'me').map((r) => r.id)).toEqual(['1'])
    expect(needsNextStep(rows, new Set(['1']), 'me')).toEqual([])
    expect(needsNextStep(rows, new Set<string>(), 'ana').map((r) => r.id)).toEqual(['2'])
  })

  it('totals per owner count open ones only; nobody is its own line', () => {
    const t = ownerTotals(rows)
    expect(t.byOwner.get('me')).toEqual({ open: 1, valueCents: 100010 })
    expect(t.byOwner.get('ana')).toEqual({ open: 1, valueCents: 200020 })
    expect(t.byOwner.get('gone')).toEqual({ open: 1, valueCents: 20 })
    expect(t.nobody).toEqual({ open: 1, valueCents: 0 })
  })
})
