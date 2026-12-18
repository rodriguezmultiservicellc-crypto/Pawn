import { describe, expect, it } from 'vitest'
import { callerKey, cleanRcClientId, compactSecret, looksLikeJwt, parseRcNotification, rcStepOf, resolveRcCall } from './events'

const ev = (parties: unknown[], extra: Record<string, unknown> = {}) => ({
  event: '/restapi/v1.0/account/123/telephony/sessions',
  body: { telephonySessionId: 's-abc-123', parties, ...extra },
})

describe('rcStepOf', () => {
  it('maps the codes the database knows', () => {
    expect(rcStepOf('Setup')).toBe('ringing')
    expect(rcStepOf('Proceeding')).toBe('ringing')
    expect(rcStepOf('Answered')).toBe('answered')
    expect(rcStepOf('Disconnected')).toBe('ended')
    expect(rcStepOf('VoiceMail')).toBe('voicemail')
    expect(rcStepOf('Hold')).toBeNull()
    expect(rcStepOf(undefined)).toBeNull()
  })
})

describe('resolveRcCall', () => {
  it("turns the caller's outbound leg into an inbound call for the store", () => {
    const r = resolveRcCall([{ direction: 'Outbound', from: { phoneNumber: '+18135550100' }, to: { phoneNumber: '+18138763119' } }])
    expect(r?.direction).toBe('inbound')
  })
  it("trusts the store's own extension leg, inbound first", () => {
    const r = resolveRcCall([
      { direction: 'Outbound', extensionId: '1', from: { phoneNumber: '+1' } },
      { direction: 'Inbound', extensionId: '2', from: { phoneNumber: '+2' } },
    ])
    expect(r?.direction).toBe('inbound')
    expect(r?.party.extensionId).toBe('2')
  })
  it('a store extension calling out is outbound', () => {
    expect(resolveRcCall([{ direction: 'Outbound', extensionId: '9' }])?.direction).toBe('outbound')
  })
  it('no usable leg = null', () => {
    expect(resolveRcCall([{ direction: 'Sideways' }])).toBeNull()
    expect(resolveRcCall([])).toBeNull()
  })
})

describe('parseRcNotification', () => {
  it('reads a ringing inbound call', () => {
    const e = parseRcNotification(
      ev([{ direction: 'Outbound', from: { phoneNumber: '+18135550100' }, to: { phoneNumber: '+18138763119' }, status: { code: 'Proceeding' } }]),
    )
    expect(e).toEqual({ session: 's-abc-123', direction: 'inbound', from: '+18135550100', to: '+18138763119', step: 'ringing' })
  })
  it('falls back to sessionId and extension numbers', () => {
    const e = parseRcNotification({
      event: '/restapi/v1.0/account/~/telephony/sessions',
      body: { sessionId: 98765, parties: [{ direction: 'Inbound', extensionId: 4, from: { extensionNumber: '101' }, status: { code: 'Answered' } }] },
    })
    expect(e?.session).toBe('98765')
    expect(e?.from).toBe('101')
    expect(e?.step).toBe('answered')
  })
  it('ignores other events, no session, no state change', () => {
    expect(parseRcNotification({ event: '/restapi/v1.0/account/~/extension/~/message-store/instant', body: {} })).toBeNull()
    expect(parseRcNotification(ev([{ direction: 'Inbound', status: { code: 'Answered' } }], { telephonySessionId: '' }))).toBeNull()
    expect(parseRcNotification(ev([{ direction: 'Inbound', status: { code: 'Hold' } }]))).toBeNull()
    expect(parseRcNotification(null)).toBeNull()
    expect(parseRcNotification('x')).toBeNull()
  })
})

describe('credentials', () => {
  it('compacts a wrapped paste', () => {
    expect(compactSecret(' ab\ncd \t')).toBe('abcd')
    expect(compactSecret(5)).toBe('')
  })
  it('checks the client id like the CHECK', () => {
    expect(cleanRcClientId('')).toEqual({ ok: true, value: null })
    expect(cleanRcClientId(' 0abc1DEfGhIJkLmNoPqRsT ')).toEqual({ ok: true, value: '0abc1DEfGhIJkLmNoPqRsT' })
    expect(cleanRcClientId('short')).toEqual({ ok: false })
    expect(cleanRcClientId('has.dot.in.it.too')).toEqual({ ok: false })
  })
  it('recognizes a JWT', () => {
    expect(looksLikeJwt('aaa.bbb.ccc')).toBe(true)
    expect(looksLikeJwt('aaa.bbb')).toBe(false)
    expect(looksLikeJwt('a a.b.c')).toBe(false)
  })
})

describe('callerKey', () => {
  it('last 10 digits, whatever the format', () => {
    expect(callerKey('+1 (813) 296-2693')).toBe('8132962693')
    expect(callerKey('8132962693')).toBe('8132962693')
    expect(callerKey('101')).toBeNull()
  })
})
