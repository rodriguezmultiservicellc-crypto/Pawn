import { describe, expect, it } from 'vitest'
import {
  isStaffOnlyEmail,
  isValidPin,
  isValidUsername,
  looksLikeEmail,
  newStaffOnlyEmail,
  normalizeUsername,
} from './username'

describe('usernames', () => {
  it('stores what was typed in lowercase, trimmed', () => {
    expect(normalizeUsername('  Maria.P ')).toBe('maria.p')
  })
  it('takes 3-30 of a-z 0-9 . _ - starting with a letter or digit', () => {
    for (const ok of ['maria', 'm.p', 'jose_99', '7eleven', 'a-b-c', 'a'.repeat(30)]) expect(isValidUsername(ok)).toBe(true)
    for (const bad of ['ab', '.maria', '-x1', 'Maria', 'maría', 'ma ria', 'a@b', 'a'.repeat(31), '']) expect(isValidUsername(bad)).toBe(false)
  })
  it('the sign-in box is an email only when it has an @', () => {
    expect(looksLikeEmail('maria@shop.com')).toBe(true)
    expect(looksLikeEmail('maria')).toBe(false)
  })
})

describe('no-email accounts', () => {
  it('get a never-mailed address that is recognized', () => {
    const e = newStaffOnlyEmail()
    expect(e).toMatch(/^[0-9a-f-]{36}@staff\.solpawn\.invalid$/)
    expect(isStaffOnlyEmail(e)).toBe(true)
    expect(isStaffOnlyEmail(e.toUpperCase())).toBe(true)
    expect(isStaffOnlyEmail('maria@shop.com')).toBe(false)
    expect(isStaffOnlyEmail(null)).toBe(false)
  })
})

describe('PINs', () => {
  it('are 4-8 digits', () => {
    for (const ok of ['1234', '00000000', '908172']) expect(isValidPin(ok)).toBe(true)
    for (const bad of ['123', '123456789', '12a4', ' 1234', '']) expect(isValidPin(bad)).toBe(false)
  })
})
