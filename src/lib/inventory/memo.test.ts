import { describe, expect, it } from 'vitest'
import { memoDueState, memoErrorCode, memoMatches, memoSkipReason, undoableEnd } from './memo'

describe('memoDueState', () => {
  it('no date = none', () => expect(memoDueState(null, '2026-12-19')).toBe('none'))
  it('past = overdue', () => expect(memoDueState('2026-12-18', '2026-12-19')).toBe('overdue'))
  it('today and the next 7 days = soon', () => {
    expect(memoDueState('2026-12-19', '2026-12-19')).toBe('soon')
    expect(memoDueState('2026-12-26', '2026-12-19')).toBe('soon')
  })
  it('later = ok', () => expect(memoDueState('2026-12-27', '2026-12-19')).toBe('ok'))
})

describe('memoErrorCode', () => {
  it('strips the detail after the colon', () => {
    expect(memoErrorCode('memo_return_not_in_stock:held')).toBe('memo_return_not_in_stock')
    expect(memoErrorCode('memo_piece_status:scrapped')).toBe('memo_piece_status')
  })
  it('anything unknown is failed', () => {
    expect(memoErrorCode('duplicate key value')).toBe('failed')
    expect(memoErrorCode(undefined)).toBe('failed')
  })
})

describe('memoSkipReason', () => {
  it('maps the database reasons', () => {
    expect(memoSkipReason('status_sold')).toBe('status')
    expect(memoSkipReason('no_cost')).toBe('no_cost')
    expect(memoSkipReason('weird')).toBe('not_found')
  })
})

describe('memoMatches', () => {
  const m = { sku: 'INV-00412', description: '14K Yellow Gold Tennis Bracelet', vendor: 'SAM DIAMOND CORP', notes: 'Consignación' }
  it('matches every word anywhere, ignoring case and accents', () => {
    expect(memoMatches(m, '')).toBe(true)
    expect(memoMatches(m, 'tennis sam')).toBe(true)
    expect(memoMatches(m, 'inv-00412')).toBe(true)
    expect(memoMatches(m, 'consignacion')).toBe(true)
    expect(memoMatches(m, 'tennis ring')).toBe(false)
  })
})

describe('undoableEnd', () => {
  it('returned / bought / cancelled, not undone yet', () => {
    expect(undoableEnd({ endKind: 'returned', undoneAt: null })).toBe(true)
    expect(undoableEnd({ endKind: 'bought', undoneAt: null })).toBe(true)
    expect(undoableEnd({ endKind: 'cancelled', undoneAt: null })).toBe(true)
  })
  it('a sale is undone by undoing the sale; once undone, never again', () => {
    expect(undoableEnd({ endKind: 'sold', undoneAt: null })).toBe(false)
    expect(undoableEnd({ endKind: 'returned', undoneAt: '2026-12-19T10:00:00Z' })).toBe(false)
    expect(undoableEnd({ endKind: null, undoneAt: null })).toBe(false)
  })
})
