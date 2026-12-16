import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  RETRY_SECONDS,
  checkWebhookUrl,
  eventEnvelope,
  isPrivateAddress,
  isSolHost,
  newWebhookSecret,
  nextRetrySeconds,
  signatureHeader,
  storefrontSecretKind,
  verifySignatureHeader,
  webhookUrlForAudit,
} from './signing'

const env = { appUrl: 'https://app.soljewelrysuite.com', baseDomain: undefined }

describe('signatureHeader', () => {
  it('is t=<unix>,v1=<hex HMAC-SHA256 of "<t>.<body>">', () => {
    const body = '{"id":"evt_1"}'
    const expected = createHmac('sha256', 'whsec_x').update(`1700000000.${body}`).digest('hex')
    expect(signatureHeader('whsec_x', body, 1700000000)).toBe(`t=1700000000,v1=${expected}`)
  })
})

describe('verifySignatureHeader', () => {
  const body = '{"a":1}'
  const h = signatureHeader('whsec_x', body, 1700000000)
  it('accepts its own signature within 5 minutes', () => {
    expect(verifySignatureHeader(h, 'whsec_x', body, 1700000000 + 299)).toBe(true)
  })
  it('refuses another secret, another body, an old or future stamp, junk', () => {
    expect(verifySignatureHeader(h, 'whsec_y', body, 1700000000)).toBe(false)
    expect(verifySignatureHeader(h, 'whsec_x', '{"a":2}', 1700000000)).toBe(false)
    expect(verifySignatureHeader(h, 'whsec_x', body, 1700000000 + 301)).toBe(false)
    expect(verifySignatureHeader(h, 'whsec_x', body, 1700000000 - 301)).toBe(false)
    expect(verifySignatureHeader('nonsense', 'whsec_x', body, 1700000000)).toBe(false)
    expect(verifySignatureHeader('t=1700000000,v1=zz', 'whsec_x', body, 1700000000)).toBe(false)
    expect(verifySignatureHeader(h.replace('t=', 't=+'), 'whsec_x', body, 1700000000)).toBe(false)
  })
})

describe('retries', () => {
  it('back off 1 min, 5 min, 15 min, 1 h, 2 h, then every 4 h', () => {
    expect(RETRY_SECONDS).toEqual([60, 300, 900, 3600, 7200, 14400])
    expect(nextRetrySeconds(1)).toBe(60)
    expect(nextRetrySeconds(2)).toBe(300)
    expect(nextRetrySeconds(6)).toBe(14400)
    expect(nextRetrySeconds(40)).toBe(14400)
    expect(nextRetrySeconds(0)).toBe(60)
    expect(nextRetrySeconds(Number.NaN)).toBe(60)
  })
})

describe('eventEnvelope', () => {
  it('is the contract ping, with an id stable across retries', () => {
    expect(
      eventEnvelope({
        id: '0f8fad5b-d9cb-469f-a165-70867728950e',
        type: 'item.unavailable',
        created_at: '2026-12-15T14:03:11.204123+00:00',
        data: { sku: 'INV-1', state: 'sold' },
      }),
    ).toEqual({
      id: 'evt_0f8fad5bd9cb469fa16570867728950e',
      type: 'item.unavailable',
      created_at: '2026-12-15T14:03:11.204Z',
      data: { sku: 'INV-1', state: 'sold' },
    })
  })
})

