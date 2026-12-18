import { describe, expect, it } from 'vitest'
import { memoDueState, memoErrorCode, memoSkipReason } from './memo'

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
