import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { businessProfileBody, cleanBusinessProfile, profileWithStoreDefaults, cleanPhoneNumberId, goesOnWhatsapp, pickConnectedNumber, sessionOpen, validKapsoSignature, whatsappAddress } from './rules'
import { replyChannel } from '@/lib/inbox/text-inbox'
import { ADDON_TWO_WAY, ADDON_VOICE, twoWayOn, wantedAddonItems } from '@/lib/saas/addons'

describe('whatsappAddress', () => {
  it('is E.164 digits without the +', () => {
    expect(whatsappAddress('+1 (813) 555-0142')).toBe('18135550142')
    expect(whatsappAddress('813-555-0142')).toBe('18135550142')
    expect(whatsappAddress('18135550142')).toBe('18135550142')
    expect(whatsappAddress('+52 55 1234 5678')).toBe('525512345678')
    expect(whatsappAddress('555-0142')).toBe('')
    expect(whatsappAddress(null)).toBe('')
  })
})

describe('goesOnWhatsapp', () => {
  it('only through a connected number', () => {
    expect(goesOnWhatsapp({ channel: 'whatsapp', connected: false, whatsappFirst: true })).toBe(false)
  })
  it('a customer who prefers WhatsApp gets it; one who prefers texts only with "WhatsApp first"', () => {
    expect(goesOnWhatsapp({ channel: 'whatsapp', connected: true, whatsappFirst: false })).toBe(true)
    expect(goesOnWhatsapp({ channel: 'sms', connected: true, whatsappFirst: true })).toBe(true)
    expect(goesOnWhatsapp({ channel: 'sms', connected: true, whatsappFirst: false })).toBe(false)
  })
  it('email stays email', () => {
    expect(goesOnWhatsapp({ channel: 'email', connected: true, whatsappFirst: true })).toBe(false)
  })
})

describe('Kapso webhook signature', () => {
  const raw = '{"message":{"id":"wamid.X"}}'
  const secret = 'a'.repeat(64)
  const good = createHmac('sha256', secret).update(raw).digest('hex')
  it('accepts the hex HMAC of the raw body', () => {
    expect(validKapsoSignature(raw, good, secret)).toBe(true)
    expect(validKapsoSignature(raw, good.toUpperCase(), secret)).toBe(true)
  })
  it('refuses anything else', () => {
    expect(validKapsoSignature(raw + ' ', good, secret)).toBe(false)
    expect(validKapsoSignature(raw, null, secret)).toBe(false)
    expect(validKapsoSignature(raw, good, '')).toBe(false)
    expect(validKapsoSignature(raw, 'abc', secret)).toBe(false)
  })
})

describe('the 24-hour window', () => {
  const now = '2026-12-17T20:00:00Z'
  it('is open for 24 hours after their last WhatsApp message', () => {
    expect(sessionOpen('2026-12-17T08:00:00Z', now)).toBe(true)
    expect(sessionOpen('2026-12-16T20:00:00Z', now)).toBe(true)
    expect(sessionOpen('2026-12-16T19:59:00Z', now)).toBe(false)
    expect(sessionOpen(null, now)).toBe(false)
  })
  it('decides how an inbox answer goes', () => {
    expect(replyChannel({ lastInboundChannel: 'whatsapp', whatsappConnected: true, whatsappSessionOpen: true })).toBe('whatsapp')
    expect(replyChannel({ lastInboundChannel: 'whatsapp', whatsappConnected: true, whatsappSessionOpen: false })).toBe('sms')
    expect(replyChannel({ lastInboundChannel: 'whatsapp', whatsappConnected: false, whatsappSessionOpen: true })).toBe('sms')
    expect(replyChannel({ lastInboundChannel: 'sms', whatsappConnected: true, whatsappSessionOpen: true })).toBe('sms')
  })
})

describe('setup link return', () => {
  it('takes digits only', () => {
    expect(cleanPhoneNumberId('1234567890')).toBe('1234567890')
    expect(cleanPhoneNumberId('12;drop')).toBeNull()
    expect(cleanPhoneNumberId(null)).toBeNull()
  })
})

describe('the two-way texting add-on', () => {
  const prices = [{ code: ADDON_TWO_WAY, amount_monthly: '29.0000', stripe_price_monthly_id: 'price_m', stripe_price_yearly_id: 'price_y' }]
  it('is on with the inbox OR a connected WhatsApp number', () => {
    expect(twoWayOn(true, null)).toBe(true)
    expect(twoWayOn(false, 'connected')).toBe(true)
    expect(twoWayOn(false, 'pending')).toBe(false)
    expect(twoWayOn(false, null)).toBe(false)
  })
  it('bills ONE item, never two for both', () => {
    expect(wantedAddonItems({ sites: [], prices, interval: 'month', comp: false, twoWay: true })).toEqual([
      { code: ADDON_TWO_WAY, quantity: 1, priceId: 'price_m', unitCents: 2900 },
    ])
    expect(wantedAddonItems({ sites: [], prices, interval: 'year', comp: false, twoWay: true })[0].unitCents).toBe(34800)
  })
  it('nothing when off, comp, or not priced', () => {
    expect(wantedAddonItems({ sites: [], prices, interval: 'month', comp: false, twoWay: false })).toEqual([])
    expect(wantedAddonItems({ sites: [], prices, interval: 'month', comp: true, twoWay: true })).toEqual([])
    expect(wantedAddonItems({ sites: [], prices: [], interval: 'month', comp: false, twoWay: true })).toEqual([])
  })
})

