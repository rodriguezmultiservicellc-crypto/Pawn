import { describe, expect, test } from 'vitest'
import { chooseChannel } from './channel'

const base = { preference: 'sms' as const, consent: 'yes' as const, hasPhone: true, hasEmail: true }

describe('chooseChannel — text consent (patches/0142)', () => {
  test('texts a customer who agreed', () => {
    expect(chooseChannel(base)).toEqual({ ok: true, channel: 'sms' })
    expect(chooseChannel({ ...base, preference: 'whatsapp' })).toEqual({ ok: true, channel: 'whatsapp' })
  })

  test('not asked or no → email when on file', () => {
    expect(chooseChannel({ ...base, consent: 'not_asked' })).toEqual({ ok: true, channel: 'email' })
    expect(chooseChannel({ ...base, consent: 'no', preference: 'whatsapp' })).toEqual({ ok: true, channel: 'email' })
  })

  test('not asked and no email → refused, never a text', () => {
    expect(chooseChannel({ ...base, consent: 'not_asked', hasEmail: false })).toEqual({
      ok: false,
      reason: 'no_text_consent',
    })
  })

  test('preference "none" wins over everything', () => {
    expect(chooseChannel({ ...base, preference: 'none' })).toEqual({ ok: false, reason: 'opted_out_preference' })
  })

  test('null preference means sms', () => {
    expect(chooseChannel({ ...base, preference: null })).toEqual({ ok: true, channel: 'sms' })
  })

  test('email preference without an email falls back to sms only with consent', () => {
    expect(chooseChannel({ ...base, preference: 'email', hasEmail: false })).toEqual({ ok: true, channel: 'sms' })
    expect(chooseChannel({ ...base, preference: 'email', hasEmail: false, consent: 'no' })).toEqual({
      ok: false,
      reason: 'no_text_consent',
    })
  })

  test('a clerk forcing SMS still needs consent; forcing email does not', () => {
    expect(chooseChannel({ ...base, consent: 'not_asked', channelOverride: 'sms' })).toEqual({
      ok: false,
      reason: 'no_text_consent',
    })
    expect(chooseChannel({ ...base, consent: 'no', channelOverride: 'email' })).toEqual({ ok: true, channel: 'email' })
  })

  test('a Settings test send to a typed number skips the customer consent', () => {
    expect(chooseChannel({ ...base, consent: 'not_asked', channelOverride: 'sms', toOverride: true })).toEqual({
      ok: true,
      channel: 'sms',
    })
  })
})
