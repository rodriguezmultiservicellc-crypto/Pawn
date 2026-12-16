import { describe, expect, it } from 'vitest'
import { mainPhotoByItem, orderPagePath, orderPhotoPath } from './order-photos'

describe('mainPhotoByItem', () => {
  it('the primary photo wins, else the lowest position, per piece', () => {
    const m = mainPhotoByItem([
      { id: 'a2', item_id: 'A', position: 2, is_primary: false },
      { id: 'a1', item_id: 'A', position: 1, is_primary: false },
      { id: 'b3', item_id: 'B', position: 3, is_primary: true },
      { id: 'b0', item_id: 'B', position: 0, is_primary: false },
    ])
    expect(m.get('A')).toBe('a1')
    expect(m.get('B')).toBe('b3')
    expect(m.get('C')).toBeUndefined()
  })
})

describe('order photo paths', () => {
  it('live under the order page', () => {
    expect(orderPhotoPath(orderPagePath('eddys', 'tok_123'), 'p1')).toBe('/s/eddys/order/tok_123/img/p1')
  })
})
