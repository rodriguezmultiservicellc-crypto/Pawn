import { describe, expect, it } from 'vitest'
import {
  materialErrorToken,
  materialsCost,
  parseCostPerGram,
  parsePositiveGrams,
  parseScaleGrams,
  previewUse,
} from './bench-materials'

describe('parseScaleGrams', () => {
  it('takes 0 (used up) and up to 4 decimals', () => {
    expect(parseScaleGrams('0')).toBe(0)
    expect(parseScaleGrams('18,25')).toBe(18.25)
    expect(parseScaleGrams('1.23456')).toBeNull()
    expect(parseScaleGrams('-1')).toBeNull()
    expect(parseScaleGrams('')).toBeNull()
  })
  it('positive grams refuse 0', () => {
    expect(parsePositiveGrams('0')).toBeNull()
    expect(parsePositiveGrams('2.5')).toBe(2.5)
  })
})

describe('parseCostPerGram', () => {
  it('allows $ and commas', () => {
    expect(parseCostPerGram('$1,065.50')).toBe(1065.5)
    expect(parseCostPerGram('0')).toBe(0)
    expect(parseCostPerGram('abc')).toBeNull()
  })
})

describe('previewUse', () => {
  // Same numbers as the 0136 dry run: 20 g at $65 avg, 18 g left.
  it('used = start − end, cost = used × average', () => {
    expect(previewUse(20, 18, 65)).toEqual({ used: 2, cost: 130, aboveStart: false })
    expect(previewUse(20, 19.5, 66.5)).toEqual({ used: 0.5, cost: 33.25, aboveStart: false })
  })
  it('flags a reading above the start', () => {
    expect(previewUse(20, 21, 65).aboveStart).toBe(true)
  })
  it('nothing typed yet', () => {
    expect(previewUse(20, null, 65).used).toBeNull()
  })
})

describe('materialsCost / materialErrorToken', () => {
  it('sums closed uses', () => {
    expect(materialsCost([{ total_cost: 130 }, { total_cost: 33.25 }, { total_cost: null }])).toBe(163.25)
  })
  it('maps database errors', () => {
    expect(materialErrorToken('P0001: material_open_elsewhere')).toBe('material_open_elsewhere')
    expect(materialErrorToken('material_use_not_found')).toBe('material_use_not_found')
    expect(materialErrorToken('boom')).toBe('failed')
  })
})
