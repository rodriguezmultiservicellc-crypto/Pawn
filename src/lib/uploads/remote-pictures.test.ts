import { describe, expect, it } from 'vitest'
import { MAX_PHOTO_BYTES } from '@/lib/validations/inventory'
import { checkedPicture, sniffPictureType } from './remote-pictures'

const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2])
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])
const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])
const html = new TextEncoder().encode('<html>not a picture</html>')

describe('sniffPictureType', () => {
  it('knows JPG, PNG and WebP by their first bytes', () => {
    expect(sniffPictureType(jpg)).toBe('image/jpeg')
    expect(sniffPictureType(png)).toBe('image/png')
    expect(sniffPictureType(webp)).toBe('image/webp')
    expect(sniffPictureType(html)).toBeNull()
    expect(sniffPictureType(new Uint8Array())).toBeNull()
  })
})

describe('checkedPicture', () => {
  it('takes the real type, refuses a page dressed as a picture, empty or too big', () => {
    expect(checkedPicture(png, 'image/jpeg')).toEqual({ body: png, mime: 'image/png' })
    expect(checkedPicture(html, 'image/jpeg')).toBeNull()
    expect(checkedPicture(jpg, 'text/html')).toBeNull()
    expect(checkedPicture(new Uint8Array(), 'image/jpeg')).toBeNull()
    const big = new Uint8Array(MAX_PHOTO_BYTES + 1)
    big.set(jpg)
    expect(checkedPicture(big, 'image/jpeg')).toBeNull()
  })
})
