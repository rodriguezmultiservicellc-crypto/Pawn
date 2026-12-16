import { describe, expect, it } from 'vitest'
import { cleanShopParam, portalAccess, portalLinkUrl, portalLoginPath } from './access'

describe('portalAccess (portal plan decision 2)', () => {
  const basic = ['customers', 'inventory', 'pawn']
  it('Basic: nothing', () => {
    expect(portalAccess({ comp: false, features: basic })).toEqual({ link: false, ownDomain: false })
  })
  it('Pro: the link only', () => {
    expect(portalAccess({ comp: false, features: [...basic, 'portal_link'] })).toEqual({ link: true, ownDomain: false })
  })
  it('Chain: the link and the own address', () => {
    expect(portalAccess({ comp: false, features: [...basic, 'portal_link', 'portal_own_domain'] })).toEqual({ link: true, ownDomain: true })
  })
  it('the own address alone still links (it IS a link to the portal)', () => {
    expect(portalAccess({ comp: false, features: ['portal_own_domain'] })).toEqual({ link: true, ownDomain: true })
  })
  it('complimentary websites (Eddy\'s Jewelers): everything, whatever the plan', () => {
    expect(portalAccess({ comp: true, features: [] })).toEqual({ link: true, ownDomain: true })
  })
})

describe('portal links', () => {
  it('Sol\'s portal opened for one shop', () => {
    expect(portalLoginPath('eddys')).toBe('/portal/login?shop=eddys')
    expect(portalLinkUrl({ appBase: 'https://app.soljewelrysuite.com/', slug: 'eddys' })).toBe(
      'https://app.soljewelrysuite.com/portal/login?shop=eddys',
    )
  })
  it('the own address once live', () => {
    expect(portalLinkUrl({ appBase: 'https://app.soljewelrysuite.com', slug: 'eddys', ownHost: 'account.eddysjewelers.com' })).toBe(
      'https://account.eddysjewelers.com/portal/login',
    )
  })
})

describe('cleanShopParam', () => {
  it('keeps a slug', () => {
    expect(cleanShopParam('eddys')).toBe('eddys')
    expect(cleanShopParam(' Sol-Demo-Jewelers ')).toBe('sol-demo-jewelers')
    expect(cleanShopParam(['a1', 'b'])).toBe('a1')
  })
  it('drops anything else', () => {
    for (const v of ['', '-x', 'x-', 'a/b', 'a b', '../x', 'a%2f', null, undefined]) expect(cleanShopParam(v)).toBeNull()
  })
})
