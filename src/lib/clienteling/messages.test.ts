import { describe, expect, it } from 'vitest'
import {
  EXAMPLE_SNIPPETS,
  TEXT_MAX,
  cleanClientMessage,
  cleanSnippet,
  contactBlock,
  defaultSubject,
  fillSnippet,
  hasVariable,
  messageBlock,
  signingName,
  snippetText,
  textEnding,
  unknownVariables,
  withEmailEnding,
  withTextEnding,
  type MessageFacts,
} from './messages'

const ok: MessageFacts = {
  noFollowups: false,
  isBanned: false,
  commPreference: 'sms',
  marketingOptIn: true,
  textConsent: 'yes',
  hasPhone: true,
  hasEmail: true,
}

describe('messageBlock', () => {
  it('lets a text and an email go to a customer who said yes to both', () => {
    expect(messageBlock('sms', ok)).toBeNull()
    expect(messageBlock('email', ok)).toBeNull()
  })
  it('stops everything for "do not contact for sales", first', () => {
    expect(messageBlock('sms', { ...ok, noFollowups: true, hasPhone: false })).toBe('do_not_contact')
    expect(messageBlock('email', { ...ok, noFollowups: true })).toBe('do_not_contact')
  })
  it('stops everything for a banned customer, right after "do not contact for sales"', () => {
    expect(messageBlock('sms', { ...ok, isBanned: true, hasPhone: false })).toBe('banned')
    expect(messageBlock('email', { ...ok, isBanned: true, commPreference: 'none', marketingOptIn: false })).toBe('banned')
    expect(messageBlock('email', { ...ok, isBanned: true, noFollowups: true })).toBe('do_not_contact')
  })
  it('stops everything for a customer who asked for no contact', () => {
    expect(messageBlock('email', { ...ok, commPreference: 'none' })).toBe('no_contact')
  })
  it('a text needs a phone and the yes to texts', () => {
    expect(messageBlock('sms', { ...ok, hasPhone: false })).toBe('no_phone')
    expect(messageBlock('sms', { ...ok, textConsent: 'not_asked' })).toBe('no_text_consent')
    expect(messageBlock('sms', { ...ok, textConsent: 'no' })).toBe('no_text_consent')
  })
  it('an email needs an email, and never the yes to texts', () => {
    expect(messageBlock('email', { ...ok, hasEmail: false })).toBe('no_email')
    expect(messageBlock('email', { ...ok, textConsent: 'no' })).toBeNull()
  })
  it('both need the yes to marketing', () => {
    expect(messageBlock('sms', { ...ok, marketingOptIn: false })).toBe('no_marketing')
    expect(messageBlock('email', { ...ok, marketingOptIn: false })).toBe('no_marketing')
  })
})

describe('contactBlock', () => {
  it('a store without email / texting set up draws that channel disabled', () => {
    expect(contactBlock('email', ok, false)).toBe('email_not_set_up')
    expect(contactBlock('sms', ok, false)).toBe('text_not_set_up')
  })
  it('set up, or not known (a failed read): the channel stays usable', () => {
    expect(contactBlock('email', ok, true)).toBeNull()
    expect(contactBlock('email', ok, null)).toBeNull()
    expect(contactBlock('sms', ok, null)).toBeNull()
  })
  it('the customer\'s reason comes first', () => {
    expect(contactBlock('email', { ...ok, hasEmail: false }, false)).toBe('no_email')
    expect(contactBlock('sms', { ...ok, textConsent: 'no' }, false)).toBe('no_text_consent')
    expect(contactBlock('email', { ...ok, noFollowups: true }, true)).toBe('do_not_contact')
  })
})

