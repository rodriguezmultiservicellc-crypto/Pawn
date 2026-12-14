import { describe, expect, it } from 'vitest'
import { computeLineTotal } from './cart'
import { chargedPrice, priceEdit } from './price-edit'

describe('priceEdit (the Unit box of an inventory piece)', () => {
  it('a lower price keeps the list price and books the difference as the discount', () => {
    // Eddy's example: a $180.00 piece sold for $160.
    expect(priceEdit('180.00', '160')).toEqual({ unit_price: '180.00', line_discount: '20.00' })
  })

  it('the line then charges what was typed', () => {
    const line = priceEdit('180.00', '160')
    expect(chargedPrice(line)).toBe(160)
    expect(computeLineTotal({ quantity: '1', ...line })).toBe(160)
  })

  it('cents are kept', () => {
    expect(priceEdit('180.00', '159.99')).toEqual({ unit_price: '180.00', line_discount: '20.01' })
    expect(priceEdit('19.99', '19.5')).toEqual({ unit_price: '19.99', line_discount: '0.49' })
  })

  it('the list price typed back removes the discount', () => {
    expect(priceEdit('180.00', '180')).toEqual({ unit_price: '180.00', line_discount: '0' })
  })

  it('a higher price is the unit price, with nothing to discount', () => {
    expect(priceEdit('180.00', '200')).toEqual({ unit_price: '200.00', line_discount: '0' })
  })

  it('an empty or unreadable box is the list price again', () => {
    for (const typed of ['', '   ', 'abc', '-5', '1e999']) {
      expect(priceEdit('180.00', typed)).toEqual({ unit_price: '180.00', line_discount: '0' })
    }
  })

  it('a typed 0 gives the piece away: the whole list price is the discount', () => {
    expect(priceEdit('180.00', '0')).toEqual({ unit_price: '180.00', line_discount: '180.00' })
  })

  it('a piece with no list price just takes the typed price', () => {
    expect(priceEdit('0.00', '45')).toEqual({ unit_price: '45.00', line_discount: '0' })
  })

  it('typing digit by digit always starts from the list price, never from the last edit', () => {
    // "1" → "16" → "160" on a $180.00 piece.
    expect(priceEdit('180.00', '1').line_discount).toBe('179.00')
    expect(priceEdit('180.00', '16').line_discount).toBe('164.00')
    expect(priceEdit('180.00', '160').line_discount).toBe('20.00')
  })
})

describe('chargedPrice', () => {
  it('is the unit price less the discount, never below 0', () => {
    expect(chargedPrice({ unit_price: '180.00', line_discount: '0' })).toBe(180)
    expect(chargedPrice({ unit_price: '180.00', line_discount: '20.00' })).toBe(160)
    expect(chargedPrice({ unit_price: '10.00', line_discount: '25.00' })).toBe(0)
  })
})
