import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { brandEmailHtml, emailAccent, isWholeHtmlDocument, readableOn, siteLabel, DEFAULT_EMAIL_ACCENT, type EmailBrand } from './brand-shell'

const brand: EmailBrand = {
  shopName: "Eddy's Jewelers",
  logoUrl: 'https://app.example.com/api/shop-logo/abc?v=3',
  accentColor: '#C9A227',
  addressLine: '3306 W. Columbus Drive, Tampa, FL 33607',
  phone: '(813) 555-0100',
  siteUrl: 'https://www.eddysjewelers.com/',
}

describe('brandEmailHtml', () => {
  it('keeps the message and adds the shop around it', () => {
    const html = brandEmailHtml('<p>Your repair is ready.</p>', brand)
    expect(html).toContain('<p>Your repair is ready.</p>')
    expect(html).toContain('src="https://app.example.com/api/shop-logo/abc?v=3"')
    expect(html).toContain('alt="Eddy&#39;s Jewelers"')
    expect(html).toContain('#c9a227')
    expect(html).toContain('3306 W. Columbus Drive, Tampa, FL 33607')
    expect(html).toContain('href="tel:8135550100"')
    expect(html).toContain('>eddysjewelers.com</a>')
  })

  it('shows the name on the colour when there is no logo', () => {
    expect(brandEmailHtml('<p>x</p>', brand)).toContain('<html lang="en">')
    expect(brandEmailHtml('<p>x</p>', brand, 'es')).toContain('<html lang="es">')
    const html = brandEmailHtml('<p>x</p>', { ...brand, logoUrl: null })
    expect(html).not.toContain('<img')
    expect(html).toContain(`background:#c9a227;padding:26px`)
    expect(html).toContain('color:#111111') // dark words on gold
  })

  it('never puts a non-https address in the email', () => {
    const html = brandEmailHtml('<p>x</p>', { ...brand, logoUrl: 'http://localhost:3060/logo.png', siteUrl: 'javascript:alert(1)' })
    expect(html).not.toContain('<img')
    expect(html).not.toContain('localhost')
    expect(html).not.toContain('javascript:')
  })

  it("escapes what comes from the shop's record", () => {
    const html = brandEmailHtml('<p>x</p>', { ...brand, logoUrl: null, shopName: '<b>Shop</b>', addressLine: '1 <i>Main</i>' })
    expect(html).not.toContain('<b>Shop</b>')
    expect(html).toContain('&lt;b&gt;Shop&lt;/b&gt;')
    expect(html).toContain('1 &lt;i&gt;Main&lt;/i&gt;')
  })

  it('falls back to the default colour and leaves empty parts out', () => {
    const html = brandEmailHtml('<p>x</p>', { shopName: 'Shop', logoUrl: null, accentColor: 'red', addressLine: null, phone: null, siteUrl: null })
    expect(html).toContain(DEFAULT_EMAIL_ACCENT)
    expect(html).not.toContain('tel:')
    expect(html).not.toContain('<a ')
  })

  it("sends a shop's own whole page as it is", () => {
    const page = '<!DOCTYPE html><html><body>Sale!</body></html>'
    expect(brandEmailHtml(page, brand)).toBe(page)
    expect(isWholeHtmlDocument('<div>hi</div>')).toBe(false)
  })
})

describe('colour helpers', () => {
  it('accepts only #rrggbb', () => {
    expect(emailAccent('#ABCDEF')).toBe('#abcdef')
    expect(emailAccent('#abc')).toBe(DEFAULT_EMAIL_ACCENT)
    expect(emailAccent(null)).toBe(DEFAULT_EMAIL_ACCENT)
  })
  it('picks words that read on the colour', () => {
    expect(readableOn('#0b1f3a')).toBe('#ffffff')
    expect(readableOn('#ffffff')).toBe('#111111')
    expect(readableOn('#C9A227')).toBe('#111111')
  })
  it('shortens a site address for reading', () => {
    expect(siteLabel('https://www.shop.com/')).toBe('shop.com')
    expect(siteLabel('https://app.example.com/s/shop')).toBe('app.example.com/s/shop')
  })
})
