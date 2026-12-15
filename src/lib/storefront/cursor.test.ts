import { describe, expect, it } from 'vitest'
import { decodeCursor, encodeCursor } from './cursor'

describe('items cursor', () => {
  it('round-trips the database moment (microseconds kept) and the sku', () => {
    const c = { at: '2026-12-15T14:03:11.204123+00:00', sku: 'INV-004512' }
    const raw = encodeCursor(c)
    expect(raw).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(decodeCursor(raw)).toEqual(c)
  })
  it('refuses anything it did not make', () => {
    expect(decodeCursor(undefined)).toBeNull()
    expect(decodeCursor('')).toBeNull()
    expect(decodeCursor('not-base64-json')).toBeNull()
    expect(decodeCursor(Buffer.from('["x","a"]').toString('base64url'))).toBeNull()
    expect(decodeCursor(Buffer.from('["2026-12-15T00:00:00Z",""]').toString('base64url'))).toBeNull()
    expect(decodeCursor(Buffer.from('{"at":"2026-12-15T00:00:00Z"}').toString('base64url'))).toBeNull()
    expect(decodeCursor('a'.repeat(401))).toBeNull()
  })
})
