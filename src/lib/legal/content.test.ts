import { describe, expect, it } from 'vitest'
import { DEFAULT_LEGAL_CONTENT, legalBlocks, legalContentSchema, legalFromStored } from './content'

describe('legalFromStored', () => {
  it('nothing stored = the defaults', () => {
    expect(legalFromStored(null)).toEqual(DEFAULT_LEGAL_CONTENT)
  })
  it('stored text wins; a blank title or no sections falls back per document', () => {
    const out = legalFromStored({
      es: {
        terms: { title: '', intro: 'Hola', sections: [{ heading: 'Uno', body: 'Texto' }, { heading: ' ', body: '' }] },
        privacy: { title: 'Privacidad', intro: '', sections: [] },
      },
    })
    expect(out.es.terms.title).toBe(DEFAULT_LEGAL_CONTENT.es.terms.title)
    expect(out.es.terms.intro).toBe('Hola')
    expect(out.es.terms.sections).toEqual([{ heading: 'Uno', body: 'Texto' }])
    expect(out.es.privacy.title).toBe('Privacidad')
    expect(out.es.privacy.sections).toEqual(DEFAULT_LEGAL_CONTENT.es.privacy.sections)
    expect(out.en).toEqual(DEFAULT_LEGAL_CONTENT.en)
  })
  it('a malformed document falls back whole', () => {
    expect(legalFromStored({ en: { terms: { title: 5 } } }).en.terms).toEqual(DEFAULT_LEGAL_CONTENT.en.terms)
  })
})

describe('defaults', () => {
  it('pass the save schema and have the same sections count in both languages', () => {
    expect(legalContentSchema.safeParse(DEFAULT_LEGAL_CONTENT).success).toBe(true)
    expect(DEFAULT_LEGAL_CONTENT.es.terms.sections.length).toBe(DEFAULT_LEGAL_CONTENT.en.terms.sections.length)
    expect(DEFAULT_LEGAL_CONTENT.es.privacy.sections.length).toBe(DEFAULT_LEGAL_CONTENT.en.privacy.sections.length)
  })
})

describe('legalBlocks', () => {
  it('paragraphs split on blank lines, "- " and "• " lines become one list', () => {
    expect(legalBlocks('First line\nsame paragraph\n\nSecond\n- one\n• two\nAfter')).toEqual([
      { kind: 'p', text: 'First line same paragraph' },
      { kind: 'p', text: 'Second' },
      { kind: 'ul', items: ['one', 'two'] },
      { kind: 'p', text: 'After' },
    ])
  })
})
