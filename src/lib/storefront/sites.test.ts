import { describe, expect, it } from 'vitest'
import {
  checkReturnUrl,
  cleanSiteAddresses,
  cleanSiteInput,
  defaultSiteName,
  siteAddressField,
  fillToken,
  isSiteOrder,
  orderLinkFor,
  productPageUrl,
  returnUrls,
  siteCancelRefusal,
} from './sites'

const env = { appUrl: 'https://app.soljewelrysuite.com', baseDomain: undefined }
const hosts = ['eddysjewelers.com', 'www.eddysjewelers.com']

describe('cleanSiteInput', () => {
  const raw = {
    name: ' Eddy site ',
    hosts: 'EddysJewelers.com, www.eddysjewelers.com\nwww.eddysjewelers.com',
    orderPageTemplate: 'https://eddysjewelers.com/order/{token}',
    productPageTemplate: 'https://www.eddysjewelers.com/p/{sku}',
  }
  it('cleans a good site', () => {
    expect(cleanSiteInput(raw, env)).toEqual({
      ok: true,
      value: {
        name: 'Eddy site',
        hosts,
        orderPageTemplate: 'https://eddysjewelers.com/order/{token}',
        productPageTemplate: 'https://www.eddysjewelers.com/p/{sku}',
      },
    })
  })
  it('a NAME only is a website (patches/0270): no hosts, no order page, no product page', () => {
    expect(cleanSiteInput({ name: "Eddy's Jewelers", hosts: '  ', orderPageTemplate: '', productPageTemplate: '' }, env)).toEqual({
      ok: true,
      value: { name: "Eddy's Jewelers", hosts: [], orderPageTemplate: null, productPageTemplate: null },
    })
  })
  it('hosts without an order page are fine; an order page without hosts is not', () => {
    expect(cleanSiteInput({ ...raw, orderPageTemplate: ' ', productPageTemplate: '' }, env)).toMatchObject({
      ok: true,
      value: { hosts, orderPageTemplate: null },
    })
    expect(cleanSiteInput({ ...raw, hosts: '' }, env)).toEqual({ ok: false, error: 'bad_order_template' })
    expect(cleanSiteInput({ ...raw, hosts: '', orderPageTemplate: '' }, env)).toEqual({ ok: false, error: 'bad_product_template' })
  })
  it('an empty product template is none', () => {
    const r = cleanSiteInput({ ...raw, productPageTemplate: '  ' }, env)
    expect(r.ok && r.value.productPageTemplate).toBeNull()
  })
  it('refuses what the database would refuse', () => {
    expect(cleanSiteInput({ ...raw, name: ' ' }, env)).toEqual({ ok: false, error: 'name_required' })
    expect(cleanSiteInput({ ...raw, hosts: 'not a host' }, env)).toEqual({ ok: false, error: 'bad_hosts' })
    expect(cleanSiteInput({ ...raw, hosts: 'a.com b.com c.com d.com e.com f.com' }, env)).toEqual({ ok: false, error: 'bad_hosts' })
    expect(cleanSiteInput({ ...raw, hosts: 'app.soljewelrysuite.com' }, env)).toEqual({ ok: false, error: 'app_host' })
    expect(cleanSiteInput({ ...raw, orderPageTemplate: 'https://other.com/order/{token}' }, env)).toEqual({ ok: false, error: 'bad_order_template' })
    expect(cleanSiteInput({ ...raw, orderPageTemplate: 'http://eddysjewelers.com/order/{token}' }, env)).toEqual({ ok: false, error: 'bad_order_template' })
    expect(cleanSiteInput({ ...raw, orderPageTemplate: 'https://eddysjewelers.com/order/' }, env)).toEqual({ ok: false, error: 'bad_order_template' })
    expect(cleanSiteInput({ ...raw, orderPageTemplate: 'https://eddysjewelers.com/{token}/{token}' }, env)).toEqual({ ok: false, error: 'bad_order_template' })
    expect(cleanSiteInput({ ...raw, productPageTemplate: 'https://eddysjewelers.com/p/item' }, env)).toEqual({ ok: false, error: 'bad_product_template' })
  })
})

describe('cleanSiteAddresses (Settings and PUT /site share it, T-3)', () => {
  const raw = {
    hosts: ['EddysJewelers.com', 'www.eddysjewelers.com', ' www.eddysjewelers.com '],
    orderPageTemplate: 'https://eddysjewelers.com/order/{token}',
    productPageTemplate: null as string | null,
  }
  it('takes a list: cleaned, deduped, order kept; null product page = none', () => {
    expect(cleanSiteAddresses(raw, env)).toEqual({
      ok: true,
      value: { hosts, orderPageTemplate: 'https://eddysjewelers.com/order/{token}', productPageTemplate: null },
    })
    const blank = cleanSiteAddresses({ ...raw, productPageTemplate: ' ' }, env)
    expect(blank.ok && blank.value.productPageTemplate).toBeNull()
  })
  it('refuses the same as the Settings form, and names the API field', () => {
    const err = (over: Partial<typeof raw>) => {
      const r = cleanSiteAddresses({ ...raw, ...over }, env)
      return r.ok ? null : siteAddressField(r.error)
    }
    // No hosts is allowed (patches/0270); an order page then has no host to be on.
    expect(err({ hosts: [] })).toBe('order_page')
    expect(err({ hosts: ['a.com', 'b.com', 'c.com', 'd.com', 'e.com', 'f.com'] })).toBe('hosts')
    expect(err({ hosts: ['10.0.0.1'] })).toBe('hosts')
    expect(err({ hosts: ['app.soljewelrysuite.com'] })).toBe('hosts')
    expect(err({ orderPageTemplate: 'https://{host}/order/{token}' })).toBe('order_page')
    expect(err({ orderPageTemplate: 'https://other.com/order/{token}' })).toBe('order_page')
    expect(err({ productPageTemplate: 'https://eddysjewelers.com/shop/item' })).toBe('product_page')
    expect(err({ productPageTemplate: 'https://eddysjewelers.com:8443/shop/{sku}' })).toBe('product_page')
  })
})

