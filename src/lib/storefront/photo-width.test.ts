import { describe, expect, it } from 'vitest'
import { PHOTO_WIDTHS, parsePhotoWidth } from './photo-width'

describe('parsePhotoWidth', () => {
  it('takes only the three sizes', () => {
    expect(PHOTO_WIDTHS).toEqual([400, 800, 1600])
    expect(parsePhotoWidth('400')).toBe(400)
    expect(parsePhotoWidth('800')).toBe(800)
    expect(parsePhotoWidth('1600')).toBe(1600)
  })
  it('anything else is the original', () => {
    for (const w of [null, '', '0', '401', '99999', 'abc', '800px', '-400']) expect(parsePhotoWidth(w)).toBeNull()
  })
})
