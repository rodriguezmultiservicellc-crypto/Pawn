import { describe, expect, it } from 'vitest'
import { EMPTY_CONTACT, contactFromStored, platformContactSchema, whatsappLink } from './contact'

describe('contactFromStored', () => {
  it('keeps valid fields, blanks bad ones, drops unknown keys', () => {
    expect(
      contactFromStored({ email: 'hello@solpawn.com', company: ' RMS ', instagram: 'http://insecure', other: 'x', phone: 5 }),
    ).toEqual({ ...EMPTY_CONTACT, email: 'hello@solpawn.com', company: 'RMS' })
    expect(contactFromStored(null)).toEqual(EMPTY_CONTACT)
  })
})

describe('platformContactSchema', () => {
  it('blank is fine; an email must be an email; links must be https', () => {
    expect(platformContactSchema.safeParse(EMPTY_CONTACT).success).toBe(true)
    expect(platformContactSchema.safeParse({ ...EMPTY_CONTACT, email: 'nope' }).success).toBe(false)
    expect(platformContactSchema.safeParse({ ...EMPTY_CONTACT, tiktok: 'tiktok.com/@x' }).success).toBe(false)
    expect(platformContactSchema.safeParse({ ...EMPTY_CONTACT, tiktok: 'https://tiktok.com/@x' }).success).toBe(true)
  })
})

describe('whatsappLink', () => {
  it('digits only, needs a real number', () => {
    expect(whatsappLink('+1 (813) 555-0100')).toBe('https://wa.me/18135550100')
    expect(whatsappLink('123')).toBeNull()
  })
})
