import { describe, expect, test } from 'vitest'
import { sendRefusalOf } from './send-refusal'

describe('sendRefusalOf', () => {
  test('a store without the channel set up says so — never "the service refused it"', () => {
    expect(sendRefusalOf('not_configured', 'email')).toBe('email_not_set_up')
    expect(sendRefusalOf('not_configured', 'sms')).toBe('text_not_set_up')
  })
  test('only the service refusing it is send_failed', () => {
    expect(sendRefusalOf('provider_failed', 'email')).toBe('send_failed')
    expect(sendRefusalOf('provider_failed', 'sms')).toBe('send_failed')
  })
  test('the customer\'s reasons', () => {
    expect(sendRefusalOf('no_text_consent', 'sms')).toBe('no_text_consent')
    expect(sendRefusalOf('opted_out_preference', 'email')).toBe('no_contact')
    expect(sendRefusalOf('no_destination', 'sms')).toBe('no_phone')
    expect(sendRefusalOf('no_destination', 'email')).toBe('no_email')
    expect(sendRefusalOf('customer_not_found', 'email')).toBe('not_found')
  })
  test('anything else is a plain failure', () => {
    for (const r of ['held', 'template_missing', 'template_disabled', 'tenant_not_found'] as const) {
      expect(sendRefusalOf(r, 'email')).toBe('failed')
    }
  })
})
