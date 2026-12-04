import { describe, expect, it } from 'vitest'
import { livePayLinkMessage, liveShareMessage, sharePhoneDigits, smsHref, whatsappHref } from './live-share'

describe('sharePhoneDigits', () => {
  it('reads a US number however it is typed', () => {
    expect(sharePhoneDigits('(813) 555-0142')).toBe('18135550142')
    expect(sharePhoneDigits('813.555.0142')).toBe('18135550142')
    expect(sharePhoneDigits('1 813 555 0142')).toBe('18135550142')
    expect(sharePhoneDigits('+1 813 555 0142')).toBe('18135550142')
  })

  it('takes an international number with + or 00', () => {
    expect(sharePhoneDigits('+53 5 123 4567')).toBe('5351234567')
    expect(sharePhoneDigits('0053 5 123 4567')).toBe('5351234567')
  })

  it('refuses what is not a phone', () => {
    expect(sharePhoneDigits('')).toBeNull()
    expect(sharePhoneDigits('555-0142')).toBeNull()
    expect(sharePhoneDigits('28135550142')).toBeNull()
    expect(sharePhoneDigits('+123')).toBeNull()
  })
})

describe('share links', () => {
  const body = 'Pay here: https://x.test/s/a?b=1 & más'

  it('SMS opens Messages with the body encoded', () => {
    expect(smsHref('18135550142', body)).toBe(
      'sms:+18135550142?&body=Pay%20here%3A%20https%3A%2F%2Fx.test%2Fs%2Fa%3Fb%3D1%20%26%20m%C3%A1s',
    )
  })

  it('WhatsApp opens wa.me on the number', () => {
    expect(whatsappHref('18135550142', 'hi & bye')).toBe('https://wa.me/18135550142?text=hi%20%26%20bye')
  })

  const main = { en: '{shop}: hold {number} ({total}). Pay: {link}', es: '{shop}: apartado {number} ({total}). Paga: {link}' }
  const store = { en: 'More: {store}', es: 'Más: {store}' }
  const vars = { shop: "Eddy's Jewelers", number: 'W-12', total: '$95.00', link: 'https://x.test/p', store: 'https://x.test/s/e' }

  it('writes the message in English then Spanish', () => {
    expect(liveShareMessage([main], vars)).toBe(
      "Eddy's Jewelers: hold W-12 ($95.00). Pay: https://x.test/p\n\nEddy's Jewelers: apartado W-12 ($95.00). Paga: https://x.test/p",
    )
  })

  it('adds each extra line under its language, in order', () => {
    expect(liveShareMessage([main, store], vars)).toBe(
      "Eddy's Jewelers: hold W-12 ($95.00). Pay: https://x.test/p\nMore: https://x.test/s/e" +
        "\n\nEddy's Jewelers: apartado W-12 ($95.00). Paga: https://x.test/p\nMás: https://x.test/s/e",
    )
  })

  it('a hold message: pay line always, extras only when they apply', () => {
    const base = { shopName: 'S', orderNumber: 'LS-1', total: '$5.00', link: 'https://x.test/p', zelleOn: false, layawayOk: false, term: null, storeUrl: null }
    const plain = livePayLinkMessage(base)
    expect(plain).toContain('https://x.test/p')
    expect(plain.split('\n\n')).toHaveLength(2)
    const full = livePayLinkMessage({ ...base, zelleOn: true, layawayOk: true, term: { downPct: '20', days: 90 }, storeUrl: 'https://x.test/s' })
    const [enPart, esPart] = full.split('\n\n')
    expect(enPart.split('\n')).toHaveLength(4)
    expect(esPart.split('\n')).toHaveLength(4)
    expect(full).toContain('https://x.test/s')
    expect(full).not.toContain('{')
  })

  it('leaves an unknown placeholder as written', () => {
    expect(liveShareMessage([{ en: 'a {nope}', es: 'b' }], vars)).toBe('a {nope}\n\nb')
  })
})
