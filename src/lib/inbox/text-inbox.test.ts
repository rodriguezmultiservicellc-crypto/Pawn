import { describe, expect, it } from 'vitest'
import {
  inTab,
  inboxHref,
  inboxTabOf,
  tabLines,
  cleanReply,
  formatPhoneKey,
  mergeConversation,
  optOutOf,
  phoneKey,
  replyRule,
  sendableNumber,
  twilioSignature,
  validTwilioSignature,
  type InboxLine,
  allowedTab,
  inboxTabsFor,
  replyViaOf,
} from './text-inbox'

describe('twilioSignature', () => {
  // Twilio's own worked example (twilio.com/docs/usage/security, read 2026-12-17).
  const url = 'https://example.com/myapp.php?foo=1&bar=2'
  const params: Array<[string, string]> = [
    ['Digits', '1234'],
    ['To', '+18005551212'],
    ['From', '+14158675310'],
    ['Caller', '+14158675310'],
    ['CallSid', 'CA1234567890ABCDE'],
  ]
  it('matches the signature in Twilio’s documentation', () => {
    expect(twilioSignature('12345', url, params)).toBe('L/OH5YylLD5NRKLltdqwSvS0BnU=')
  })
  it('accepts the right header only', () => {
    expect(validTwilioSignature('12345', url, params, 'L/OH5YylLD5NRKLltdqwSvS0BnU=')).toBe(true)
    expect(validTwilioSignature('12346', url, params, 'L/OH5YylLD5NRKLltdqwSvS0BnU=')).toBe(false)
    expect(validTwilioSignature('12345', `${url}&x=1`, params, 'L/OH5YylLD5NRKLltdqwSvS0BnU=')).toBe(false)
    expect(validTwilioSignature('12345', url, [...params, ['Body', 'hi']], 'L/OH5YylLD5NRKLltdqwSvS0BnU=')).toBe(false)
    expect(validTwilioSignature('12345', url, params, null)).toBe(false)
    expect(validTwilioSignature('', url, params, 'L/OH5YylLD5NRKLltdqwSvS0BnU=')).toBe(false)
  })
})

describe('phoneKey / sendableNumber / formatPhoneKey', () => {
  it('one conversation per number, with or without +1', () => {
    expect(phoneKey('+18135550142')).toBe('8135550142')
    expect(phoneKey('(813) 555-0142')).toBe('8135550142')
    expect(phoneKey('813-555-0142')).toBe('8135550142')
  })
  it('a short code or a name is not a conversation', () => {
    expect(phoneKey('72345')).toBeNull()
    expect(phoneKey('SOLSTORE')).toBeNull()
    expect(phoneKey(null)).toBeNull()
  })
  it('sends to what Twilio gave us, else +1 and the key', () => {
    expect(sendableNumber('+18135550142', '8135550142')).toBe('+18135550142')
    expect(sendableNumber('+528135550142', '8135550142')).toBe('+528135550142')
    expect(sendableNumber(null, '8135550142')).toBe('+18135550142')
    expect(sendableNumber('+19995550000', '8135550142')).toBe('+18135550142')
    expect(formatPhoneKey('8135550142')).toBe('(813) 555-0142')
  })
})

describe('optOutOf', () => {
  it('reads Twilio’s own flag first, then the whole body', () => {
    expect(optOutOf('whatever', 'STOP')).toBe('STOP')
    expect(optOutOf(' Stop. ')).toBe('STOP')
    expect(optOutOf('UNSUBSCRIBE')).toBe('STOP')
    expect(optOutOf('optout')).toBe('STOP')
    expect(optOutOf('start')).toBe('START')
    expect(optOutOf('HELP')).toBe('HELP')
  })
  it('a sentence that contains the word is not an opt-out', () => {
    expect(optOutOf('please stop by tomorrow')).toBeNull()
    expect(optOutOf('yes I will come at 5')).toBeNull()
    expect(optOutOf('Is my ring ready?')).toBeNull()
  })
})