describe('pickConnectedNumber', () => {
  const a = { phone_number_id: '111' }
  const b = { phone_number_id: '222' }
  const c = { phone_number_id: '333' }
  it('takes the only number', () => {
    expect(pickConnectedNumber([a], null)).toEqual({ number: a })
    expect(pickConnectedNumber([a], '111')).toEqual({ number: a })
  })
  it('takes the new one when the old number is still on the account', () => {
    expect(pickConnectedNumber([a, b], '111')).toEqual({ number: b })
  })
  it('never guesses between several', () => {
    expect(pickConnectedNumber([a, b], null)).toEqual({ error: 'several_numbers' })
    expect(pickConnectedNumber([a, b, c], '111')).toEqual({ error: 'several_numbers' })
    expect(pickConnectedNumber([], null)).toEqual({ error: 'no_number' })
  })
})

describe('cleanBusinessProfile', () => {
  const ok = { about: 'Fine jewelry since 1998', description: '', address: '3306 W Columbus Dr, Tampa FL', email: 'a@b.com', websites: ['https://eddysjewelers.com', ''], vertical: 'RETAIL' }
  it('keeps a good profile and drops blank websites', () => {
    const r = cleanBusinessProfile(ok)
    expect(r.ok && r.value.websites).toEqual(['https://eddysjewelers.com'])
  })
  it('refuses what Meta refuses', () => {
    expect(cleanBusinessProfile({ ...ok, about: 'x'.repeat(140) })).toEqual({ ok: false, field: 'about' })
    expect(cleanBusinessProfile({ ...ok, email: 'nope' })).toEqual({ ok: false, field: 'email' })
    expect(cleanBusinessProfile({ ...ok, websites: ['a.com'] })).toEqual({ ok: false, field: 'websites' })
    expect(cleanBusinessProfile({ ...ok, websites: ['https://a.com', 'https://b.com', 'https://c.com'] })).toEqual({ ok: false, field: 'websites' })
    expect(cleanBusinessProfile({ ...ok, vertical: 'JEWELRY' })).toEqual({ ok: false, field: 'vertical' })
    expect(cleanBusinessProfile({ ...ok, description: 'x'.repeat(513) })).toEqual({ ok: false, field: 'description' })
  })
  it('sends only what is filled', () => {
    const r = cleanBusinessProfile({ ...ok, about: '' })
    expect(r.ok && businessProfileBody(r.value)).toEqual({
      messaging_product: 'whatsapp', address: ok.address, email: 'a@b.com', websites: ['https://eddysjewelers.com'], vertical: 'RETAIL',
    })
  })
})

describe('profileWithStoreDefaults', () => {
  it('fills only what Meta has empty, and says which', () => {
    const r = profileWithStoreDefaults({ email: 'meta@x.com' }, { address: '1 Main St', email: 'store@x.com', website: 'eddysjewelers.com' })
    expect(r.profile.email).toBe('meta@x.com')
    expect(r.profile.address).toBe('1 Main St')
    expect(r.profile.websites).toEqual(['https://eddysjewelers.com'])
    expect(r.profile.vertical).toBe('RETAIL')
    expect(r.filled.sort()).toEqual(['address', 'vertical', 'websites'])
  })
})

describe('the AI phone answering add-on (patches/0317)', () => {
  const prices = [{ code: ADDON_VOICE, amount_monthly: '19.0000', stripe_price_monthly_id: 'price_vm', stripe_price_yearly_id: 'price_vy' }]
  it('one item while the switch is on; none when off, comp or not priced', () => {
    expect(wantedAddonItems({ sites: [], prices, interval: 'month', comp: false, voice: true })).toEqual([
      { code: ADDON_VOICE, quantity: 1, priceId: 'price_vm', unitCents: 1900 },
    ])
    expect(wantedAddonItems({ sites: [], prices, interval: 'month', comp: false, voice: false })).toEqual([])
    expect(wantedAddonItems({ sites: [], prices, interval: 'month', comp: true, voice: true })).toEqual([])
    expect(wantedAddonItems({ sites: [], prices: [], interval: 'month', comp: false, voice: true })).toEqual([])
  })
})