describe('cleanClientMessage', () => {
  it('takes a text', () => {
    expect(cleanClientMessage({ channel: 'sms', subject: 'ignored', body: '  Hi Maria  ' })).toEqual({
      ok: true,
      value: { channel: 'sms', subject: null, body: 'Hi Maria' },
    })
  })
  it('takes an email with a subject', () => {
    expect(cleanClientMessage({ channel: 'email', subject: ' Your ring ', body: 'It is in.' })).toEqual({
      ok: true,
      value: { channel: 'email', subject: 'Your ring', body: 'It is in.' },
    })
  })
  it('refuses another channel, no words, too many words', () => {
    expect(cleanClientMessage({ channel: 'whatsapp', subject: '', body: 'x' })).toEqual({ ok: false, error: 'bad_channel' })
    expect(cleanClientMessage({ channel: 'sms', subject: '', body: '   ' })).toEqual({ ok: false, error: 'body_required' })
    expect(cleanClientMessage({ channel: 'sms', subject: '', body: 'x'.repeat(TEXT_MAX + 1) })).toEqual({ ok: false, error: 'body_too_long' })
    expect(cleanClientMessage({ channel: 'email', subject: 'S', body: 'x'.repeat(TEXT_MAX + 1) }).ok).toBe(true)
  })
  it('an email needs a subject of 150 characters at most', () => {
    expect(cleanClientMessage({ channel: 'email', subject: ' ', body: 'x' })).toEqual({ ok: false, error: 'subject_required' })
    expect(cleanClientMessage({ channel: 'email', subject: 's'.repeat(151), body: 'x' })).toEqual({ ok: false, error: 'subject_too_long' })
  })
  it('refuses a message that still has a variable in it', () => {
    expect(cleanClientMessage({ channel: 'sms', subject: '', body: 'Hi {{first_name}}' })).toEqual({ ok: false, error: 'unfilled_variable' })
    expect(cleanClientMessage({ channel: 'email', subject: 'For {{first_name}}', body: 'x' })).toEqual({ ok: false, error: 'unfilled_variable' })
  })
})

