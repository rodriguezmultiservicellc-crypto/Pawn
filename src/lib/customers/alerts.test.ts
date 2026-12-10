import { describe, expect, it } from 'vitest'
import { alertsFor, blockingFor, cleanAppliesTo, isBlocked, overrideCovers } from './alerts'

const a = (id: string, blocks: boolean, applies_to: string[]) => ({ id, blocks, applies_to })

describe('blockingFor', () => {
  const alerts = [a('b2', true, ['pawn', 'sale']), a('w1', false, ['pawn']), a('b1', true, ['layaway'])]

  it('only blocking alerts for the kind, sorted', () => {
    expect(blockingFor(alerts, false, 'pawn')).toEqual({ alertIds: ['b2'], banned: false })
    expect(blockingFor(alerts, false, 'layaway')).toEqual({ alertIds: ['b1'], banned: false })
    expect(isBlocked(blockingFor(alerts, false, 'repair'))).toBe(false)
  })

  it('a banned customer is blocked everywhere', () => {
    expect(isBlocked(blockingFor([], true, 'repair'))).toBe(true)
  })

  it('alertsFor keeps warnings too', () => {
    expect(alertsFor(alerts, 'pawn').map((x) => x.id)).toEqual(['b2', 'w1'])
  })
})

describe('overrideCovers', () => {
  const now = new Date('2026-12-10T15:00:00Z')
  const o = {
    kind: 'pawn',
    alert_ids: ['b1', 'b2'],
    banned: true,
    used_at: null,
    created_at: '2026-12-10T14:45:00Z',
  }

  it('covers what it saw', () => {
    expect(overrideCovers(o, { alertIds: ['b2'], banned: true }, 'pawn', now)).toBe(true)
  })

  it('not another kind of transaction', () => {
    expect(overrideCovers(o, { alertIds: ['b2'], banned: false }, 'sale', now)).toBe(false)
  })

  it('not an alert added after it', () => {
    expect(overrideCovers(o, { alertIds: ['b2', 'b9'], banned: false }, 'pawn', now)).toBe(false)
  })

  it('not a ban it did not see', () => {
    expect(overrideCovers({ ...o, banned: false }, { alertIds: [], banned: true }, 'pawn', now)).toBe(false)
  })

  it('not once used, not after 30 minutes', () => {
    expect(overrideCovers({ ...o, used_at: '2026-12-10T14:50:00Z' }, { alertIds: [], banned: false }, 'pawn', now)).toBe(false)
    expect(
      overrideCovers({ ...o, created_at: '2026-12-10T14:29:00Z' }, { alertIds: [], banned: false }, 'pawn', now),
    ).toBe(false)
  })
})

describe('cleanAppliesTo', () => {
  it('known kinds once, in order', () => {
    expect(cleanAppliesTo(['sale', 'pawn', 'sale', 'x'])).toEqual(['pawn', 'sale'])
    expect(cleanAppliesTo('pawn')).toEqual([])
  })
})
