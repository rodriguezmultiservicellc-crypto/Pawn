import { describe, expect, it } from 'vitest'
import { customerIdsWithMerged, decideDocumentDelete } from './retention'

describe('decideDocumentDelete', () => {
  it('allows when the customer has no holds at all', () => {
    expect(
      decideDocumentDelete({ gate: { canDelete: true }, otherLiveSameKind: 0 }),
    ).toEqual({ allow: true })
  })

  it('blocks the LAST id scan while a loan is active', () => {
    expect(
      decideDocumentDelete({
        gate: { canDelete: false, reasons: ['active_loan'], blockedUntil: null },
        otherLiveSameKind: 0,
      }),
    ).toEqual({ allow: false, error: 'delete_blocked:active_loan:' })
  })

  it('blocks the last scan inside the retention window and reports the date', () => {
    expect(
      decideDocumentDelete({
        gate: {
          canDelete: false,
          reasons: ['pawn_retention_window', 'buy_retention_window'],
          blockedUntil: '2029-11-11',
        },
        otherLiveSameKind: 0,
      }),
    ).toEqual({
      allow: false,
      error: 'delete_blocked:pawn_retention_window,buy_retention_window:2029-11-11',
    })
  })

  it('allows removing a replaced scan while a hold is running', () => {
    expect(
      decideDocumentDelete({
        gate: { canDelete: false, reasons: ['active_loan'], blockedUntil: null },
        otherLiveSameKind: 1,
      }),
    ).toEqual({ allow: true })
  })

  it('reasons that only block deleting the CUSTOMER do not hold documents', () => {
    expect(
      decideDocumentDelete({
        gate: {
          canDelete: false,
          reasons: ['active_repair', 'active_layaway', 'unspent_store_credit', 'open_consignment'],
          blockedUntil: null,
        },
        otherLiveSameKind: 0,
      }),
    ).toEqual({ allow: true })
  })

  it('reports only the document-hold reasons when mixed', () => {
    expect(
      decideDocumentDelete({
        gate: {
          canDelete: false,
          reasons: ['active_repair', 'active_loan'],
          blockedUntil: null,
        },
        otherLiveSameKind: 0,
      }),
    ).toEqual({ allow: false, error: 'delete_blocked:active_loan:' })
  })

  it('a check that could not be read holds the last scan (never "nothing found")', () => {
    expect(
      decideDocumentDelete({
        gate: { canDelete: false, reasons: ['check_failed'], blockedUntil: null },
        otherLiveSameKind: 0,
      }),
    ).toEqual({ allow: false, error: 'delete_blocked:check_failed:' })
  })
})

describe('customerIdsWithMerged', () => {
  /** loser → the record it was merged into. */
  const loader = (mergedInto: Record<string, string>) => async (ids: string[]) =>
    Object.entries(mergedInto)
      .filter(([, winner]) => ids.includes(winner))
      .map(([loser]) => loser)

  it('is only the customer when nothing was merged into it', async () => {
    expect(await customerIdsWithMerged('kept', loader({}))).toEqual(['kept'])
  })

  it('adds the records merged into the customer', async () => {
    expect(
      (await customerIdsWithMerged('kept', loader({ dup1: 'kept', dup2: 'kept', other: 'x' }))).sort(),
    ).toEqual(['dup1', 'dup2', 'kept'])
  })

  it('follows a merge of a merge (A into B, then B into the kept record)', async () => {
    expect(
      (await customerIdsWithMerged('kept', loader({ a: 'b', b: 'kept' }))).sort(),
    ).toEqual(['a', 'b', 'kept'])
  })

  it('stops on a loop in bad data', async () => {
    expect(
      (await customerIdsWithMerged('kept', loader({ a: 'kept', kept: 'a' }))).sort(),
    ).toEqual(['a', 'kept'])
  })

  it('lets a failed read through as an error (the gate then blocks)', async () => {
    await expect(
      customerIdsWithMerged('kept', async () => {
        throw new Error('read failed')
      }),
    ).rejects.toThrow('read failed')
  })
})
