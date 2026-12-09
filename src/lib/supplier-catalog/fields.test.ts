import { describe, expect, it } from 'vitest'
import { guessMapping, keepMapping, mapSupplierRows } from './fields'
import { customerPrice } from './pricing'

describe('guessMapping', () => {
  it('finds the usual supplier headers, each used once', () => {
    const m = guessMapping(['Style #', 'Description', 'Metal Type', 'Karat', 'Avg Weight', 'Your Cost', 'MSRP', 'Qty Available', 'Image URL', 'Image URL 2'])
    expect(m).toEqual({
      style_number: 'Style #',
      description: 'Description',
      metal: 'Metal Type',
      karat: 'Karat',
      weight_grams: 'Avg Weight',
      cost: 'Your Cost',
      msrp: 'MSRP',
      stock_qty: 'Qty Available',
      image_1: 'Image URL',
      image_2: 'Image URL 2',
    })
  })

  it('leaves out what it cannot tell', () => {
    expect(guessMapping(['Foo', 'Bar'])).toEqual({})
  })
})

describe('keepMapping', () => {
  it('keeps a saved mapping only where the column is still in the file', () => {
    expect(keepMapping({ style_number: 'Style', cost: 'Old Cost', junk: 'x' }, ['Style', 'Cost'])).toEqual({ style_number: 'Style' })
    expect(keepMapping(null, ['Style'])).toEqual({})
  })
})

describe('mapSupplierRows', () => {
  const mapping = {
    style_number: 'Style', description: 'Desc', cost: 'Cost', msrp: 'MSRP', weight_grams: 'Weight',
    in_stock: 'Stock', stock_qty: 'Qty', image_1: 'Img', image_2: 'Img2',
  }

  it('reads money, weight, stock and image links', () => {
    const { rows, problems, rejected } = mapSupplierRows([
      { Style: ' YG100 ', Desc: '14k  Rope Chain', Cost: '$1,210.50', MSRP: '2499', Weight: '5.5 g', Stock: 'Yes', Img: 'https://a/1.jpg, https://a/2.jpg', Img2: 'https://a/1.jpg' },
    ], mapping)
    expect(rejected).toBe(0)
    expect(problems).toEqual([])
    expect(rows[0]).toMatchObject({
      style_number: 'YG100', description: '14k Rope Chain', cost: 1210.5, msrp: 2499,
      weight_grams: 5.5, in_stock: true, image_urls: ['https://a/1.jpg', 'https://a/2.jpg'],
    })
  })

  it('refuses a row without a style number and a repeated one (the first wins)', () => {
    const r = mapSupplierRows([{ Style: 'A1', Cost: '1' }, { Style: '' }, { Style: 'a1', Cost: '2' }], mapping)
    expect(r.rows.map((x) => x.cost)).toEqual([1])
    expect(r.rejected).toBe(2)
    expect(r.problems).toEqual([{ row: 3, reason: 'no_style' }, { row: 4, reason: 'duplicate_style' }])
  })

  it('keeps the row but reports a bad cost / weight / qty / link', () => {
    const r = mapSupplierRows([{ Style: 'B2', Cost: 'call', Weight: 'heavy', Qty: '-3', Img: 'javascript:alert(1)' }], mapping)
    expect(r.rows[0]).toMatchObject({ cost: null, weight_grams: null, stock_qty: null, image_urls: [] })
    expect(r.problems.map((p) => p.reason)).toEqual(['bad_cost', 'bad_weight', 'bad_qty', 'bad_image'])
  })

  it('in stock follows the quantity when there is no stock column', () => {
    const m = { style_number: 'Style', stock_qty: 'Qty' }
    const r = mapSupplierRows([{ Style: 'C1', Qty: '0' }, { Style: 'C2', Qty: '4' }], m)
    expect(r.rows.map((x) => x.in_stock)).toEqual([false, true])
  })

  it('turns pennyweight into grams', () => {
    const r = mapSupplierRows([{ Style: 'D1', W: '2' }], { style_number: 'Style', weight_dwt: 'W' })
    expect(r.rows[0].weight_grams).toBe(3.1103)
  })

  it('numbers problems from the given rows', () => {
    const r = mapSupplierRows([{ Style: '' }], mapping, 2, new Set(), [57])
    expect(r.problems).toEqual([{ row: 57, reason: 'no_style' }])
  })
})

describe('customerPrice', () => {
  it('adds the markup in whole cents', () => {
    expect(customerPrice(210.5, 100)).toBe(421)
    expect(customerPrice(12.25, 45)).toBe(17.76)
    expect(customerPrice(10, 0)).toBe(10)
  })
  it('no cost = no price', () => {
    expect(customerPrice(null, 100)).toBeNull()
  })
})
