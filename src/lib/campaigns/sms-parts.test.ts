import { describe, expect, it } from 'vitest'
import { nonGsmCharacters, smsParts } from './sms-parts'

describe('smsParts', () => {
  it('GSM-7: 160 in one part, 153 per part after that', () => {
    expect(smsParts('a'.repeat(160))).toMatchObject({ encoding: 'gsm7', parts: 1, leftInPart: 0 })
    expect(smsParts('a'.repeat(161))).toMatchObject({ encoding: 'gsm7', parts: 2 })
    expect(smsParts('a'.repeat(306))).toMatchObject({ parts: 2, leftInPart: 0 })
    expect(smsParts('a'.repeat(307))).toMatchObject({ parts: 3 })
  })

  it('extension characters take two places and never split', () => {
    expect(smsParts('€'.repeat(80))).toMatchObject({ encoding: 'gsm7', parts: 1, units: 160 })
    expect(smsParts('€'.repeat(81))).toMatchObject({ parts: 2 })
    // 152 plain + one € (2) = 154 > 153 → the € starts part 2.
    const s = smsParts('a'.repeat(152) + '€' + 'a'.repeat(10))
    expect(s.parts).toBe(2)
    expect(s.units).toBe(164)
  })

  it('ñ, ¿ and ü stay GSM-7; á turns the whole text to UCS-2', () => {
    expect(smsParts('¿Niño pingüino?').encoding).toBe('gsm7')
    expect(smsParts('Está aquí')).toMatchObject({ encoding: 'ucs2', parts: 1 })
    expect(smsParts('á'.repeat(70))).toMatchObject({ parts: 1, leftInPart: 0 })
    expect(smsParts('á'.repeat(71))).toMatchObject({ parts: 2 })
    expect(smsParts('á'.repeat(134))).toMatchObject({ parts: 2, leftInPart: 0 })
    expect(smsParts('á'.repeat(135))).toMatchObject({ parts: 3 })
  })

  it('an emoji takes two UCS-2 places', () => {
    expect(smsParts('💎'.repeat(35))).toMatchObject({ encoding: 'ucs2', parts: 1, units: 70 })
    expect(smsParts('💎'.repeat(36))).toMatchObject({ parts: 2 })
  })

  it('empty is no part', () => {
    expect(smsParts('').parts).toBe(0)
  })

  it('names what is not GSM-7, once each', () => {
    expect(nonGsmCharacters('Sí, está 💎 sí')).toEqual(['í', 'á', '💎'])
    expect(nonGsmCharacters('Hello €')).toEqual([])
  })
})
