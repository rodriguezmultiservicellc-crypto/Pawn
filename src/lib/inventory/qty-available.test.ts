import { describe, expect, it } from 'vitest'
import { countAvailableByKey, sameItemKey } from './qty-available'

describe('sameItemKey', () => {
  it('a piece with a model is keyed by brand + model, not description', () => {
    expect(sameItemKey({ brand: 'Quality Gold', model: 'Y4479CAM', description: 'Cameo ring' })).toBe(
      sameItemKey({ brand: 'quality gold ', model: ' y4479cam', description: 'Other words' }),
    )
  })
  it('the same model from another brand is another item', () => {
    expect(sameItemKey({ brand: 'A', model: 'X1', description: 'd' })).not.toBe(
      sameItemKey({ brand: 'B', model: 'X1', description: 'd' }),
    )
  })
  it('no model: keyed by description', () => {
    expect(sameItemKey({ brand: null, model: null, description: '14K Rope Chain' })).toBe(
      sameItemKey({ brand: 'x', model: '  ', description: ' 14k rope chain' }),
    )
  })
})

describe('countAvailableByKey', () => {
  it('counts pieces per item', () => {
    const m = countAvailableByKey([
      { brand: 'QG', model: 'Y1', description: 'a' },
      { brand: 'QG', model: 'Y1', description: 'b' },
      { brand: null, model: null, description: 'Chain' },
    ])
    expect(m.get(sameItemKey({ brand: 'QG', model: 'Y1', description: '' }))).toBe(2)
    expect(m.get(sameItemKey({ brand: null, model: null, description: 'chain' }))).toBe(1)
  })
})
