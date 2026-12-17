import { describe, expect, it } from 'vitest'
import { EMPTY_CONTACT, addressLines, addressPartsFromText, contactFromStored, platformContactSchema, whatsappLink } from './contact'

describe('contactFromStored', () => {
  it('keeps valid fields, blanks bad ones, drops unknown keys', () => {
    expect(
      contactFromStored({ email: 'hello@solpawn.com', company: ' RMS ', instagram: 'http://insecure', other: 'x', phone: 5 }),
    ).toEqual({ ...EMPTY_CONTACT, email: 'hello@solpawn.com', company: 'RMS' })
    expect(contactFromStored(null)).toEqual(EMPTY_CONTACT)
  })
  it('builds the one-line address from the parts, whatever was stored in it', () => {
    const c = contactFromStored({ street: '3308 W. Columbus Dr.', street2: 'Suite 2', city: 'Tampa', state: 'fl', postal: '33607', address: 'old' })
    expect(c).toMatchObject({ state: 'FL', address: '3308 W. Columbus Dr., Suite 2, Tampa, FL 33607' })
    expect(addressLines(c)).toEqual(['3308 W. Columbus Dr., Suite 2', 'Tampa, FL 33607'])
  })
  it('an address saved before the parts: split when it has commas, else all of it in street', () => {
    expect(contactFromStored({ address: '3308 W. Columbus Dr., Tampa, FL, 33607' })).toMatchObject({
      street: '3308 W. Columbus Dr.',
      city: 'Tampa',
      state: 'FL',
      postal: '33607',
      address: '3308 W. Columbus Dr., Tampa, FL 33607',
    })
    expect(contactFromStored({ address: '3308 W. Columbus Dr. Tampa FL. 33607' })).toMatchObject({
      street: '3308 W. Columbus Dr. Tampa FL. 33607',
      city: '',
    })
  })
})

describe('addressPartsFromText', () => {
  it('needs the commas to tell the city from the street', () => {
    expect(addressPartsFromText('1 Main St, Miami, FL. 33144-1234')).toEqual({ street: '1 Main St', street2: '', city: 'Miami', state: 'FL', postal: '33144-1234' })
    expect(addressPartsFromText('Tampa, Florida').street).toBe('Tampa, Florida')
    expect(addressPartsFromText('3308 W. Columbus Dr. \nTampa FL. 33607')).toEqual({ street: '3308 W. Columbus Dr.', street2: '', city: 'Tampa', state: 'FL', postal: '33607' })
  })
})

describe('platformContactSchema', () => {
  it('blank is fine; an email must be an email; links must be https', () => {
    expect(platformContactSchema.safeParse(EMPTY_CONTACT).success).toBe(true)
    expect(platformContactSchema.safeParse({ ...EMPTY_CONTACT, email: 'nope' }).success).toBe(false)
    expect(platformContactSchema.safeParse({ ...EMPTY_CONTACT, tiktok: 'tiktok.com/@x' }).success).toBe(false)
    expect(platformContactSchema.safeParse({ ...EMPTY_CONTACT, tiktok: 'https://tiktok.com/@x' }).success).toBe(true)
  })
  it('state is two letters, ZIP is 12345 or 12345-6789', () => {
    expect(platformContactSchema.safeParse({ ...EMPTY_CONTACT, state: 'Florida' }).success).toBe(false)
    expect(platformContactSchema.safeParse({ ...EMPTY_CONTACT, postal: '3360' }).success).toBe(false)
    expect(platformContactSchema.parse({ ...EMPTY_CONTACT, state: 'fl', postal: '33607-1234' })).toMatchObject({ state: 'FL', postal: '33607-1234' })
  })
})

describe('whatsappLink', () => {
  it('digits only, needs a real number', () => {
    expect(whatsappLink('+1 (813) 555-0100')).toBe('https://wa.me/18135550100')
    expect(whatsappLink('123')).toBeNull()
  })
})
