import { describe, expect, it } from 'vitest'
import fixture from './qgold-fixture.json'
import { cleanQgoldStyle, qgoldItemFromDetail, qgoldSearchHit, QGOLD_IMAGE_BASE } from './qgold-parse'

// Captured from the public qgold.com page for Y4479CAM (not logged in), 2026-12-09.
describe('Quality Gold public answer', () => {
  it('finds the exact style in the search answer', () => {
    expect(qgoldSearchHit(fixture.ps, 'y4479cam')).toEqual({ style: 'Y4479CAM', urlDescription: '14k-White-Gold-Cameo-Ring' })
    expect(qgoldSearchHit(fixture.ps, 'Y4479')).toBeNull()
    expect(qgoldSearchHit(null, 'Y4479CAM')).toBeNull()
  })

  it('takes the sized version when the book number has no size (QR7649 → QR7649-6)', () => {
    const ps = { IndexedProducts: { Results: [{ Style: 'QR7649-6', URLDescription: 'Sterling-Silver-Ring' }] } }
    expect(qgoldSearchHit(ps, 'qr7649')).toEqual({ style: 'QR7649-6', urlDescription: 'Sterling-Silver-Ring' })
    expect(qgoldSearchHit(ps, 'QR76')).toBeNull()
    const both = { IndexedProducts: { Results: [{ Style: 'QR7649-6', URLDescription: 'a' }, { Style: 'QR7649', URLDescription: 'b' }] } }
    expect(qgoldSearchHit(both, 'QR7649')?.style).toBe('QR7649')
  })

  it('turns the detail answer into a catalog row, cost left empty', () => {
    const item = qgoldItemFromDetail(fixture.pd)
    expect(item?.discontinued).toBe(false)
    expect(item?.row).toMatchObject({
      style_number: 'Y4479CAM',
      description: '14k White Gold Cameo Ring',
      category: 'Rings',
      metal: '14k White Gold',
      karat: '14K',
      weight_grams: 4.27,
      cost: null,
      msrp: 1531.08,
      in_stock: true,
      stock_qty: 2,
    })
    expect(item?.row.dimensions).toBe('Band Width 2 mm · Ring Top Length 21 mm')
    expect(item?.row.image_urls[0]).toBe(`${QGOLD_IMAGE_BASE}Y4479CAM.jpg`)
    expect(item?.row.image_urls.length).toBe(6)
  })

  it('refuses an answer without a product', () => {
    expect(qgoldItemFromDetail({})).toBeNull()
  })

  it('cleans the style number typed', () => {
    expect(cleanQgoldStyle(' y4479cam ')).toBe('Y4479CAM')
    expect(cleanQgoldStyle('XR-1234/18')).toBe('XR-1234/18')
    expect(cleanQgoldStyle('a b')).toBeNull()
    expect(cleanQgoldStyle('')).toBeNull()
  })
})

describe('copyableImageUrl', () => {
  it('copies only from Quality Gold’s image server, sized', async () => {
    const { copyableImageUrl } = await import('./qgold-parse')
    expect(copyableImageUrl('https://images.jewelers.services/qgrepo/Y4479CAM.jpg')).toBe('https://images.jewelers.services/qgrepo/Y4479CAM.jpg?w=1000&h=1000')
    expect(copyableImageUrl('https://images.jewelers.services/qgrepo/Y4479CAM--2.jpg?w=10')).toBe('https://images.jewelers.services/qgrepo/Y4479CAM--2.jpg?w=1000&h=1000')
    expect(copyableImageUrl('http://images.jewelers.services/qgrepo/a.jpg')).toBeNull()
    expect(copyableImageUrl('https://example.com/a.jpg')).toBeNull()
    expect(copyableImageUrl('https://images.jewelers.services.evil.com/a.jpg')).toBeNull()
    expect(copyableImageUrl('https://user:pw@images.jewelers.services/a.jpg')).toBeNull()
    expect(copyableImageUrl('https://images.jewelers.services/a.svg')).toBeNull()
    expect(copyableImageUrl('not a url')).toBeNull()
  })
})
