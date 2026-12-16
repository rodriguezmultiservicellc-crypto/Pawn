import { describe, expect, test } from 'vitest'
import {
  NOT_SET_UP_LOG_TEXT,
  SETTINGS_READ_FAILED_LOG_TEXT,
  credsFailure,
  dispatchErrorCode,
  isNotConfigured,
  loggedAsNotSetUp,
  notSetUpCode,
  resendCredsProblem,
  setUpVerdict,
  smsCredsProblem,
} from './set-up'

describe('resendCredsProblem', () => {
  test('a key and a From address = set up', () => {
    expect(resendCredsProblem({ apiKey: 're_12345678abc', fromEmail: 'a@b.com' })).toBeNull()
  })
  test('no key first, then no From', () => {
    expect(resendCredsProblem({ apiKey: null, fromEmail: null })).toBe('missing_creds')
    expect(resendCredsProblem({ apiKey: null, fromEmail: 'a@b.com' })).toBe('missing_creds')
    // The key's NAME saved instead of the key (2026-12-15) is no key.
    expect(resendCredsProblem({ apiKey: "Sol — Eddy's Jewelers", fromEmail: 'a@b.com' })).toBe('missing_creds')
    expect(resendCredsProblem({ apiKey: 're_12345678abc', fromEmail: null })).toBe('missing_from')
  })
})

describe('smsCredsProblem', () => {
  const ok = { accountSid: 'AC1', authToken: 't', smsFrom: '+15550001111', messagingServiceSid: null }
  test('SID + token + a From number or a Messaging Service = set up', () => {
    expect(smsCredsProblem(ok)).toBeNull()
    expect(smsCredsProblem({ ...ok, smsFrom: null, messagingServiceSid: 'MG1' })).toBeNull()
  })
  test('no SID or no token = missing_creds; neither From nor service = missing_from', () => {
    expect(smsCredsProblem({ ...ok, accountSid: null })).toBe('missing_creds')
    expect(smsCredsProblem({ ...ok, authToken: null })).toBe('missing_creds')
    expect(smsCredsProblem({ ...ok, smsFrom: null })).toBe('missing_from')
  })
})

describe('setUpVerdict', () => {
  test('nothing missing = set up, even when a read failed', () => {
    expect(setUpVerdict(null, false)).toBe(true)
    expect(setUpVerdict(null, true)).toBe(true)
  })
  test('missing after a good read = not set up', () => {
    expect(setUpVerdict('missing_creds', false)).toBe(false)
    expect(setUpVerdict('missing_from', false)).toBe(false)
  })
  test('missing after a failed read = not known (rule 53), never "not set up"', () => {
    expect(setUpVerdict('missing_creds', true)).toBeNull()
    expect(setUpVerdict('missing_from', true)).toBeNull()
  })
})

describe('isNotConfigured', () => {
  test('only the two "not set up" reasons', () => {
    expect(isNotConfigured('missing_creds')).toBe(true)
    expect(isNotConfigured('missing_from')).toBe(true)
    for (const r of ['provider_error', 'rate_limited', 'opted_out', 'skipped_test', 'missing_content_sid']) {
      expect(isNotConfigured(r)).toBe(false)
    }
  })
})

describe('notSetUpCode / dispatchErrorCode', () => {
  test('email is email; SMS and WhatsApp are texting', () => {
    expect(notSetUpCode('email')).toBe('email_not_set_up')
    expect(notSetUpCode('sms')).toBe('text_not_set_up')
    expect(notSetUpCode('whatsapp')).toBe('text_not_set_up')
  })
  test('not_configured names the channel; every other reason stays as it is', () => {
    expect(dispatchErrorCode({ ok: false, reason: 'not_configured', channel: 'email', error: null, messageLogId: 'm' })).toBe('email_not_set_up')
    expect(dispatchErrorCode({ ok: false, reason: 'not_configured', channel: 'sms', error: null, messageLogId: 'm' })).toBe('text_not_set_up')
    expect(dispatchErrorCode({ ok: false, reason: 'provider_failed', error: 'x', messageLogId: 'm' })).toBe('provider_failed')
    expect(dispatchErrorCode({ ok: false, reason: 'no_text_consent', error: null, messageLogId: null })).toBe('no_text_consent')
  })
})

describe('credsFailure', () => {
  const texts = { missing_creds: NOT_SET_UP_LOG_TEXT.resendKey, missing_from: NOT_SET_UP_LOG_TEXT.resendFrom }
  test('nothing missing = go ahead, even after a failed read', () => {
    expect(credsFailure(null, false, texts)).toBeNull()
    expect(credsFailure(null, true, texts)).toBeNull()
  })
  test('missing after a good read = not set up, with the set-up text', () => {
    expect(credsFailure('missing_creds', false, texts)).toEqual({ reason: 'missing_creds', logText: NOT_SET_UP_LOG_TEXT.resendKey })
    expect(credsFailure('missing_from', false, texts)).toEqual({ reason: 'missing_from', logText: NOT_SET_UP_LOG_TEXT.resendFrom })
  })
  test('missing after a FAILED read = a read failure, never "not set up" (rule 53)', () => {
    for (const p of ['missing_creds', 'missing_from'] as const) {
      const f = credsFailure(p, true, texts)
      expect(f).toEqual({ reason: 'provider_error', logText: SETTINGS_READ_FAILED_LOG_TEXT })
      expect(isNotConfigured(f!.reason)).toBe(false)
      expect(loggedAsNotSetUp(f!.logText)).toBe(false)
    }
  })
})

describe('loggedAsNotSetUp', () => {
  test('the senders\' own "not set up" texts, and nothing else', () => {
    for (const text of Object.values(NOT_SET_UP_LOG_TEXT)) expect(loggedAsNotSetUp(text)).toBe(true)
    // The row Eddy's Jewelers' first Sales CRM email wrote (2026-12-15).
    expect(loggedAsNotSetUp('Resend API key not configured')).toBe(true)
    expect(loggedAsNotSetUp('Resend HTTP 422')).toBe(false)
    expect(loggedAsNotSetUp(null)).toBe(false)
    expect(loggedAsNotSetUp(undefined)).toBe(false)
  })
})