describe('defaultSiteName', () => {
  it("is the shop's dba, else its name, without typing", () => {
    expect(defaultSiteName({ dba: "Eddy's Jewelers", name: "Eddy's Jewelers Corp." }, [])).toBe("Eddy's Jewelers")
    expect(defaultSiteName({ dba: '  ', name: "Eddy's Jewelers Corp." }, [])).toBe("Eddy's Jewelers Corp.")
    expect(defaultSiteName({ dba: null, name: null }, [])).toBe('Website')
  })
  it('adds " 2", " 3"… when a website of the store already has it (case and spaces ignored)', () => {
    expect(defaultSiteName({ dba: 'Acme' }, ['acme '])).toBe('Acme 2')
    expect(defaultSiteName({ dba: 'Acme' }, ['Acme', 'Acme 2', 'Other'])).toBe('Acme 3')
  })
  it('fits 80 characters, suffix included', () => {
    const long = 'x'.repeat(90)
    expect(defaultSiteName({ dba: long }, [])).toHaveLength(80)
    const second = defaultSiteName({ dba: long }, ['x'.repeat(80)])
    expect(second).toHaveLength(80)
    expect(second.endsWith(' 2')).toBe(true)
  })
})

describe('checkReturnUrl', () => {
  it('a website with no hosts yet refuses every return_url (bad_return_url)', () => {
    expect(checkReturnUrl('https://eddysjewelers.com/order/{token}', [])).toBeNull()
  })
  it('takes https on a registered host with {token} once', () => {
    expect(checkReturnUrl('https://eddysjewelers.com/order/{token}', hosts)).toBe('https://eddysjewelers.com/order/{token}')
    expect(checkReturnUrl('https://www.eddysjewelers.com/o?t={token}&x=1', hosts)).toBe('https://www.eddysjewelers.com/o?t={token}&x=1')
  })
  it('refuses another host, a port, user info, a fragment, http, or no {token}', () => {
    expect(checkReturnUrl('https://evil.com/order/{token}', hosts)).toBeNull()
    expect(checkReturnUrl('https://eddysjewelers.com.evil.com/order/{token}', hosts)).toBeNull()
    expect(checkReturnUrl('https://eddysjewelers.com:8443/order/{token}', hosts)).toBeNull()
    expect(checkReturnUrl('https://x@eddysjewelers.com/order/{token}', hosts)).toBeNull()
    expect(checkReturnUrl('https://eddysjewelers.com/order/{token}#top', hosts)).toBeNull()
    expect(checkReturnUrl('http://eddysjewelers.com/order/{token}', hosts)).toBeNull()
    expect(checkReturnUrl('https://eddysjewelers.com/order/', hosts)).toBeNull()
    expect(checkReturnUrl('javascript:alert(1)//{token}', hosts)).toBeNull()
  })
})

describe('links', () => {
  it('fills the token and adds paid / cancelled', () => {
    const filled = fillToken('https://eddysjewelers.com/order/{token}', 'abc_DEF-123')
    expect(filled).toBe('https://eddysjewelers.com/order/abc_DEF-123')
    expect(returnUrls(filled)).toEqual({
      success: 'https://eddysjewelers.com/order/abc_DEF-123?paid=1',
      cancel: 'https://eddysjewelers.com/order/abc_DEF-123?cancelled=1',
    })
    expect(returnUrls('https://eddysjewelers.com/o?t=abc').success).toBe('https://eddysjewelers.com/o?t=abc&paid=1')
  })
  it('a product link encodes the sku', () => {
    expect(productPageUrl('https://eddysjewelers.com/p/{sku}', 'INV 1/2')).toBe('https://eddysjewelers.com/p/INV%201%2F2')
  })
  it('an order message links to the site while it has one, else to Sol', () => {
    expect(orderLinkFor({ solLink: 'https://app/s/eddys/order/T', siteTemplate: 'https://e.com/order/{token}', token: 'T' })).toBe('https://e.com/order/T')
    expect(orderLinkFor({ solLink: 'https://app/s/eddys/order/T', siteTemplate: null, token: 'T' })).toBe('https://app/s/eddys/order/T')
  })
})

describe('isSiteOrder / siteCancelRefusal', () => {
  const card = { siteId: 'site-1', paymentChoice: null }
  it('only the calling site\'s orders', () => {
    expect(isSiteOrder(card, 'site-1')).toBe(true)
    expect(isSiteOrder(card, 'site-2')).toBe(false)
    expect(isSiteOrder({ siteId: null }, 'site-1')).toBe(false)
    expect(isSiteOrder(null, 'site-1')).toBe(false)
  })
  it('another site, Sol\'s store or no order = not_found', () => {
    expect(siteCancelRefusal(card, 'site-2')).toBe('not_found')
    expect(siteCancelRefusal({ siteId: null, paymentChoice: null }, 'site-1')).toBe('not_found')
    expect(siteCancelRefusal(null, 'site-1')).toBe('not_found')
  })
  it('a Zelle order of the site = not_pending (the transfer may be sent); a card order goes on', () => {
    expect(siteCancelRefusal({ siteId: 'site-1', paymentChoice: 'zelle' }, 'site-1')).toBe('not_pending')
    expect(siteCancelRefusal(card, 'site-1')).toBeNull()
  })
})
