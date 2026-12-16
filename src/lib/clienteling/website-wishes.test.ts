import { describe, expect, it } from 'vitest'
import { phoneShown, splitShopperName } from './website-wishes'

describe('splitShopperName', () => {
  it('splits first word / the rest, and copes with nothing', () => {
    expect(splitShopperName('Ana María Pérez')).toEqual({ first_name: 'Ana', last_name: 'María Pérez' })
    expect(splitShopperName('  Ana  ')).toEqual({ first_name: 'Ana', last_name: '' })
    expect(splitShopperName(null)).toEqual({ first_name: '', last_name: '' })
  })
})

describe('phoneShown', () => {
  it('formats 10 digits and leaves the rest', () => {
    expect(phoneShown('8135550199')).toBe('(813) 555-0199')
    expect(phoneShown(null)).toBe('')
  })
})
