import { describe, expect, it } from 'vitest'
import { LABEL_SIZES, addressLabelHtml, fitPoints, labelSize, returnAddressLines, type LabelPage } from './label-html'

const to = ['LA MINA DE ORO JOYERIA, LLC', '6620 W Flagler St', 'Miami, FL 33144']
const sol = { street: '3308 W. Columbus Dr.', street2: '', city: 'Tampa', state: 'FL', postal: '33607' }
const from = returnAddressLines('Sol Jewelry Suite', sol)
const page = (over: Partial<LabelPage> = {}): LabelPage => ({
  size: labelSize('address'),
  to,
  from,
  which: 'to',
  title: 'Label',
  ui: { print: 'Print', hint: 'Pick the label printer.' },
  links: { sizes: LABEL_SIZES.map((s) => ({ id: s.id, name: `Size ${s.id}`, href: `?size=${s.id}` })), other: { label: 'Our return address', href: '?who=from' } },
  ...over,
})

describe('returnAddressLines', () => {
  it('three rows: company, street (+ suite), then city / state / zip', () => {
    expect(from).toEqual(['Sol Jewelry Suite', '3308 W. Columbus Dr.', 'Tampa, FL 33607'])
    expect(returnAddressLines('Sol', { ...sol, street2: 'Suite 2' })).toEqual(['Sol', '3308 W. Columbus Dr., Suite 2', 'Tampa, FL 33607'])
    expect(returnAddressLines('Sol', { street: '', street2: '', city: '', state: '', postal: '' })).toEqual(['Sol'])
  })
})

describe('labelSize / fitPoints', () => {
  it('an unknown size is the address label', () => {
    expect(labelSize('nope').id).toBe('address')
    expect(labelSize('envelope').envelope).toBe(true)
  })
  it('type shrinks for long or many lines, never under 7 pt nor over the cap', () => {
    expect(fitPoints(to, 3.34, 0.965)).toBeLessThanOrEqual(16)
    expect(fitPoints(to, 3.34, 0.965)).toBeGreaterThanOrEqual(12)
    expect(fitPoints(['X'.repeat(80)], 3.34, 0.965)).toBeLessThan(8)
    expect(fitPoints(['X'.repeat(400)], 3.34, 0.965)).toBe(7)
    expect(fitPoints(['Hi'], 4, 2)).toBe(16)
  })
})

describe('addressLabelHtml', () => {
  it('the page is the size of the label and holds the recipient', () => {
    const html = addressLabelHtml(page())
    expect(html).toContain('@page { size: 3.5in 1.125in; margin: 0; }')
    expect(html).toContain('<div>LA MINA DE ORO JOYERIA, LLC</div><div>6620 W Flagler St</div><div>Miami, FL 33144</div>')
    expect(html).not.toContain('Sol Jewelry Suite</div>')
  })
  it('the return label holds our address', () => {
    const html = addressLabelHtml(page({ which: 'from' }))
    expect(html).toContain('<div>Sol Jewelry Suite</div><div>3308 W. Columbus Dr.</div><div>Tampa, FL 33607</div>')
    expect(html).not.toContain('LA MINA')
  })
  it('an envelope prints both, ours top left', () => {
    const html = addressLabelHtml(page({ size: labelSize('envelope') }))
    expect(html).toContain('@page { size: 9.5in 4.125in; margin: 0; }')
    expect(html).toContain('class="from"')
    expect(html).toContain('LA MINA DE ORO JOYERIA, LLC')
    expect(html).toContain('Sol Jewelry Suite')
  })
  it('escapes what a person typed', () => {
    const html = addressLabelHtml(page({ to: ['A & B <LLC>', '"1" Main'] }))
    expect(html).toContain('A &amp; B &lt;LLC&gt;')
    expect(html).not.toContain('<LLC>')
  })
})