describe('checkWebhookUrl', () => {
  it('takes an https address of any public host', () => {
    expect(checkWebhookUrl('https://api.tocoloro.com/hooks/sol', env)).toBe('https://api.tocoloro.com/hooks/sol')
    expect(checkWebhookUrl('  https://Eddysjewelers.com/api/sol?x=1 ', env)).toBe('https://eddysjewelers.com/api/sol?x=1')
    expect(checkWebhookUrl('https://api.tocoloro.com', env)).toBe('https://api.tocoloro.com/')
    // :443 is https' own port: the URL drops it.
    expect(checkWebhookUrl('https://api.tocoloro.com:443/h', env)).toBe('https://api.tocoloro.com/h')
  })
  it('refuses http, localhost, an IP, a private name, a port, user info, a fragment, Sol itself', () => {
    for (const u of [
      'http://api.tocoloro.com/h',
      'https://localhost/h',
      'https://127.0.0.1/h',
      'https://10.0.0.5/h',
      'https://169.254.169.254/latest',
      'https://0x7f.1/h',
      'https://2130706433/h',
      'https://[::1]/h',
      'https://[fd00::1]/h',
      'https://printer.local/h',
      'https://db.internal/h',
      'https://api.localhost/h',
      'https://api.tocoloro.com:8443/h',
      'https://a:b@api.tocoloro.com/h',
      'https://api.tocoloro.com/h#x',
      'https://app.soljewelrysuite.com/api/x',
      'https://pawn-three.vercel.app/api/x',
      'https://pawn.vercel.app/api/x',
      'https://pawn-git-main-rms.vercel.app/api/x',
      'https://pawn-a1b2c3d4e-rms.vercel.app/api/x',
      `https://api.tocoloro.com/${'x'.repeat(500)}`,
      'not a url',
      '',
    ]) expect(checkWebhookUrl(u, env), u).toBeNull()
  })
  it("takes another site's *.vercel.app address, never Sol's own deployment", () => {
    expect(checkWebhookUrl('https://tocoloro.vercel.app/api/sol', env)).toBe('https://tocoloro.vercel.app/api/sol')
    expect(checkWebhookUrl('https://tocoloro-git-main-acme.vercel.app/h', env)).toBe('https://tocoloro-git-main-acme.vercel.app/h')
    expect(checkWebhookUrl('https://pawnshop-site.vercel.app/h', env)).toBe('https://pawnshop-site.vercel.app/h')
    expect(checkWebhookUrl('https://custom-x.vercel.app/h', { ...env, vercelHosts: ['custom-x.vercel.app', undefined] })).toBeNull()
    expect(isSolHost('hooks.sol.example', { baseDomain: 'sol.example' })).toBe(true)
  })
  it('matches the database CHECK (patches/0254) on what it accepts', () => {
    const dbRule = /^https:\/\/([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(\/[^\s#]*)?$/
    for (const u of ['https://api.tocoloro.com/hooks/sol', 'https://A.example.com/x?y=1&z=a b', 'https://xn--ol-yja.com/h']) {
      const ok = checkWebhookUrl(u, env)
      if (ok) expect(dbRule.test(ok), ok).toBe(true)
    }
  })
})

describe('isPrivateAddress', () => {
  it('refuses loopback, private, link-local, CGNAT, multicast and their IPv6 forms', () => {
    for (const ip of [
      '127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1',
      '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::', 'fd00::1', 'fe80::1', 'ff02::1', '::ffff:127.0.0.1',
      '::ffff:10.0.0.1', '64:ff9b::a00:1', 'nonsense',
    ]) expect(isPrivateAddress(ip), ip).toBe(true)
  })
  it('judges an IPv6 that carries an IPv4 as that IPv4, and refuses the tunnels', () => {
    for (const ip of [
      '::127.0.0.1', '::a9fe:a9fe', '::169.254.169.254', '0:0:0:0:0:ffff:7f00:1', '::ffff:a9fe:a9fe',
      '::ffff:0:10.0.0.1', '0:0:0:0:0:0:0:1', '2002:7f00:1::', '2002:808:808::1', '2001:0:4136:e378:8000:63bf:3fff:fdd2',
      '2001:db8::1', '64:ff9b:1::1', 'fec0::1', '100::1', 'fe80::1%eth0', '198.51.100.7', '203.0.113.9', '192.0.2.1',
      '192.88.99.1',
    ]) expect(isPrivateAddress(ip), ip).toBe(true)
  })
  it('lets public addresses through', () => {
    for (const ip of [
      '8.8.8.8', '172.32.0.1', '100.128.0.1', '76.76.21.21', '2606:4700::1111', '::ffff:8.8.8.8', '::8.8.8.8',
      '2001:4860:4860::8888', '2a00:1450:4001::200e',
    ]) {
      expect(isPrivateAddress(ip), ip).toBe(false)
    }
  })
})

describe('webhookUrlForAudit', () => {
  it('keeps the address without its query string', () => {
    expect(webhookUrlForAudit('https://api.tocoloro.com/hooks/sol?key=secret&x=1')).toBe('https://api.tocoloro.com/hooks/sol')
    expect(webhookUrlForAudit('https://api.tocoloro.com/')).toBe('https://api.tocoloro.com/')
    expect(webhookUrlForAudit(null)).toBeNull()
    expect(webhookUrlForAudit('junk')).toBeNull()
  })
})

describe('secrets', () => {
  it('one Vault kind per site; secrets look like whsec_ + 43 characters', () => {
    expect(storefrontSecretKind('abc')).toBe('storefront_webhook_secret:abc')
    expect(newWebhookSecret()).toMatch(/^whsec_[A-Za-z0-9_-]{43}$/)
  })
})
