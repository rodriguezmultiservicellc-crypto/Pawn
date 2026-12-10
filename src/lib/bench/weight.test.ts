import { describe, expect, it } from 'vitest'
import { linkedWeight } from './weight'

describe('linkedWeight', () => {
  it('grams -> dwt and back, 4 decimals', () => {
    expect(linkedWeight('4.27', 'g', 'dwt')).toBe('2.7457')
    expect(linkedWeight('1', 'dwt', 'g')).toBe('1.5552')
    expect(linkedWeight('2.7457', 'dwt', 'g')).toBe('4.27')
  })
  it('empty, junk or negative clears the other field', () => {
    expect(linkedWeight('', 'g', 'dwt')).toBe('')
    expect(linkedWeight('  ', 'g', 'dwt')).toBe('')
    expect(linkedWeight('abc', 'g', 'dwt')).toBe('')
    expect(linkedWeight('-1', 'g', 'dwt')).toBe('')
  })
  it('zero stays zero', () => {
    expect(linkedWeight('0', 'g', 'dwt')).toBe('0')
  })
})
