import { describe, expect, it } from 'vitest'
import { cleanReviewLink, inviteUsable, readInviteAnswer, readStatusAnswer, reviewsConfig } from './website-review'

const BASE = 'https://soljewelrysuite.com'

describe('reviewsConfig', () => {
  it('needs an rvk_ key; the address defaults to soljewelrysuite.com', () => {
    expect(reviewsConfig({})).toBeNull()
    expect(reviewsConfig({ SOL_REVIEWS_API_KEY: 'sk_live_nope' })).toBeNull()
    expect(reviewsConfig({ SOL_REVIEWS_API_KEY: 'rvk_abcdefgh123' })).toEqual({ base: BASE, key: 'rvk_abcdefgh123' })
  })
  it('only https, origin kept', () => {
    expect(reviewsConfig({ SOL_REVIEWS_API_KEY: 'rvk_abcdefgh123', SOL_REVIEWS_API_URL: 'http://x.com' })).toBeNull()
    expect(reviewsConfig({ SOL_REVIEWS_API_KEY: 'rvk_abcdefgh123', SOL_REVIEWS_API_URL: 'https://x.com/api/' })?.base).toBe('https://x.com')
  })
})

describe('cleanReviewLink', () => {
  it('accepts the API host’s /review/ and /es/review/ links only', () => {
    expect(cleanReviewLink('https://soljewelrysuite.com/review/rvi_abc123', BASE)).toBe('https://soljewelrysuite.com/review/rvi_abc123')
    expect(cleanReviewLink('https://soljewelrysuite.com/es/review/rvi_abc123', BASE)).toBe('https://soljewelrysuite.com/es/review/rvi_abc123')
    expect(cleanReviewLink('https://evil.com/review/rvi_abc123', BASE)).toBeNull()
    expect(cleanReviewLink('http://soljewelrysuite.com/review/rvi_abc123', BASE)).toBeNull()
    expect(cleanReviewLink('https://soljewelrysuite.com/login', BASE)).toBeNull()
    expect(cleanReviewLink(42, BASE)).toBeNull()
  })
})

describe('readInviteAnswer', () => {
  it('201 = a link', () => {
    expect(
      readInviteAnswer(201, { invite_id: 'rvi_1', url: 'https://soljewelrysuite.com/review/rvi_1abc', expires_at: '2027-03-17T00:00:00Z' }, BASE),
    ).toEqual({ kind: 'link', url: 'https://soljewelrysuite.com/review/rvi_1abc', expiresAt: '2027-03-17T00:00:00.000Z' })
  })
  it('409 already_reviewed', () => {
    expect(readInviteAnswer(409, { error: 'already_reviewed', review: { rating: 1 } }, BASE)).toEqual({ kind: 'already_reviewed' })
  })
  it('anything else fails, a foreign link too', () => {
    expect(readInviteAnswer(401, { error: 'unauthorized' }, BASE)).toEqual({ kind: 'failed', reason: 'http_401:unauthorized' })
    expect(readInviteAnswer(201, { url: 'https://evil.com/review/x1234', expires_at: '2027-01-01T00:00:00Z' }, BASE).kind).toBe('failed')
  })
})

describe('readStatusAnswer', () => {
  it('reads reviewed only — never the rating or status', () => {
    expect(readStatusAnswer(200, { reviewed: true, review: { rating: 1, status: 'rejected' } })).toEqual({ kind: 'ok', reviewed: true })
    expect(readStatusAnswer(200, { reviewed: false, review: null })).toEqual({ kind: 'ok', reviewed: false })
  })
  it('fails on a bad answer, never "not reviewed"', () => {
    expect(readStatusAnswer(503, {})).toEqual({ kind: 'failed', reason: 'http_503' })
    expect(readStatusAnswer(200, {})).toEqual({ kind: 'failed', reason: 'bad_body' })
  })
})

describe('inviteUsable', () => {
  const now = Date.parse('2027-01-01T00:00:00Z')
  it('renews within a day of expiry', () => {
    expect(inviteUsable({ url: 'u', expires_at: '2027-01-03T00:00:00Z' }, now)).toBe(true)
    expect(inviteUsable({ url: 'u', expires_at: '2027-01-01T12:00:00Z' }, now)).toBe(false)
    expect(inviteUsable(null, now)).toBe(false)
  })
})
