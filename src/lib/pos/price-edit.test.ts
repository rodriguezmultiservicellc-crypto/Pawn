import { describe, expect, it } from 'vitest'
import { computeLineTotal } from './cart'
import { chargedPrice, itemDiscountTotal, priceEdit, withQuantity } from './price-edit'

describe('priceEdit (the Unit box of a line that came with a price)', () => {
  it('a lower price keeps the original price and books the difference as the discount', () => {
    // Eddy's example: a $180.00 piece sold for $160.
    expect(priceEdit('180.00', '160', '1')).toEqual({ unit_price: '180.00', line_discount: '20.00' })
  })

  it('the line then charges what was typed', () => {
    const line = { quantity: '1', ...priceEdit('180.00', '160', '1') }
    expect(chargedPrice(line)).toBe(160)
    expect(computeLineTotal(line)).toBe(160)
  })

  it('quick sale buttons: Battery $10.00 sold at 2, Nameplates $300.00 sold at 100', () => {
    expect(priceEdit('10.00', '2.00', '1')).toEqual({ unit_price: '10.00', line_discount: '8.00' })
    expect(priceEdit('300.00', '100.00', '1')).toEqual({ unit_price: '300.00', line_discount: '200.00' })
  })

  it('cents are kept', () => {
    expect(priceEdit('180.00', '159.99', '1')).toEqual({ unit_price: '180.00', line_discount: '20.01' })
    expect(priceEdit('19.99', '19.5', '1')).toEqual({ unit_price: '19.99', line_discount: '0.49' })
  })

  it('the typed price is for EACH unit: the discount covers the whole line', () => {
    const line = { quantity: '3', ...priceEdit('10.00', '8', '3') }
    expect(line).toEqual({ quantity: '3', unit_price: '10.00', line_discount: '6.00' })
    expect(chargedPrice(line)).toBe(8)
    expect(computeLineTotal(line)).toBe(24)
  })

  it('the original price typed back removes the discount', () => {
    expect(priceEdit('180.00', '180', '1')).toEqual({ unit_price: '180.00', line_discount: '0' })
  })

  it('a higher price is the unit price, with nothing to discount', () => {
    expect(priceEdit('180.00', '200', '1')).toEqual({ unit_price: '200.00', line_discount: '0' })
  })

  it('an empty or unreadable box is the original price again', () => {
    for (const typed of ['', '   ', 'abc', '-5', '1e999']) {
      expect(priceEdit('180.00', typed, '1')).toEqual({ unit_price: '180.00', line_discount: '0' })
    }
  })

  it('a typed 0 gives it away: the whole price is the discount', () => {
    expect(priceEdit('180.00', '0', '1')).toEqual({ unit_price: '180.00', line_discount: '180.00' })
  })

  it('a line that came with no price (a $0.00 button) just takes the typed price', () => {
    expect(priceEdit('0.00', '45', '1')).toEqual({ unit_price: '45.00', line_discount: '0' })
  })

  it('typing digit by digit always starts from the original price, never from the last edit', () => {
    // "1" → "16" → "160" on a $180.00 piece.
    expect(priceEdit('180.00', '1', '1').line_discount).toBe('179.00')
    expect(priceEdit('180.00', '16', '1').line_discount).toBe('164.00')
    expect(priceEdit('180.00', '160', '1').line_discount).toBe('20.00')
  })

  it('a quantity that is not a positive number counts as 1', () => {
    expect(priceEdit('10.00', '8', '').line_discount).toBe('2.00')
    expect(priceEdit('10.00', '8', '0').line_discount).toBe('2.00')
  })
})

describe('chargedPrice', () => {
  it('is the unit price less the discount of each unit, never below 0', () => {
    expect(chargedPrice({ quantity: '1', unit_price: '180.00', line_discount: '0' })).toBe(180)
    expect(chargedPrice({ quantity: '1', unit_price: '180.00', line_discount: '20.00' })).toBe(160)
    expect(chargedPrice({ quantity: '2', unit_price: '10.00', line_discount: '16.00' })).toBe(2)
    expect(chargedPrice({ quantity: '1', unit_price: '10.00', line_discount: '25.00' })).toBe(0)
  })
})

describe('itemDiscountTotal (the Item discounts row of the totals)', () => {
  it('adds up what each line took off', () => {
    const lines = [
      { quantity: '1', ...priceEdit('300.00', '200', '1') }, // Nameplates: 100 off
      { quantity: '2', ...priceEdit('10.00', '2', '2') }, // 2 batteries: 16 off
      { quantity: '1', unit_price: '15.00', line_discount: '0' },
    ]
    expect(itemDiscountTotal(lines)).toBe(116)
  })
  it('is 0 with no discounted line, and for an empty cart', () => {
    expect(itemDiscountTotal([{ quantity: '3', unit_price: '15.00', line_discount: '0' }])).toBe(0)
    expect(itemDiscountTotal([])).toBe(0)
  })
  it('never counts more than the line was worth', () => {
    expect(itemDiscountTotal([{ quantity: '1', unit_price: '10.00', line_discount: '25.00' }])).toBe(10)
  })
})

describe('withQuantity (the + / − buttons, or another tap on the button)', () => {
  it('keeps the price of each unit: the discount follows the quantity', () => {
    const one = { quantity: '1', ...priceEdit('10.00', '2', '1') }
    const two = withQuantity(one, '2')
    expect(two).toEqual({ quantity: '2', unit_price: '10.00', line_discount: '16.00' })
    expect(computeLineTotal(two)).toBe(4)
    expect(withQuantity(two, '1')).toEqual(one)
  })

  it('a line with no discount stays without one', () => {
    const line = { quantity: '1', unit_price: '15.00', line_discount: '0', description: 'Repair' }
    expect(withQuantity(line, '3')).toEqual({ ...line, quantity: '3' })
  })
})
