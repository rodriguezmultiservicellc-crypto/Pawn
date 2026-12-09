import { describe, expect, it } from 'vitest'
import { itemSearchTerms } from './item-search-words'

const alts = (term: string) => term.split('|')

describe('itemSearchTerms', () => {
  it('a Spanish word also searches its English words', () => {
    const [t] = itemSearchTerms('anillo')
    expect(alts(t)).toEqual(expect.arrayContaining(['anillo', 'ring']))
  })

  it('forgives gender, plural and accents', () => {
    expect(alts(itemSearchTerms('Amarillas')[0])).toContain('yellow')
    expect(alts(itemSearchTerms('aretes')[0])).toContain('earring')
    expect(alts(itemSearchTerms('pulseras')[0])).toContain('bracelet')
    expect(alts(itemSearchTerms('rubí')[0])).toEqual(expect.arrayContaining(['rubí', 'rubi', 'ruby']))
    expect(alts(itemSearchTerms('blanca')[0])).toContain('white')
  })

  it('keeps every word as its own term (all must match)', () => {
    const t = itemSearchTerms('oro blanco anillo')
    expect(t).toHaveLength(3)
    expect(alts(t[0])).toContain('gold')
    expect(alts(t[1])).toContain('white')
    expect(alts(t[2])).toContain('ring')
  })

  it('reads a weight, glued or apart, as grams', () => {
    expect(itemSearchTerms('8 gramos')).toEqual(['8g'])
    expect(itemSearchTerms('8,5g')).toEqual(['8.5g'])
    expect(itemSearchTerms('5.4 g anillo')[0]).toBe('5.4g')
    expect(itemSearchTerms('8gramos')).toEqual(['8g'])
  })

  it('reads a karat, glued or apart', () => {
    expect(itemSearchTerms('14 kilates')).toEqual(['14k'])
    expect(itemSearchTerms('10 k')).toEqual(['10k'])
    expect(itemSearchTerms('14kt')).toEqual(['14k'])
    expect(itemSearchTerms('14k')).toEqual(['14k'])
  })

  it('an English plural also tries its singular; other words stay as typed', () => {
    expect(alts(itemSearchTerms('rings')[0])).toEqual(['rings', 'ring'])
    expect(itemSearchTerms('glass')).toEqual(['glass'])
    expect(itemSearchTerms('c/z')).toEqual(['c/z'])
  })

  it('stops at six terms', () => {
    expect(itemSearchTerms('a b c d e f g h')).toHaveLength(6)
  })
})
