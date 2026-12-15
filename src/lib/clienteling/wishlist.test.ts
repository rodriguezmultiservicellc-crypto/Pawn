import { describe, expect, it } from 'vitest'
import { WISH_KINDS, cleanWish, isSellableNow, priceChange, wishMatch, wishState, type StockPiece } from './wishlist'

const piece = (id: string, o: Partial<StockPiece> = {}): StockPiece => ({
  id,
  same_item_key: 'm:quality gold|y4479cam',
  status: 'available',
  list_price: 500,
  reserved_order_id: null,
  deleted_at: null,
  ...o,
})

const wish = (o: Partial<Parameters<typeof wishMatch>[0]> = {}) => ({
  item_key: 'm:quality gold|y4479cam',
  price_when_added: 500,
  stock_when_added: ['a'],
  removed_at: null,
  fulfilled_at: null,
  ...o,
})

describe('kinds and states', () => {
  it('lists the three kinds, in order', () => {
    expect(WISH_KINDS).toEqual(['inventory', 'catalog', 'note'])
  })

  it('a wish is open, removed or got', () => {
    expect(wishState({ removed_at: null, fulfilled_at: null })).toBe('open')
    expect(wishState({ removed_at: '2026-12-15T10:00:00Z', fulfilled_at: null })).toBe('removed')
    expect(wishState({ removed_at: null, fulfilled_at: '2026-12-15T10:00:00Z' })).toBe('fulfilled')
  })
})

describe('cleanWish', () => {
  it('a typed wish needs words, trimmed, at most 300', () => {
    expect(cleanWish({ kind: 'note', description: '  Tennis bracelet ', occasion: '' })).toEqual({
      ok: true,
      value: { kind: 'note', description: 'Tennis bracelet', occasion: null },
    })
    expect(cleanWish({ kind: 'note', description: '   ', occasion: '' })).toEqual({ ok: false, error: 'wish_description_required' })
    expect(cleanWish({ kind: 'note', description: 'x'.repeat(301), occasion: '' })).toEqual({ ok: false, error: 'wish_description_too_long' })
  })

  it('a wish from stock or the catalog takes its words from the database', () => {
    expect(cleanWish({ kind: 'inventory', description: 'anything', occasion: ' Anniversary ' })).toEqual({
      ok: true,
      value: { kind: 'inventory', description: null, occasion: 'Anniversary' },
    })
    expect(cleanWish({ kind: 'catalog', description: '', occasion: '' })).toEqual({
      ok: true,
      value: { kind: 'catalog', description: null, occasion: null },
    })
  })

  it('refuses a made-up kind and a long occasion', () => {
    expect(cleanWish({ kind: 'ring', description: 'x', occasion: '' })).toEqual({ ok: false, error: 'bad_wish_kind' })
    expect(cleanWish({ kind: 'note', description: 'x', occasion: 'y'.repeat(61) })).toEqual({ ok: false, error: 'wish_occasion_too_long' })
  })
})

describe('wishMatch', () => {
  it('sellable now = available, not held for an order, not deleted', () => {
    expect(isSellableNow(piece('a'))).toBe(true)
    expect(isSellableNow(piece('a', { status: 'sold' }))).toBe(false)
    expect(isSellableNow(piece('a', { reserved_order_id: 'o1' }))).toBe(false)
    expect(isSellableNow(piece('a', { deleted_at: '2026-12-15T10:00:00Z' }))).toBe(false)
  })

  it('in stock now: the same item only, sellable, cheapest first', () => {
    const m = wishMatch(wish(), [
      piece('c', { list_price: 700 }),
      piece('a'),
      piece('b', { list_price: 450 }),
      piece('x', { same_item_key: 'd:other' }),
      piece('s', { status: 'sold' }),
    ])
    expect(m.available.map((p) => p.id)).toEqual(['b', 'a', 'c'])
    expect(m.lowestCents).toBe(45000)
  })

  it('came in = sellable now and not on the shelf the day of the wish', () => {
    const m = wishMatch(wish({ stock_when_added: ['a', 'h'] }), [piece('a'), piece('h'), piece('n')])
    expect(m.cameIn.map((p) => p.id)).toEqual(['n'])
  })

  it('a piece held for an order the day of the wish is not "came in" when it is let go', () => {
    const m = wishMatch(wish({ stock_when_added: ['a', 'h'] }), [piece('a'), piece('h')])
    expect(m.cameIn).toEqual([])
  })

  it('cheaper = sellable now and priced below the price then, compared in cents', () => {
    const m = wishMatch(wish({ price_when_added: 500.1 }), [piece('a', { list_price: 500.09 }), piece('b', { list_price: 500.1 }), piece('c', { list_price: null })])
    expect(m.cheaper.map((p) => p.id)).toEqual(['a'])
  })

  it('no price then: nothing is "cheaper"', () => {
    expect(wishMatch(wish({ price_when_added: null }), [piece('a', { list_price: 1 })]).cheaper).toEqual([])
  })

  it('a typed wish, a removed one and a got one match nothing', () => {
    const empty = { available: [], cameIn: [], cheaper: [], lowestCents: null }
    expect(wishMatch(wish({ item_key: null }), [piece('a')])).toEqual(empty)
    expect(wishMatch(wish({ removed_at: '2026-12-15T10:00:00Z' }), [piece('a')])).toEqual(empty)
    expect(wishMatch(wish({ fulfilled_at: '2026-12-15T10:00:00Z' }), [piece('a')])).toEqual(empty)
  })

  it('no price on any piece in stock: no lowest price', () => {
    expect(wishMatch(wish(), [piece('a', { list_price: null })]).lowestCents).toBeNull()
  })
})

describe('priceChange', () => {
  it('compares in whole cents', () => {
    expect(priceChange(500, 450)).toBe('lower')
    expect(priceChange(500, 500.001)).toBe('same')
    expect(priceChange(0.1 + 0.2, 0.3)).toBe('same')
    expect(priceChange(500, 550)).toBe('higher')
    expect(priceChange(null, 500)).toBeNull()
    expect(priceChange(500, null)).toBeNull()
  })
})
