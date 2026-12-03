import { describe, expect, it } from 'vitest'
import { importedClerk, lateReportState, parseTicketNumbers, snapshotNumber } from './late-report-plan'

describe('late report', () => {
  it('reads ticket numbers typed any way', () => {
    expect(parseTicketNumbers('15665, 15666\n15665 PT-015700; abc 0')).toEqual(['15665', '15666', '15700', '0'])
    expect(parseTicketNumbers('  ')).toEqual([])
  })

  it("takes the old program's clerk from the import note", () => {
    expect(importedClerk('Imported from the old pawn system (ticket type 2, written by ER).')).toBe('ER')
    expect(importedClerk('something else')).toBe('')
    expect(importedClerk(null)).toBe('')
  })

  it('only an imported, unreported, not voided ticket is ready', () => {
    expect(lateReportState(null)).toBe('not_found')
    expect(lateReportState({ legacy_ref: 'xpawn:ticket:1', status: 'active', hasIntakeRow: false })).toBe('ready')
    expect(lateReportState({ legacy_ref: 'xpawn:ticket:1', status: 'redeemed', hasIntakeRow: false })).toBe('ready')
    expect(lateReportState({ legacy_ref: 'xpawn:ticket:1', status: 'active', hasIntakeRow: true })).toBe('already_reported')
    expect(lateReportState({ legacy_ref: null, status: 'active', hasIntakeRow: false })).toBe('not_imported')
    expect(lateReportState({ legacy_ref: 'xpawn:ticket:1', status: 'voided', hasIntakeRow: false })).toBe('voided')
  })

  it('keeps numbers as numbers in the snapshot', () => {
    expect(snapshotNumber('8.9000')).toBe(8.9)
    expect(snapshotNumber(null)).toBeNull()
    expect(snapshotNumber('x')).toBeNull()
  })
})
