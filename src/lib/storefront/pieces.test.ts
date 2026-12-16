import { describe, expect, it } from 'vitest'
import { DEFAULT_SITE_PIECES, isSitePieces, SITE_PIECES, sitePiecesOf, siteShowsPiece } from './pieces'

describe('Pieces on this website (patches/0259)', () => {
  it('the list is the CHECK of 0259, default every public piece', () => {
    expect(SITE_PIECES).toEqual(['all', 'with_photos'])
    expect(DEFAULT_SITE_PIECES).toBe('all')
  })

  it('isSitePieces takes only the listed values', () => {
    expect(isSitePieces('all')).toBe(true)
    expect(isSitePieces('with_photos')).toBe(true)
    for (const v of ['ALL', 'photos', '', null, undefined, 1, {}]) expect(isSitePieces(v)).toBe(false)
  })

  it("sitePiecesOf reads the row's value (anything else shows as the default)", () => {
    expect(sitePiecesOf('with_photos')).toBe('with_photos')
    expect(sitePiecesOf(null)).toBe('all')
  })

  it('siteShowsPiece mirrors storefront_site_has_piece: all = every piece, with_photos = a photo, unknown = none', () => {
    expect(siteShowsPiece('all', { hasPhoto: false })).toBe(true)
    expect(siteShowsPiece('all', { hasPhoto: true })).toBe(true)
    expect(siteShowsPiece('with_photos', { hasPhoto: true })).toBe(true)
    expect(siteShowsPiece('with_photos', { hasPhoto: false })).toBe(false)
    expect(siteShowsPiece('picked', { hasPhoto: true })).toBe(false)
    expect(siteShowsPiece(null, { hasPhoto: true })).toBe(false)
  })
})
