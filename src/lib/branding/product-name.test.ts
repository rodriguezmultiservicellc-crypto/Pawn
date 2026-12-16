import { describe, expect, it } from 'vitest'
import { productNameFor } from './product-name'

describe('productNameFor', () => {
  it('names the product by the shop modules', () => {
    expect(productNameFor({ has_pawn: true, has_repair: false, has_retail: false })).toBe('Sol Jewelry Suite')
    expect(productNameFor({ has_pawn: false, has_repair: true, has_retail: false })).toBe('Sol Jewelry Repair')
    expect(productNameFor({ has_pawn: true, has_repair: true, has_retail: true })).toBe('Sol Jewelry Suite')
  })

  it('calls every other mix Sol Jewelry', () => {
    expect(productNameFor({ has_pawn: true, has_repair: false, has_retail: true })).toBe('Sol Jewelry')
    expect(productNameFor({ has_pawn: true, has_repair: true, has_retail: false })).toBe('Sol Jewelry')
    expect(productNameFor({ has_pawn: false, has_repair: true, has_retail: true })).toBe('Sol Jewelry')
    expect(productNameFor({ has_pawn: false, has_repair: false, has_retail: true })).toBe('Sol Jewelry')
  })
})
