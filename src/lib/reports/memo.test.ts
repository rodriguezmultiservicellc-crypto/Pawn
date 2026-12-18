import { describe, expect, it } from 'vitest'
import { goldValueAt, memoActivityByVendor, memoNowByVendor, saleLineCents, spotAt, type MemoActivityRow } from './memo'
import { goldFraction } from '@/lib/spot-prices/purity'

const row = (o: Partial<MemoActivityRow>): MemoActivityRow => ({
  memo_id: 'm',
  at: '2026-12-19T15:00:00Z',
  kind: 'sold',
  item_id: 'i',
  sku: 'A1',
  description: null,
  vendor_id: 'v1',
  vendor: 'Sam',
  cost: 100,
  sale_price: 250,
  margin: 150,
  sale_id: 's',
  bill_id: 'b',
  bill_number: 'MB-000001',
  undone: false,
  day: '2026-12-19',
  weight_grams: 5,
  purity: '14K',
  gold_oz: 2600,
  gold_value: 243.8,
  ...o,
})

describe('memoNowByVendor', () => {
  it('adds pieces, cost in cents, past due and due soon per vendor', () => {
    const r = memoNowByVendor(
      [
        { vendor_id: 'v1', vendor: 'Sam', cost: 0.1, return_by: '2026-12-01' },
        { vendor_id: 'v1', vendor: 'Sam', cost: 0.2, return_by: '2026-12-22' },
        { vendor_id: 'v2', vendor: 'Abe', cost: 5, return_by: null },
      ],
      '2026-12-19',
    )
    expect(r.map((v) => v.vendor)).toEqual(['Abe', 'Sam'])
    expect(r[1]).toMatchObject({ pieces: 2, cost: 0.3, past_due: 1, due_soon: 1 })
  })
})

describe('memoActivityByVendor', () => {
  it('counts sold and bought as owed, returned and marked apart', () => {
    const r = memoActivityByVendor([
      row({}),
      row({ kind: 'bought', sale_price: null, margin: null, cost: 40 }),
      row({ kind: 'returned', sale_price: null, margin: null }),
      row({ kind: 'marked', sale_price: null, margin: null }),
    ])
    expect(r[0]).toMatchObject({ sold: 1, bought: 1, returned: 1, marked: 1, owed_cost: 140, sales: 250, margin: 150, gold_value: 487.6 })
  })
  it('leaves an undone sale out of the totals', () => {
    const r = memoActivityByVendor([row({ undone: true }), row({ kind: 'back_on_memo', sale_price: null, margin: null })])
    expect(r[0]).toMatchObject({ sold: 0, owed_cost: 0, sales: 0, margin: 0 })
  })
})

describe('saleLineCents', () => {
  it('is unit price times quantity less the line discount', () => {
    expect(saleLineCents({ unit_price: 199.99, quantity: 2, line_discount: 10.5 })).toBe(38948)
  })
})

describe('gold on the sale day', () => {
  const spots = [
    { at: '2026-12-15T15:00:00Z', oz: 2500 },
    { at: '2026-12-18T15:00:00Z', oz: 2600 },
    { at: '2026-12-19T15:00:00Z', oz: 2650 },
  ]
  it('takes the newest spot at or before the sale', () => {
    expect(spotAt(spots, '2026-12-19T14:00:00Z')).toBe(2600)
    expect(spotAt(spots, '2026-12-19T16:00:00Z')).toBe(2650)
  })
  it('no spot within 3 days = none', () => {
    expect(spotAt(spots, '2026-12-14T00:00:00Z')).toBeNull()
    expect(spotAt([{ at: '2026-12-01T00:00:00Z', oz: 2400 }], '2026-12-19T00:00:00Z')).toBeNull()
  })
  it('values the pure gold of the piece', () => {
    expect(goldFraction('gold', '14K')).toBeCloseTo(14 / 24)
    expect(goldFraction('white_gold', 12)).toBeCloseTo(12 / 24)
    expect(goldFraction('gold', '14K', 'gold_plated')).toBeNull()
    expect(goldFraction('silver', '925')).toBeNull()
    // 5 g of 14K at $2,600 / oz: 5 × 14/24 × 2600 / 31.1034768
    expect(goldValueAt(5, 14 / 24, 2600)).toBe(243.81)
    expect(goldValueAt(null, 14 / 24, 2600)).toBeNull()
  })
})
