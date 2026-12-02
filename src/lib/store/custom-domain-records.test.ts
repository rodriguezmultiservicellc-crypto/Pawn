import { describe, expect, it } from 'vitest'
import { customDomainRecords, dnsRecordLines, rootDomainOf } from './custom-domain'

describe('customDomainRecords', () => {
  it('a root domain gets an A record (a root cannot carry a CNAME)', () => {
    expect(customDomainRecords('eddysjewelers.com', 'solpawn-abc')).toEqual([
      { type: 'TXT', name: '_solpawn.eddysjewelers.com', host: '_solpawn', value: 'solpawn-abc' },
      { type: 'A', name: 'eddysjewelers.com', host: '@', value: '76.76.21.21' },
    ])
  })

  it('a subdomain gets a CNAME, hosts relative to the root', () => {
    expect(customDomainRecords('shop.eddysjewelers.com', 't')).toEqual([
      { type: 'TXT', name: '_solpawn.shop.eddysjewelers.com', host: '_solpawn.shop', value: 't' },
      { type: 'CNAME', name: 'shop.eddysjewelers.com', host: 'shop', value: 'cname.vercel-dns.com' },
    ])
  })

  it('knows two-part endings', () => {
    expect(rootDomainOf('tienda.joyeria.com.mx')).toBe('joyeria.com.mx')
    expect(customDomainRecords('joyeria.com.mx', 't')[1]?.type).toBe('A')
  })

  it('writes one line per record', () => {
    expect(dnsRecordLines(customDomainRecords('a.com', 'x'), 'Host')).toBe(
      'TXT  _solpawn.a.com  (Host: _solpawn)  →  x\nA  a.com  (Host: @)  →  76.76.21.21',
    )
  })
})
