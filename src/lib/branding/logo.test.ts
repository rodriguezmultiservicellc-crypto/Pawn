import { describe, expect, it } from 'vitest'
import { logoDataUri, logoImgHtml, logoPath, logoPublicUrl, sniffLogoType } from './logo'
import { thermalReceiptPage } from '@/lib/pos/receipt-html'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16])

describe('shop logo', () => {
  it('knows a PNG and a JPEG by their bytes, nothing else', () => {
    expect(sniffLogoType(PNG)).toEqual({ mime: 'image/png', ext: 'png' })
    expect(sniffLogoType(JPG)).toEqual({ mime: 'image/jpeg', ext: 'jpg' })
    expect(sniffLogoType(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull()
    expect(sniffLogoType(new Uint8Array([0x47, 0x49, 0x46, 0x38]))).toBeNull() // GIF
  })

  it('lives under the shop in the bucket; its public address is that shop only', () => {
    expect(logoPath('t1', 'abc', { mime: 'image/png', ext: 'png' })).toBe('t1/logo-abc.png')
    expect(logoPublicUrl('t1', 5)).toBe('/api/shop-logo/t1?v=5')
  })

  it('embeds as a data URI; the printed page takes only a real image data URI', () => {
    const uri = logoDataUri(PNG, { mime: 'image/png', ext: 'png' })
    expect(uri).toBe(`data:image/png;base64,${Buffer.from(PNG).toString('base64')}`)
    expect(logoImgHtml(uri)).toBe(`<img class="logo" src="${uri}" alt="">`)
    expect(logoImgHtml(null)).toBe('')
    expect(logoImgHtml('javascript:alert(1)')).toBe('')
    expect(logoImgHtml('data:image/png;base64,AAA" onerror="x')).toBe('')
  })

  it('a thermal receipt prints the logo above the text, or none', () => {
    const uri = logoDataUri(PNG, { mime: 'image/png', ext: 'png' })
    expect(thermalReceiptPage('R', ['LINE'], uri)).toContain(`<img class="logo" src="${uri}" alt=""><pre>LINE</pre>`)
    expect(thermalReceiptPage('R', ['LINE'])).not.toContain('<img')
  })
})
