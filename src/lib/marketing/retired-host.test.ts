import { describe, expect, it } from 'vitest'
import { retiredHostRedirect } from './retired-host'

describe('retiredHostRedirect (solpawn.com retired)', () => {
  it('the home page goes to the marketing site', () => {
    expect(retiredHostRedirect('solpawn.com', '/', '')).toBe('https://soljewelrysuite.com/')
    expect(retiredHostRedirect('WWW.SolPawn.com:443', '/', '?ref=x')).toBe('https://soljewelrysuite.com/')
  })
  it('any other path keeps working on the app', () => {
    expect(retiredHostRedirect('www.solpawn.com', '/login', '?next=%2Fpawn')).toBe('https://app.soljewelrysuite.com/login?next=%2Fpawn')
    expect(retiredHostRedirect('solpawn.com', '/s/eddys/catalog', '')).toBe('https://app.soljewelrysuite.com/s/eddys/catalog')
  })
  it('every other host is left alone', () => {
    expect(retiredHostRedirect('app.soljewelrysuite.com', '/', '')).toBeNull()
    expect(retiredHostRedirect('notsolpawn.com', '/', '')).toBeNull()
    expect(retiredHostRedirect('shop.solpawn.com', '/', '')).toBeNull()
    expect(retiredHostRedirect(null, '/', '')).toBeNull()
  })
})
