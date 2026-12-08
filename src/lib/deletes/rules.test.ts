import { describe, expect, it } from 'vitest'
import {
  CUSTOMER_DELETE_REASONS,
  INVENTORY_DELETE_REASONS,
  customerRestoreBlock,
  inventoryDeleteBlock,
  inventoryDeleteDbError,
  inventoryRestoreBlock,
  parseDeleteReason,
} from './rules'

const piece = {
  status: 'available',
  reserved_order_id: null,
  consignor_id: null,
  source: 'new_stock',
  hold_until: null,
  onLayaway: false,
}
const today = '2026-12-01'

describe('parseDeleteReason', () => {
  it('takes a listed reason with an optional note', () => {
    expect(parseDeleteReason(INVENTORY_DELETE_REASONS, 'damaged', '  ')).toEqual({
      ok: true,
      reason: 'damaged',
      note: null,
    })
  })
  it('refuses a missing or unknown reason', () => {
    expect(parseDeleteReason(INVENTORY_DELETE_REASONS, '', '')).toEqual({ ok: false, error: 'reason_required' })
    expect(parseDeleteReason(CUSTOMER_DELETE_REASONS, 'damaged', '')).toEqual({ ok: false, error: 'reason_required' })
  })
  it('"other" needs a note', () => {
    expect(parseDeleteReason(CUSTOMER_DELETE_REASONS, 'other', ' ')).toEqual({ ok: false, error: 'note_required' })
    expect(parseDeleteReason(CUSTOMER_DELETE_REASONS, 'other', 'moved away')).toMatchObject({ ok: true, note: 'moved away' })
  })
  it('takes no reason when the shop or person may skip it (patches/0208)', () => {
    expect(parseDeleteReason(INVENTORY_DELETE_REASONS, '', '', true)).toEqual({ ok: true, reason: null, note: null })
    expect(parseDeleteReason(INVENTORY_DELETE_REASONS, '', ' lost ', true)).toEqual({ ok: true, reason: null, note: 'lost' })
    expect(parseDeleteReason(CUSTOMER_DELETE_REASONS, 'other', '', true)).toEqual({ ok: false, error: 'note_required' })
  })
})

describe('inventoryDeleteBlock', () => {
  it('lets a plain available piece go', () => {
    expect(inventoryDeleteBlock(piece, today)).toBeNull()
  })
  it('refuses pieces that are part of a deal', () => {
    expect(inventoryDeleteBlock({ ...piece, status: 'sold' }, today)).toBe('sold')
    expect(inventoryDeleteBlock({ ...piece, status: 'used_in_repair' }, today)).toBe('used_in_repair')
    expect(inventoryDeleteBlock({ ...piece, reserved_order_id: 'o1' }, today)).toBe('reserved')
    expect(inventoryDeleteBlock({ ...piece, status: 'held', onLayaway: true }, today)).toBe('on_layaway')
    expect(inventoryDeleteBlock({ ...piece, consignor_id: 'c1' }, today)).toBe('consigned')
  })
  it('holds a bought piece through the last day of its hold, then lets it go', () => {
    const bought = { ...piece, status: 'held', source: 'bought', hold_until: '2026-12-01' }
    expect(inventoryDeleteBlock(bought, today)).toBe('buy_hold')
    expect(inventoryDeleteBlock(bought, '2026-12-02')).toBeNull()
  })
})

describe('inventoryDeleteDbError', () => {
  it('reads the database refusals', () => {
    expect(inventoryDeleteDbError('inventory_delete_on_layaway')).toBe('on_layaway')
    expect(inventoryDeleteDbError('ffl_firearm_status')).toBe('firearm')
    expect(inventoryDeleteDbError('something else')).toBeNull()
  })
})

describe('restore blocks', () => {
  it('a firearm and a merged customer stay deleted', () => {
    expect(inventoryRestoreBlock({ is_firearm: true })).toBe('firearm')
    expect(inventoryRestoreBlock({ is_firearm: false })).toBeNull()
    expect(customerRestoreBlock({ merged_into_id: 'x' })).toBe('merged')
    expect(customerRestoreBlock({ merged_into_id: null })).toBeNull()
  })
})
