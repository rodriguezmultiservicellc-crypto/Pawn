import { describe, expect, it } from 'vitest'
import { customerMatchKeys, flagIdentityOf, flagMatches, normEmail, normIdNumber, normPhone } from './chain-flags'

describe('normalizing', () => {
  it('ID: upper case, no spaces or dashes', () => {
    expect(normIdNumber(' r123-456 789 ')).toBe('R123456789')
    expect(normIdNumber('12')).toBeNull()
  })
  it('phone: last 10 digits', () => {
    expect(normPhone('+1 (813) 555-0100')).toBe('8135550100')
    expect(normPhone('555-0100')).toBeNull()
  })
  it('email: lower case, must look like one', () => {
    expect(normEmail(' Ana@Mail.COM ')).toBe('ana@mail.com')
    expect(normEmail('ana@')).toBeNull()
  })
})

describe('flagMatches', () => {
  const flag = flagIdentityOf({ id_number: 'R123-456-789', phone: '813 555 0100', email: null })

  it('by ID number, however it was typed', () => {
    expect(flagMatches(flag, customerMatchKeys({ id_number: 'r123456789', phone: null, email: null }))).toBe(true)
  })
  it('by the second phone', () => {
    expect(
      flagMatches(flag, customerMatchKeys({ id_number: null, phone: '727 000 0000', phone_alt: '(813) 555-0100', email: null })),
    ).toBe(true)
  })
  it('not on a name alone', () => {
    expect(flagMatches(flag, customerMatchKeys({ id_number: 'X999', phone: '7270000000', email: 'a@b.co' }))).toBe(false)
  })
  it('an empty flag field never matches an empty customer field', () => {
    const noPhone = flagIdentityOf({ id_number: 'R1234', phone: null, email: null })
    expect(flagMatches(noPhone, customerMatchKeys({ id_number: null, phone: null, email: null }))).toBe(false)
  })
})
