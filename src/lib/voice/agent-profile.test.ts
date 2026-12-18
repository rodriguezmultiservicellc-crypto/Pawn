import { describe, expect, it } from 'vitest'
import { DEFAULT_VOICE_PROFILE, cleanVoiceProfile, profileLines, readVoiceProfile } from './agent-profile'
import { defaultVoicePrompt, greetingOf, lookupsOf, type VoiceStoreFacts } from './prompt'

const STORE: VoiceStoreFacts = {
  name: "Eddy's Jewelers",
  address: '1 Main St',
  city: 'Tampa',
  state: 'FL',
  zip: '33601',
  phone: '813-876-3119',
  email: 'shop@example.com',
  hours: null,
  hasPawn: true,
  hasRepair: true,
  hasRetail: true,
}

describe('reading and cleaning the answers', () => {
  it('missing / junk = the defaults', () => {
    expect(readVoiceProfile(null)).toEqual(DEFAULT_VOICE_PROFILE)
    expect(readVoiceProfile({ language: 'fr', ids: ['dl', 'x'], lookups: { layaways: false } })).toMatchObject({
      language: 'both',
      ids: ['dl'],
      lookups: { repairs: true, layaways: false },
    })
  })
  it('refuses what cannot go in a script', () => {
    expect(cleanVoiceProfile({ pricePolicy: 'listed', priceText: '' })).toMatchObject({ ok: false, errors: [{ field: 'priceText', error: 'price_text_needed' }] })
    expect(cleanVoiceProfile({ ids: [], otherId: '' })).toMatchObject({ ok: false, errors: [{ field: 'ids', error: 'no_id' }] })
    expect(cleanVoiceProfile({ extraFacts: 'See https://x.com' })).toMatchObject({ ok: false, errors: [{ field: 'extraFacts', error: 'link' }] })
    expect(cleanVoiceProfile({ greeting: 'x'.repeat(201) })).toMatchObject({ ok: false, errors: [{ field: 'greeting', error: 'too_long' }] })
    expect(cleanVoiceProfile({})).toMatchObject({ ok: true })
  })
  it('one per line, bullets stripped', () => {
    expect(profileLines('- Free parking\n\n• Ring the bell ')).toEqual(['Free parking', 'Ring the bell'])
  })
})

describe('the script from the answers', () => {
  it('the defaults make the same script as before the questionnaire', () => {
    expect(defaultVoicePrompt(STORE, DEFAULT_VOICE_PROFILE)).toBe(defaultVoicePrompt(STORE))
  })
  it('uses the greeting, language, callback time, prices, facts and limits', () => {
    const s = defaultVoicePrompt(STORE, {
      ...DEFAULT_VOICE_PROFILE,
      greeting: 'Thank you for calling Eddy’s!',
      language: 'es',
      callbackWhen: 'within one business day',
      pricePolicy: 'listed',
      priceText: 'Ring sizing starts at $25',
      extraFacts: 'Free parking behind the store',
      neverSay: 'Anything about the owner’s family',
      holidayHours: 'Closed December 25',
      repairsBy: 'appointment',
      ids: ['passport'],
    })
    expect(s).toContain('Thank you for calling Eddy’s!')
    expect(s).toContain('Speak Latin American Spanish for the whole call')
    expect(s).toContain('call them back within one business day')
    expect(s).toContain('- Ring sizing starts at $25')
    expect(s).toContain('- Free parking behind the store')
    expect(s).toContain('- Never say or discuss: Anything about the owner’s family')
    expect(s).toContain('Closed December 25')
    expect(s).toContain('Repairs are by appointment')
    expect(s).toContain('(passport)')
    expect(greetingOf(STORE.name, { ...DEFAULT_VOICE_PROFILE, greeting: '' })).toBe("Eddy's Jewelers, how can I help you?")
  })
  it('a lookup the store switched off leaves the script and the tools', () => {
    const off = { ...DEFAULT_VOICE_PROFILE, lookups: { repairs: false, repairBalance: false, layaways: false, callerItems: false } }
    const s = defaultVoicePrompt(STORE, off)
    expect(s).not.toContain('repair_status')
    expect(s).not.toContain('layaway_status')
    expect(s).not.toContain('my_open_items')
    expect(s).toContain('Pawn tickets are private')
    expect(lookupsOf(STORE, off)).toEqual({ repairs: false, layaways: false, callerItems: false })
    expect(lookupsOf({ hasRepair: false, hasRetail: true }, DEFAULT_VOICE_PROFILE)).toEqual({ repairs: false, layaways: true, callerItems: true })
  })
})
