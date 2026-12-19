import { describe, expect, it } from 'vitest'
import {
  SCHEDULE_MAX_DAYS,
  cleanPlatformPost,
  cleanSchedule,
  hashtagCount,
  isPlatformPhotoPath,
  platformPhotoPath,
  platformPostErrorOf,
  platformPostState,
} from './platform'

const NOW = Date.parse('2026-12-19T15:00:00Z')
const ID = '11111111-2222-3333-4444-555555555555'
const KEY = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
const photo = (n: number) => platformPhotoPath(`0000000${n}-2222-3333-4444-555555555555`)

describe('photo paths', () => {
  it('a made path is accepted, anything else is not', () => {
    expect(isPlatformPhotoPath(platformPhotoPath(ID))).toBe(true)
    expect(isPlatformPhotoPath(`platform/${ID}.png`)).toBe(false)
    expect(isPlatformPhotoPath(`platform/../${ID}.jpg`)).toBe(false)
    expect(isPlatformPhotoPath(`${ID}/intake/${ID}.jpg`)).toBe(false)
    expect(isPlatformPhotoPath('platform/------------------------------------.jpg')).toBe(false)
    expect(isPlatformPhotoPath(null)).toBe(false)
  })
})

describe('cleanSchedule', () => {
  it('nothing, or a time already here, is now', () => {
    expect(cleanSchedule(null, NOW)).toEqual({ ok: true, when: null })
    expect(cleanSchedule('', NOW)).toEqual({ ok: true, when: null })
    expect(cleanSchedule('2026-12-19T14:00:00Z', NOW)).toEqual({ ok: true, when: null })
    expect(cleanSchedule('2026-12-19T15:00:30Z', NOW)).toEqual({ ok: true, when: null })
  })
  it('a later time is kept as an ISO moment', () => {
    expect(cleanSchedule('2026-12-20T09:30:00-05:00', NOW)).toEqual({ ok: true, when: '2026-12-20T14:30:00.000Z' })
  })
  it('refuses nonsense and anything too far ahead', () => {
    expect(cleanSchedule('tomorrow', NOW)).toEqual({ ok: false })
    expect(cleanSchedule(12345, NOW)).toEqual({ ok: false })
    expect(cleanSchedule(new Date(NOW + (SCHEDULE_MAX_DAYS + 1) * 86_400_000).toISOString(), NOW)).toEqual({ ok: false })
  })
})

describe('cleanPlatformPost', () => {
  const good = { channelId: ID, caption: '  New arrivals #gold  ', paths: [photo(1), photo(2)], when: null, clientKey: KEY }
  it('accepts a post and trims its caption', () => {
    const r = cleanPlatformPost(good, NOW)
    expect(r).toEqual({ ok: true, value: { channelId: ID, caption: 'New arrivals #gold', paths: [photo(1), photo(2)], when: null, clientKey: KEY } })
  })
  it('needs an account and its own key', () => {
    expect(cleanPlatformPost({ ...good, channelId: 'x' }, NOW)).toEqual({ ok: false, error: 'social_post_invalid' })
    expect(cleanPlatformPost({ ...good, clientKey: undefined }, NOW)).toEqual({ ok: false, error: 'social_post_invalid' })
  })
  it('needs a caption of 1 to 2,200 characters and at most 30 hashtags', () => {
    expect(cleanPlatformPost({ ...good, caption: '   ' }, NOW)).toEqual({ ok: false, error: 'social_caption_invalid' })
    expect(cleanPlatformPost({ ...good, caption: 'x'.repeat(2201) }, NOW)).toEqual({ ok: false, error: 'social_caption_invalid' })
    const tags = Array.from({ length: 31 }, (_, i) => `#t${i}`).join(' ')
    expect(cleanPlatformPost({ ...good, caption: tags }, NOW)).toEqual({ ok: false, error: 'too_many_hashtags' })
  })
  it('needs 1 to 10 photos of its own folder, none twice', () => {
    expect(cleanPlatformPost({ ...good, paths: [] }, NOW)).toEqual({ ok: false, error: 'social_photos_invalid' })
    expect(cleanPlatformPost({ ...good, paths: [photo(1), photo(1)] }, NOW)).toEqual({ ok: false, error: 'social_photos_invalid' })
    expect(cleanPlatformPost({ ...good, paths: ['inventory/x.jpg'] }, NOW)).toEqual({ ok: false, error: 'social_photos_invalid' })
    const eleven = Array.from({ length: 11 }, (_, i) => platformPhotoPath(`000000${String(i).padStart(2, '0')}-2222-3333-4444-555555555555`))
    expect(cleanPlatformPost({ ...good, paths: eleven }, NOW)).toEqual({ ok: false, error: 'social_photos_invalid' })
  })
  it('refuses a time it cannot read', () => {
    expect(cleanPlatformPost({ ...good, when: 'soon' }, NOW)).toEqual({ ok: false, error: 'social_schedule_invalid' })
  })
})

describe('reading the list', () => {
  it('counts hashtags', () => {
    expect(hashtagCount('New #gold and #14k… #Añil_2 # not')).toBe(3)
    expect(hashtagCount('')).toBe(0)
  })
  it('a queued post whose time has not come is scheduled', () => {
    expect(platformPostState('queued', '2026-12-20T00:00:00Z', NOW)).toBe('scheduled')
    expect(platformPostState('queued', '2026-12-19T00:00:00Z', NOW)).toBe('queued')
    expect(platformPostState('queued', null, NOW)).toBe('queued')
    expect(platformPostState('posted', '2026-12-20T00:00:00Z', NOW)).toBe('posted')
  })
  it('reads the database refusals', () => {
    expect(platformPostErrorOf('social_post_changed:posted')).toBe('social_post_changed')
    expect(platformPostErrorOf('social_photos_invalid')).toBe('social_photos_invalid')
    expect(platformPostErrorOf('duplicate key value')).toBe('failed')
    expect(platformPostErrorOf(null)).toBe('failed')
  })
})
