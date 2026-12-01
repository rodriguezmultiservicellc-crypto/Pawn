import { describe, expect, it } from 'vitest'
import { planNightlySend, type NightlyTicket } from './nightly-plan'

const pawn = (id: string, loan = `loan-${id}`): NightlyTicket => ({ id, event_type: 'pawn_intake', source_id: loan })
const buy = (id: string): NightlyTicket => ({ id, event_type: 'buy_outright', source_id: `item-${id}` })

describe('planNightlySend', () => {
  it('sends every ticket LeadsOnline does not have yet', () => {
    expect(
      planNightlySend({ tickets: [pawn('a'), buy('b')], voidedPawns: new Set(), accepted: new Map() }),
    ).toEqual(['a', 'b'])
  })

  it('skips tickets already accepted', () => {
    expect(
      planNightlySend({
        tickets: [pawn('a'), buy('b')],
        voidedPawns: new Set(),
        accepted: new Map([['a', false], ['b', false]]),
      }),
    ).toEqual([])
  })

  it('sends a pawn again when it was voided after LeadsOnline took it', () => {
    expect(
      planNightlySend({
        tickets: [pawn('a', 'L1')],
        voidedPawns: new Set(['L1']),
        accepted: new Map([['a', false]]),
      }),
    ).toEqual(['a'])
  })

  it('does not resend a void LeadsOnline already has', () => {
    expect(
      planNightlySend({
        tickets: [pawn('a', 'L1')],
        voidedPawns: new Set(['L1']),
        accepted: new Map([['a', true]]),
      }),
    ).toEqual([])
  })

  it('a buy is never sent as a void', () => {
    expect(
      planNightlySend({
        tickets: [buy('b')],
        voidedPawns: new Set(['item-b']),
        accepted: new Map([['b', false]]),
      }),
    ).toEqual([])
  })
})
