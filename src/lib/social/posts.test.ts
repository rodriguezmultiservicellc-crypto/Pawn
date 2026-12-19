import { describe, expect, it } from 'vitest'
import {
  buildCaption,
  cleanCaption,
  cleanHashtags,
  cleanSettings,
  fitPlan,
  itemRefusalOf,
  metalWord,
  postErrorOf,
  unknownVariables,
  weightText,
  type CaptionFacts,
} from './posts'
import { mediaSecret, mediaSignature, mediaUrl, verifyMediaLink } from './media-link'

const facts: CaptionFacts = {
  title: '14K Cuban link chain',
  metal: 'Yellow gold',
  karat: '14K',
  weight: '27.4 g',
  price: '$1,250.00',
  sku: 'INV-000123',
  store_name: "Eddy's Jewelers",
  store_phone: '(813) 555-0100',
}

describe('captions', () => {
  it('fills the template and adds the hashtags on their own paragraph', () => {
    expect(buildCaption('{title}\n{price}\n\n{store_name} · {store_phone}', facts, { includePrice: true, hashtags: 'gold #chains' })).toBe(
      "14K Cuban link chain\n$1,250.00\n\nEddy's Jewelers · (813) 555-0100\n\n#gold #chains",
    )
  })
  it('leaves the price out when the store said so, and drops the empty line', () => {
    expect(buildCaption('{title}\nPrice: {price}\n{sku}', facts, { includePrice: false, hashtags: '' })).toBe('14K Cuban link chain\nINV-000123')
  })
  it('an empty fact disappears with its separator', () => {
    expect(buildCaption('{title} · {karat} · {weight}', { ...facts, weight: '' }, { includePrice: true, hashtags: '' })).toBe('14K Cuban link chain · 14K')
    expect(buildCaption('{store_name} · {store_phone}', { ...facts, store_phone: '' }, { includePrice: true, hashtags: '' })).toBe("Eddy's Jewelers")
  })
  it('never passes 2,200 characters and keeps the hashtags', () => {
    const c = buildCaption('{title}', { ...facts, title: 'x'.repeat(3000) }, { includePrice: true, hashtags: '#gold' })
    expect(c.length).toBeLessThanOrEqual(2200)
    expect(c.endsWith('#gold')).toBe(true)
  })
  it('hashtags: letters and digits only, no repeats, at most 30', () => {
    expect(cleanHashtags('gold, #Rings rings  #14k #oro! ')).toBe('#gold #Rings #14k #oro')
    expect(cleanHashtags(Array.from({ length: 40 }, (_, i) => `t${i}`).join(' ')).split(' ')).toHaveLength(30)
    expect(cleanHashtags('  ')).toBe('')
  })
  it('names unknown variables', () => {
    expect(unknownVariables('{title} {cost} {price}')).toEqual(['cost'])
    expect(unknownVariables('{title}')).toEqual([])
  })
  it('settings: mode, template and variables are checked', () => {
    expect(cleanSettings({ mode: 'auto', captionTemplate: ' {title} ', includePrice: false, hashtags: 'oro' })).toEqual({
      ok: true,
      value: { mode: 'auto', captionTemplate: '{title}', includePrice: false, hashtags: '#oro' },
    })
    expect(cleanSettings({ mode: 'always', captionTemplate: '{title}' })).toEqual({ ok: false, error: 'social_settings_invalid' })
    expect(cleanSettings({ mode: 'ask', captionTemplate: '{cost}' })).toEqual({ ok: false, error: 'unknown_variable', detail: 'cost' })
    expect(cleanSettings({ mode: 'ask', captionTemplate: '' })).toEqual({ ok: false, error: 'social_settings_invalid' })
  })
  it('small helpers', () => {
    expect(metalWord('yellow_gold')).toBe('Yellow gold')
    expect(metalWord(null)).toBe('')
    expect(weightText(27.4)).toBe('27.4 g')
    expect(weightText(0)).toBe('')
    expect(cleanCaption('  hi  ')).toBe('hi')
    expect(cleanCaption('')).toBeNull()
    expect(cleanCaption('x'.repeat(2201))).toBeNull()
  })
})

describe('errors', () => {
  it('reads the code and the reason', () => {
    expect(postErrorOf('social_item_refused:no_photo')).toEqual({ error: 'social_item_refused', detail: 'no_photo' })
    expect(postErrorOf('social_post_exists')).toEqual({ error: 'social_post_exists', detail: null })
    expect(postErrorOf('duplicate key value')).toEqual({ error: 'failed', detail: null })
    expect(itemRefusalOf('firearm')).toBe('firearm')
    expect(itemRefusalOf('x')).toBeNull()
  })
})

describe('the photo link', () => {
  const secret = mediaSecret({ CRON_SECRET: 'a-long-enough-cron-secret' }) as Buffer
  const id = '9ada0b10-2166-4c97-8c41-cafed63ae232'
  it('needs a real secret', () => {
    expect(mediaSecret({})).toBeNull()
    expect(mediaSecret({ CRON_SECRET: 'short' })).toBeNull()
    expect(secret).toHaveLength(32)
  })
  it('verifies its own link, and nothing else', () => {
    const u = new URL(mediaUrl('https://app.example.com', secret, id, 1_800_000_000))
    expect(u.pathname).toBe(`/api/social/media/${id}.jpg`)
    const e = u.searchParams.get('e')
    const s = u.searchParams.get('s')
    expect(verifyMediaLink(secret, id, e, s, 1_800_000_000)).toBe(true)
    expect(verifyMediaLink(secret, id, e, s, 1_800_000_000 + 16 * 60)).toBe(false) // expired
    expect(verifyMediaLink(secret, 'f5240d88-2472-4c9a-9073-83df4df857c9', e, s, 1_800_000_000)).toBe(false) // another photo
    expect(verifyMediaLink(secret, id, String(Number(e) + 1), s, 1_800_000_000)).toBe(false) // a changed expiry
    expect(verifyMediaLink(secret, id, e, mediaSignature(Buffer.alloc(32), id, Number(e)), 1_800_000_000)).toBe(false) // another key
    expect(verifyMediaLink(secret, id, null, null, 1_800_000_000)).toBe(false)
    expect(verifyMediaLink(secret, id, String(1_800_000_000 + 86_400), mediaSignature(secret, id, 1_800_000_000 + 86_400), 1_800_000_000)).toBe(false) // too far ahead
  })
})

describe('fitPlan', () => {
  const aspect = (p: { width: number; height: number }) => p.width / p.height
  it('keeps a photo already in range, up to 1440 wide', () => {
    expect(fitPlan(1000, 1000, false)).toEqual({ width: 1000, height: 1000 })
    expect(fitPlan(4000, 3000, false)).toEqual({ width: 1440, height: 1080 })
  })
  it('pads a too-tall or too-wide photo into the range', () => {
    const tall = fitPlan(1000, 3000, false)
    expect(aspect(tall)).toBeCloseTo(0.8, 2)
    const wide = fitPlan(3000, 500, false)
    expect(aspect(wide)).toBeCloseTo(1.91, 2)
    expect(wide.width).toBe(1440)
  })
  it('never narrower than 320', () => {
    expect(fitPlan(100, 100, false).width).toBe(320)
  })
  it('a carousel photo is always square', () => {
    expect(fitPlan(4000, 3000, true)).toEqual({ width: 1440, height: 1440 })
    expect(fitPlan(600, 900, true)).toEqual({ width: 900, height: 900 })
  })
})
