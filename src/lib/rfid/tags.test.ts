import { describe, expect, it } from 'vitest'
import { pickSingleTag, rfidErrorOf, tagIdForDisplay } from './tags'

describe('pickSingleTag', () => {
  it('saves exactly one tag, repeats of it included', () => {
    expect(pickSingleTag(['04a1b2c3d4e5f6'])).toEqual({ ok: true, epc: '04A1B2C3D4E5F6' })
    expect(pickSingleTag(['04A1B2C3D4E5F6', ' 04a1b2c3d4e5f6\n'])).toEqual({ ok: true, epc: '04A1B2C3D4E5F6' })
  })
  it('two different tags save nothing', () => {
    expect(pickSingleTag(['04A1B2C3D4E5F6', 'E28011910000ABCD12345678'])).toEqual({ ok: false, reason: 'several' })
  })
  it('nothing read, or something that is not a tag ID', () => {
    expect(pickSingleTag([])).toEqual({ ok: false, reason: 'none' })
    expect(pickSingleTag(['  '])).toEqual({ ok: false, reason: 'none' })
    expect(pickSingleTag(['INV-000123'])).toEqual({ ok: false, reason: 'not_a_tag' })
    expect(pickSingleTag(['123'])).toEqual({ ok: false, reason: 'not_a_tag' })
  })
})

describe('rfidErrorOf', () => {
  it('reads the token and the code a tag is on', () => {
    expect(rfidErrorOf('ERROR: rfid_tag_in_use:INV-000123')).toEqual({ error: 'rfid_tag_in_use', code: 'INV-000123' })
    expect(rfidErrorOf('rfid_tag_is_a_code')).toEqual({ error: 'rfid_tag_is_a_code' })
    expect(rfidErrorOf('rfid_tag_not_active')).toEqual({ error: 'rfid_tag_not_active' })
    expect(rfidErrorOf('boom')).toEqual({ error: 'rfid_failed' })
    expect(rfidErrorOf(undefined)).toEqual({ error: 'rfid_failed' })
  })
})

describe('tagIdForDisplay', () => {
  it('groups by four', () => {
    expect(tagIdForDisplay('04A1B2C3D4E5F6')).toBe('04A1 B2C3 D4E5 F6')
    expect(tagIdForDisplay('A1B2C3D4')).toBe('A1B2 C3D4')
  })
})
