import { describe, expect, it } from 'vitest'
import { deviceName, isSessionStatus, sessionIdOfToken } from './sign-in-devices'

const tok = (payload: object) =>
  `x.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.y`

describe('deviceName', () => {
  it('names common browsers and systems', () => {
    expect(
      deviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'),
    ).toEqual({ browser: 'Chrome', os: 'Windows' })
    expect(
      deviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0'),
    ).toEqual({ browser: 'Edge', os: 'Windows' })
    expect(
      deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'),
    ).toEqual({ browser: 'Safari', os: 'iPhone' })
    expect(
      deviceName('Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0 Mobile Safari/537.36'),
    ).toEqual({ browser: 'Samsung Internet', os: 'Android' })
    expect(deviceName('Mozilla/5.0 (Macintosh; Intel Mac OS X 14.5; rv:132.0) Gecko/20100101 Firefox/132.0')).toEqual({
      browser: 'Firefox',
      os: 'Mac',
    })
  })
  it('says nothing for an empty or unknown agent', () => {
    expect(deviceName(null)).toEqual({ browser: null, os: null })
    expect(deviceName('node-fetch/1.0')).toEqual({ browser: null, os: null })
  })
})

describe('sessionIdOfToken', () => {
  it('reads session_id', () => {
    expect(sessionIdOfToken(tok({ session_id: '3f1c2a4e-1b2c-4d5e-8f90-123456789abc' }))).toBe(
      '3f1c2a4e-1b2c-4d5e-8f90-123456789abc',
    )
  })
  it('refuses junk', () => {
    expect(sessionIdOfToken(null)).toBeNull()
    expect(sessionIdOfToken('abc')).toBeNull()
    expect(sessionIdOfToken(tok({ session_id: 'nope' }))).toBeNull()
    expect(sessionIdOfToken('x.!!!.y')).toBeNull()
  })
})

describe('isSessionStatus', () => {
  it('knows the answers of session_status()', () => {
    for (const s of ['alive', 'gone', 'other_device', 'everywhere', 'by_owner', 'deactivated']) expect(isSessionStatus(s)).toBe(true)
    expect(isSessionStatus('x')).toBe(false)
  })
})
