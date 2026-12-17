import { describe, expect, it } from 'vitest'
import {
  cleanLetterBody,
  fillLetter,
  hasPlaceholder,
  letterDate,
  letterParagraphs,
  letterVars,
  missingAddress,
  recipientLines,
  titleCase,
  unknownVariables,
  type LetterLead,
} from './letters'

const lead: LetterLead = {
  company_name: 'LA MINA DE ORO JOYERIA, LLC',
  contact_name: null,
  address: '6620 W FLAGLER ST',
  city: 'MIAMI',
  state: 'fl',
  zip: '33144',
}
const sol = { company: 'Sol Jewelry Suite', phone: '(813) 296-2693', email: 'support@soljewelrysuite.com', website: 'https://soljewelrysuite.com/', address: '3308 W. Columbus Dr., Tampa, FL 33607' }
const promo = { name: 'Promotional 2027', perState: 20, months: 6, openUntil: '2027-12-31' }
const vars = (language: 'en' | 'es' = 'en') => letterVars({ lead, sol, promo, senderName: 'Eddy Rodriguez', today: '2026-12-17', language })

describe('titleCase', () => {
  it('only rewrites ALL CAPS (Sunbiz), keeps mixed case', () => {
    expect(titleCase('MIAMI')).toBe('Miami')
    expect(titleCase('6620 W FLAGLER ST')).toBe('6620 W Flagler St')
    expect(titleCase('Coral Gables')).toBe('Coral Gables')
    expect(titleCase('SAINT-JEAN')).toBe('Saint-Jean')
  })
})

describe('letterDate', () => {
  it('is written out in the letter’s language', () => {
    expect(letterDate('2026-12-17', 'en')).toBe('December 17, 2026')
    expect(letterDate('2026-12-17', 'es')).toBe('17 de diciembre de 2026')
  })
})

describe('letterVars', () => {
  it('no contact on file = a neutral greeting, never a name', () => {
    expect(vars().contact).toBe('Business Owner')
    expect(vars('es').contact).toBe('propietario(a)')
    expect(letterVars({ lead: { ...lead, contact_name: ' Maria Perez ' }, sol, promo, senderName: '', today: '2026-12-17', language: 'en' }).contact).toBe('Maria Perez')
  })
  it('the website prints without https, the sender falls back to the company', () => {
    expect(vars().sol_website).toBe('soljewelrysuite.com')
    expect(letterVars({ lead, sol, promo, senderName: ' ', today: '2026-12-17', language: 'en' }).sender_name).toBe('Sol Jewelry Suite')
  })
  it('the promo’s last day is written out', () => {
    expect(vars().promo_until).toBe('December 31, 2027')
  })
})

describe('fillLetter', () => {
  it('fills every known variable', () => {
    const r = fillLetter('Dear {{contact}} of {{ company }}, call {{sol_phone}}. — {{sender_name}}', vars())
    expect(r.text).toBe('Dear Business Owner of LA MINA DE ORO JOYERIA, LLC, call (813) 296-2693. — Eddy Rodriguez')
    expect(r.empty).toEqual([])
    expect(r.unknown).toEqual([])
  })
  it('reports a blank value and an unknown name (left as typed)', () => {
    const v = { ...vars(), sol_phone: '' }
    const r = fillLetter('Call {{sol_phone}} about {{discount}}.', v)
    expect(r.text).toBe('Call  about {{discount}}.')
    expect(r.empty).toEqual(['sol_phone'])
    expect(r.unknown).toEqual(['discount'])
    expect(hasPlaceholder(r.text)).toBe(true)
  })
  it('unknownVariables lists each once', () => {
    expect(unknownVariables('{{a_b}} {{a_b}} {{company}} {{zzz}}')).toEqual(['a_b', 'zzz'])
  })
})

describe('recipientLines / missingAddress', () => {
  it('prints the address block, Sunbiz capitals tidied', () => {
    expect(recipientLines(lead)).toEqual(['LA MINA DE ORO JOYERIA, LLC', '6620 W Flagler St', 'Miami, FL 33144'])
    expect(recipientLines({ ...lead, contact_name: 'Maria Perez' })[0]).toBe('Maria Perez')
  })
  it('says what a mailing address still needs', () => {
    expect(missingAddress(lead)).toEqual([])
    expect(missingAddress({ ...lead, address: ' ', zip: null })).toEqual(['address', 'zip'])
  })
})

describe('letterParagraphs / cleanLetterBody', () => {
  it('a blank line is a new paragraph', () => {
    expect(letterParagraphs('Dear owner,\r\n\r\nLine one\nline two\n\n\nSincerely,')).toEqual(['Dear owner,', 'Line one\nline two', 'Sincerely,'])
  })
  it('refuses too short / too long / not text', () => {
    expect(cleanLetterBody('hi')).toBeNull()
    expect(cleanLetterBody(5)).toBeNull()
    expect(cleanLetterBody('x'.repeat(6001))).toBeNull()
    expect(cleanLetterBody('Dear owner,  \r\n\r\n\r\n\r\nThank you for reading.')).toBe('Dear owner,\n\nThank you for reading.')
  })
})