describe('replyRule (rule 39: no text without a yes, except answering their own message)', () => {
  const now = '2026-12-17T15:00:00Z'
  const base = { consents: [] as string[], lastOptWord: null, lastInboundAt: '2026-12-16T15:00:00Z', now }
  it('a customer who said yes: any time, no footer', () => {
    expect(replyRule({ ...base, consents: ['yes'], lastInboundAt: null })).toEqual({ ok: true, footer: false })
  })
  it('someone who wrote within the window: yes, with the opt-out footer', () => {
    expect(replyRule(base)).toEqual({ ok: true, footer: true })
    expect(replyRule({ ...base, consents: ['not_asked'] })).toEqual({ ok: true, footer: true })
  })
  it('after the window, or never wrote: no', () => {
    expect(replyRule({ ...base, lastInboundAt: '2026-12-01T15:00:00Z' })).toEqual({ ok: false, reason: 'window_closed' })
    expect(replyRule({ ...base, lastInboundAt: null })).toEqual({ ok: false, reason: 'never_wrote' })
  })
  it('STOP or a recorded no always wins, even over a yes on another record', () => {
    expect(replyRule({ ...base, lastOptWord: 'STOP', consents: ['yes'] })).toEqual({ ok: false, reason: 'said_stop' })
    expect(replyRule({ ...base, consents: ['yes', 'no'] })).toEqual({ ok: false, reason: 'consent_no' })
  })
  it('START after STOP opens the window again', () => {
    expect(replyRule({ ...base, lastOptWord: 'START' })).toEqual({ ok: true, footer: true })
  })
})

describe('cleanReply / mergeConversation', () => {
  it('1 to 640 characters of text', () => {
    expect(cleanReply('  Yes, we are open until 6.  ')).toBe('Yes, we are open until 6.')
    expect(cleanReply('   ')).toBeNull()
    expect(cleanReply('x'.repeat(641))).toBeNull()
    expect(cleanReply(7)).toBeNull()
  })
  it('both sides in time order', () => {
    const line = (id: string, direction: 'in' | 'out', at: string): InboxLine => ({ id, direction, body: id, at, kind: null, status: null, media: 0, channel: 'sms' })
    const out = mergeConversation([line('a', 'in', '2026-12-17T10:00:00Z'), line('c', 'in', '2026-12-17T12:00:00Z')], [line('b', 'out', '2026-12-17T11:00:00Z'), line('d', 'out', '2026-12-17T12:00:00Z')])
    expect(out.map((l) => l.id)).toEqual(['a', 'b', 'c', 'd'])
  })
})

describe('inbox tabs', () => {
  it('reads the tab from the address', () => {
    expect(inboxTabOf('whatsapp')).toBe('whatsapp')
    expect(inboxTabOf('sms')).toBe('sms')
    expect(inboxTabOf('x')).toBe('all')
    expect(inboxTabOf(undefined)).toBe('all')
  })
  it('puts a conversation in the tab of the channels the person wrote on', () => {
    const both = new Set(['sms', 'whatsapp'])
    expect(inTab(both, 'whatsapp')).toBe(true)
    expect(inTab(new Set(['sms']), 'whatsapp')).toBe(false)
    expect(inTab(undefined, 'all')).toBe(true)
  })
  it('shows only that channel’s lines', () => {
    const lines = [{ channel: 'sms' as const, n: 1 }, { channel: 'whatsapp' as const, n: 2 }]
    expect(tabLines(lines, 'whatsapp').map((l) => l.n)).toEqual([2])
    expect(tabLines(lines, 'all').map((l) => l.n)).toEqual([1, 2])
  })
  it('builds the address', () => {
    expect(inboxHref('whatsapp', '8136475237')).toBe('/messages?c=whatsapp&n=8136475237')
    expect(inboxHref('all', '8136475237')).toBe('/messages?n=8136475237')
    expect(inboxHref('sms')).toBe('/messages?c=sms')
  })
})

describe('inbox access by permission (2026-12-18)', () => {
  it('tabs follow the two permissions', () => {
    expect(inboxTabsFor(true, true)).toEqual(['all', 'sms', 'whatsapp'])
    expect(inboxTabsFor(true, false)).toEqual(['sms'])
    expect(inboxTabsFor(false, true)).toEqual(['whatsapp'])
    expect(inboxTabsFor(false, false)).toEqual([])
  })
  it('a tab the person may not open falls back to theirs — never All without WhatsApp', () => {
    expect(allowedTab('all', inboxTabsFor(true, false))).toBe('sms')
    expect(allowedTab('whatsapp', inboxTabsFor(true, false))).toBe('sms')
    expect(allowedTab('sms', inboxTabsFor(false, true))).toBe('whatsapp')
    expect(allowedTab('all', inboxTabsFor(true, true))).toBe('all')
  })
  it('a reply goes the way its tab says', () => {
    expect(replyViaOf('all')).toBe('auto')
    expect(replyViaOf('sms')).toBe('sms')
    expect(replyViaOf('whatsapp')).toBe('whatsapp')
  })
})
