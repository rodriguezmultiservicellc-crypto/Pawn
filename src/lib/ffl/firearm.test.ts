import { describe, expect, it } from 'vitest'
import { fflError, firearmInventoryFields, isFirearmType } from './firearm'

describe('firearmInventoryFields', () => {
  it('a Firearms item carries its type, caliber and importer into stock', () => {
    expect(
      firearmInventoryFields({ pawn_category_slug: 'firearms', firearm_type: 'rifle', firearm_caliber: ' .22 LR ', firearm_importer: '' }),
    ).toEqual({ is_firearm: true, firearm_type: 'rifle', firearm_caliber: '.22 LR', firearm_importer: null })
  })
  it('an unknown type is booked as other, never dropped', () => {
    expect(firearmInventoryFields({ pawn_category_slug: 'firearms', firearm_type: null, firearm_caliber: null, firearm_importer: null }).firearm_type).toBe('other')
  })
  it('anything else is not a firearm (and carries no firearm fields)', () => {
    expect(
      firearmInventoryFields({ pawn_category_slug: 'jewelry', firearm_type: 'rifle', firearm_caliber: '9mm', firearm_importer: 'x' }),
    ).toEqual({ is_firearm: false, firearm_type: null, firearm_caliber: null, firearm_importer: null })
  })
})

describe('isFirearmType', () => {
  it('matches the database CHECK values only', () => {
    expect(isFirearmType('frame_receiver')).toBe(true)
    expect(isFirearmType('pistol')).toBe(false)
  })
})

describe('fflError', () => {
  it('maps database refusals', () => {
    expect(fflError('P0001: ffl_4473_required')).toBe('ffl_4473_required')
    expect(fflError('firearm_not_online')).toBe('firearm_not_online')
    expect(fflError('boom')).toBe('generic')
  })
})
