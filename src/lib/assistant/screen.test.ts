import { describe, expect, it } from 'vitest'
import { SCREEN_MAX, cleanPageText, cleanScreenText, fieldValue, formatScreen, hideNumbers, isPrivateField, type ScreenSnapshot } from './screen'

describe('what is never read', () => {
  it('private fields only say they are filled', () => {
    expect(isPrivateField('Password', '', 'text')).toBe(true)
    expect(isPrivateField('', 'pin', 'password')).toBe(true)
    expect(isPrivateField('ID number', 'id_number', 'text')).toBe(true)
    expect(isPrivateField('Número de identificación', '', 'text')).toBe(true)
    expect(isPrivateField('Card number', '', 'text')).toBe(true)
    expect(isPrivateField('Envelope number', 'tracking_number', 'text')).toBe(false)
    expect(isPrivateField('First name', 'first_name', 'text')).toBe(false)
    expect(fieldValue({ label: 'ID number', name: 'id_number', type: 'text', value: 'R123456789012' })).toBe('(filled in, not read)')
    expect(fieldValue({ label: 'ID number', name: 'id_number', type: 'text', value: '   ' })).toBe('')
  })
  it('long numbers are hidden, everyday numbers stay', () => {
    expect(hideNumbers('License R123-456-78-901-0 on file')).toBe('License [number hidden] on file')
    expect(hideNumbers('Card 4242424242424242')).toBe('Card [number hidden]')
    expect(hideNumbers('Ticket PT-015665, INV-000123, $1,250.00 due 2026-12-19')).toBe('Ticket PT-015665, INV-000123, $1,250.00 due 2026-12-19')
    expect(hideNumbers('Call (813) 555-0100')).toBe('Call (813) 555-0100')
    expect(fieldValue({ label: 'Notes', name: 'notes', type: 'text', value: 'x'.repeat(200) })).toHaveLength(80)
  })
  it('the page text is squeezed and cut', () => {
    expect(cleanPageText('  New   repair \n\n\n\n Customer \n')).toBe('New repair\n\nCustomer')
    expect(cleanPageText('line\n'.repeat(4000)).endsWith('… (the page goes on)')).toBe(true)
  })
})

const snap: ScreenSnapshot = {
  path: '/repair/new',
  title: 'New repair ticket',
  dialogs: [],
  messages: ['Pick the customer first. The ticket cannot be saved without one.'],
  fields: [
    { label: 'Deposit', kind: 'text', value: 'abc', required: false, disabled: false, invalid: 'Please match the requested format.', visible: true },
    { label: 'Customer', kind: 'text', value: '', required: true, disabled: false, invalid: null, visible: true },
    { label: 'Work needed', kind: 'long text', value: '', required: true, disabled: false, invalid: 'Please fill out this field.', visible: false },
  ],
  buttons: [
    { label: 'Open ticket', disabled: true, submit: true, hint: null },
    { label: 'Save as draft', disabled: true, submit: false, hint: null },
    { label: 'Cancel', disabled: false, submit: false, hint: null },
  ],
  text: 'New repair ticket\nCustomer\nSearch by name or phone',
}

describe('formatScreen', () => {
  const out = formatScreen(snap)
  it('says what the page is and what it shows', () => {
    expect(out).toContain('PAGE: /repair/new ("New repair ticket")')
    expect(out).toContain('- Pick the customer first. The ticket cannot be saved without one.')
  })
  it('marks what stops a save', () => {
    expect(out).toContain('- Customer [text] = (empty) | required')
    expect(out).toContain('- Deposit [text] = "abc" | NOT ACCEPTED by the page: "Please match the requested format."')
    expect(out).toContain('NOT SHOWING on the screen')
    expect(out).toContain('- Open ticket | GREYED OUT (cannot be pressed); saves / sends the form')
    expect(out).toContain('- Cancel\n')
  })
  it('an empty page still reads', () => {
    const empty = formatScreen({ path: '/', title: '', dialogs: [], messages: [], fields: [], buttons: [], text: '' })
    expect(empty).toContain('MESSAGES THE PAGE IS SHOWING: none')
    expect(empty).toContain('FIELDS: none on this page')
  })
  it('never passes the size the server accepts', () => {
    const many = { ...snap, fields: Array.from({ length: 300 }, (_, i) => ({ ...snap.fields[1], label: `Field ${i} ${'x'.repeat(70)}` })), text: 'y'.repeat(9000) }
    const big = formatScreen(many)
    expect(big.length).toBeLessThanOrEqual(SCREEN_MAX)
    expect(big).toContain('more fields not listed')
    expect(cleanScreenText(big)).toBe(big)
  })
})

describe('cleanScreenText', () => {
  it('takes text of a sane size and nothing else', () => {
    expect(cleanScreenText('PAGE: /repair/new')).toBe('PAGE: /repair/new')
    expect(cleanScreenText('')).toBeNull()
    expect(cleanScreenText('x'.repeat(SCREEN_MAX + 1))).toBeNull()
    expect(cleanScreenText({ text: 'x' })).toBeNull()
  })
})