describe('ready-made messages', () => {
  const vars = { first_name: 'Maria', shop_name: 'Sol Jewelers', salesperson: 'Blanca', shop_phone: '(813) 555-0100' }
  it('fills the known variables and leaves an unknown one as typed', () => {
    expect(fillSnippet('Hi {{first_name}}, it is {{ salesperson }} at {{shop_name}} {{shop_phone}}. {{nope}}', vars)).toBe(
      'Hi Maria, it is Blanca at Sol Jewelers (813) 555-0100. {{nope}}',
    )
  })
  it('leaves a variable whose words are not known (null) as typed, so the message is refused until a person types them', () => {
    const filled = fillSnippet('Hi {{first_name}}, it is {{salesperson}}.', { ...vars, salesperson: null })
    expect(filled).toBe('Hi Maria, it is {{salesperson}}.')
    expect(hasVariable(filled)).toBe(true)
    expect(cleanClientMessage({ channel: 'sms', subject: '', body: filled })).toEqual({ ok: false, error: 'unfilled_variable' })
  })
  it('signs with the full name, else the username, and never with an email address', () => {
    expect(signingName({ full_name: ' Blanca Ruiz ', username: 'blanca' })).toBe('Blanca Ruiz')
    expect(signingName({ full_name: '  ', username: 'blanca' })).toBe('blanca')
    expect(signingName({ full_name: null, username: null })).toBeNull()
    expect(signingName({ full_name: 'blanca@example.com', username: null })).toBeNull()
    expect(signingName({ full_name: null, username: 'phone@shop.invalid' })).toBeNull()
    expect(signingName(null)).toBeNull()
  })
  it('knows when a variable is left', () => {
    expect(hasVariable('Hi {{nope}}')).toBe(true)
    expect(hasVariable('Hi Maria')).toBe(false)
    expect(unknownVariables('{{first_name}} {{nope}} {{ other_one }}')).toEqual(['nope', 'other_one'])
  })
  it('gives the Spanish words to a Spanish-speaking customer when there are any', () => {
    expect(snippetText({ body_en: 'Hello', body_es: 'Hola' }, 'es')).toBe('Hola')
    expect(snippetText({ body_en: 'Hello', body_es: null }, 'es')).toBe('Hello')
    expect(snippetText({ body_en: 'Hello', body_es: 'Hola' }, 'en')).toBe('Hello')
  })
  it('cleans one to save', () => {
    expect(cleanSnippet({ title: ' Piece is in ', body_en: ' Hi {{first_name}} ', body_es: '  ' })).toEqual({
      ok: true,
      value: { title: 'Piece is in', body_en: 'Hi {{first_name}}', body_es: null },
    })
    expect(cleanSnippet({ title: '', body_en: 'x', body_es: '' })).toEqual({ ok: false, error: 'snippet_title_required' })
    expect(cleanSnippet({ title: 't'.repeat(61), body_en: 'x', body_es: '' })).toEqual({ ok: false, error: 'snippet_title_too_long' })
    expect(cleanSnippet({ title: 't', body_en: ' ', body_es: '' })).toEqual({ ok: false, error: 'snippet_body_required' })
    expect(cleanSnippet({ title: 't', body_en: 'x'.repeat(601), body_es: '' })).toEqual({ ok: false, error: 'snippet_body_too_long' })
    expect(cleanSnippet({ title: 't', body_en: 'x', body_es: 'y'.repeat(601) })).toEqual({ ok: false, error: 'snippet_body_too_long' })
    expect(cleanSnippet({ title: 't', body_en: 'Hi {{frist_name}}', body_es: '' })).toEqual({ ok: false, error: 'snippet_bad_variable' })
    expect(cleanSnippet({ title: 't', body_en: 'Hi', body_es: 'Hola {{nombre}}' })).toEqual({ ok: false, error: 'snippet_bad_variable' })
  })
  it('ships examples that are themselves valid, in both languages', () => {
    expect(EXAMPLE_SNIPPETS.length).toBeGreaterThan(0)
    for (const s of EXAMPLE_SNIPPETS) {
      expect(cleanSnippet({ title: s.title, body_en: s.body_en, body_es: s.body_es }).ok).toBe(true)
      expect(s.body_es.trim()).not.toBe('')
    }
  })
})

describe('what is added after the words', () => {
  it('adds how to reach the store to a text, in the customer\'s language', () => {
    expect(textEnding('en', '(813) 555-0100')).toBe('Call us: (813) 555-0100')
    expect(textEnding('es', '(813) 555-0100')).toBe('Llámenos: (813) 555-0100')
    expect(withTextEnding('Hi Maria', 'en', '(813) 555-0100')).toBe('Hi Maria\nCall us: (813) 555-0100')
  })
  it('adds nothing when the store has no phone, or the message already has it', () => {
    expect(textEnding('en', null)).toBe('')
    expect(textEnding('en', 'ask')).toBe('')
    expect(withTextEnding('Hi Maria', 'en', null)).toBe('Hi Maria')
    expect(withTextEnding('Call me at 813-555-0100', 'en', '(813) 555-0100')).toBe('Call me at 813-555-0100')
  })
  it('adds the line that stops these emails', () => {
    expect(withEmailEnding('Hi', 'en', 'Sol Jewelers', 'https://x.test/u?t=1')).toBe(
      'Hi\n\nTo stop getting emails like this from Sol Jewelers: https://x.test/u?t=1',
    )
    expect(withEmailEnding('Hola', 'es', 'Sol Jewelers', 'https://x.test/u?t=1')).toBe(
      'Hola\n\nPara dejar de recibir correos como este de Sol Jewelers: https://x.test/u?t=1',
    )
  })
  it('suggests a subject in the customer\'s language', () => {
    expect(defaultSubject('en', 'Sol Jewelers')).toBe('A note from Sol Jewelers')
    expect(defaultSubject('es', 'Sol Jewelers')).toBe('Un mensaje de Sol Jewelers')
  })
})
