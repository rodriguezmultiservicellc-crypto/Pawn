import { describe, expect, it } from 'vitest'
import {
  CUSTOM_FIELDS_MAX,
  customFieldsFromDb,
  customFieldsFromEcho,
  parseCustomFields,
} from './custom-fields'

const j = (v: unknown) => JSON.stringify(v)

describe('parseCustomFields', () => {
  it('empty or missing = no fields', () => {
    expect(parseCustomFields(null)).toEqual({ ok: true, fields: [] })
    expect(parseCustomFields('')).toEqual({ ok: true, fields: [] })
    expect(parseCustomFields('[]')).toEqual({ ok: true, fields: [] })
  })

  it('trims, collapses label spaces, drops blank rows', () => {
    expect(
      parseCustomFields(
        j([
          { label: '  Ring   collection ', value: ' Vintage ' },
          { label: '', value: '  ' },
          { label: 'Engraving', value: '' },
        ]),
      ),
    ).toEqual({
      ok: true,
      fields: [
        { label: 'Ring collection', value: 'Vintage' },
        { label: 'Engraving', value: '' },
      ],
    })
  })

  it('refuses a value with no label', () => {
    expect(parseCustomFields(j([{ label: ' ', value: 'x' }]))).toEqual({ ok: false, error: 'label_missing' })
  })

  it('refuses the same label twice, case ignored', () => {
    expect(
      parseCustomFields(j([{ label: 'Maker', value: 'a' }, { label: 'maker', value: 'b' }])),
    ).toEqual({ ok: false, error: 'duplicate_label' })
  })

  it('refuses long labels and values', () => {
    expect(parseCustomFields(j([{ label: 'x'.repeat(41), value: '' }]))).toMatchObject({ error: 'label_too_long' })
    expect(parseCustomFields(j([{ label: 'L', value: 'x'.repeat(501) }]))).toMatchObject({ error: 'value_too_long' })
  })

  it('refuses more than the maximum', () => {
    const rows = Array.from({ length: CUSTOM_FIELDS_MAX + 1 }, (_, i) => ({ label: `F${i}`, value: 'v' }))
    expect(parseCustomFields(j(rows))).toEqual({ ok: false, error: 'too_many' })
  })

  it('refuses what is not a list of rows', () => {
    expect(parseCustomFields('{')).toEqual({ ok: false, error: 'bad' })
    expect(parseCustomFields(j({ label: 'a' }))).toEqual({ ok: false, error: 'bad' })
    expect(parseCustomFields(j([{ label: 3, value: 'a' }]))).toEqual({ ok: false, error: 'bad' })
    expect(parseCustomFields(j(['a']))).toEqual({ ok: false, error: 'bad' })
  })
})

describe('customFieldsFromDb / FromEcho', () => {
  it('reads leniently', () => {
    expect(customFieldsFromDb(null)).toEqual([])
    expect(customFieldsFromDb([{ label: 'A', value: 'b' }, 7, { label: '', value: '' }])).toEqual([
      { label: 'A', value: 'b' },
    ])
    expect(customFieldsFromEcho(undefined)).toBeNull()
    expect(customFieldsFromEcho('nope')).toBeNull()
    expect(customFieldsFromEcho(j([{ label: 'A', value: '' }]))).toEqual([{ label: 'A', value: '' }])
  })
})
