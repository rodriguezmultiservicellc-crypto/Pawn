import { describe, expect, it } from 'vitest'
import {
  checkReturnUrl,
  cleanSiteInput,
  fillToken,
  orderLinkFor,
  productPageUrl,
  returnUrls,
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

describe('checkReturnUrl', () => {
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
