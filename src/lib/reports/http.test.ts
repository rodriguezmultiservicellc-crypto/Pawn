import { describe, expect, it } from 'vitest'
import { csvSafeText, rowsToCsv, type CsvColumn } from './http'

describe('csvSafeText', () => {
  it('shows text that would run as a formula as text', () => {
    expect(csvSafeText('=HYPERLINK("http://x","pay here")')).toBe(`'=HYPERLINK("http://x","pay here")`)
    expect(csvSafeText('+cmd|calc')).toBe(`'+cmd|calc`)
    expect(csvSafeText('-2+3')).toBe(`'-2+3`)
    expect(csvSafeText('@SUM(A1:A9)')).toBe(`'@SUM(A1:A9)`)
    expect(csvSafeText('\t=1+1')).toBe(`'\t=1+1`)
    expect(csvSafeText('\r=1+1')).toBe(`'\r=1+1`)
  })
  it('leaves ordinary text and plain numbers alone', () => {
    expect(csvSafeText('Rodriguez, Ana')).toBe('Rodriguez, Ana')
    expect(csvSafeText('14K gold ring - size 7')).toBe('14K gold ring - size 7')
    expect(csvSafeText('-12.50')).toBe('-12.50')
    expect(csvSafeText('-5')).toBe('-5')
    expect(csvSafeText('+18135550100')).toBe('+18135550100')
    expect(csvSafeText('')).toBe('')
  })
})

describe('rowsToCsv', () => {
  type Row = { name: string; note: string | null; amount: number; text: string }
  const COLUMNS: ReadonlyArray<CsvColumn<Row>> = [
    { header: 'Name', value: 'name' },
    { header: 'Note', value: 'note' },
    { header: 'Amount', value: 'amount' },
    { header: 'Text', value: (r) => r.text },
  ]
  it('guards text cells, never numbers', () => {
    const csv = rowsToCsv<Row>(
      [
        { name: '=1+1', note: null, amount: -12.5, text: '-12.50' },
        { name: 'Ana', note: '@home, call first', amount: 3, text: '-refund' },
      ],
      COLUMNS,
    )
    expect(csv).toBe(
      ['Name,Note,Amount,Text', `'=1+1,,-12.5,-12.50`, `Ana,"'@home, call first",3,'-refund`].join('\r\n') + '\r\n',
    )
  })
})
