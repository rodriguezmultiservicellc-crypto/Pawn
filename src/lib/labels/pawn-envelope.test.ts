import { describe, expect, it } from 'vitest'
import { parseScan, pawnTicketCode } from './scan'
import { buildPawnEnvelopeTag } from './tag-content'
import { BUILTIN_TEMPLATES, FIELDS_BY_KIND, pickTemplate } from './templates'

const source = {
  ticket_number: 'PT-015670',
  due_date: '2026-12-30',
  customer_name: 'Gleybis Borrero',
  customer_phone: '(813) 555-0155',
  items: [
    { description: 'Chain 18k fancy link', metal_type: 'gold', karat: '18', weight_grams: 16.4 },
    { description: 'Ring with stone', metal_type: 'white_gold', karat: 14, weight_grams: '3.20' },
  ],
}

describe('pawn ticket envelope label', () => {
  it('the built-in is a 3×5 label, the default for its kind', () => {
    const t = pickTemplate([], 'pawn')
    expect(t).toMatchObject({ name: 'Pawn envelope label', kind: 'pawn', width_in: 3, height_in: 5, layout: 'single' })
    expect(BUILTIN_TEMPLATES.filter((b) => b.kind === 'pawn')).toHaveLength(1)
    expect(FIELDS_BY_KIND.pawn).toContain('customer')
  })

  it('prints the customer big, phone, due date, every item, shop — never the amount', () => {
    const tag = buildPawnEnvelopeTag({
      item: source,
      fields: { ...pickTemplate([], 'pawn').fields, metal: true, weight: true },
      shopName: "Eddy's Jewelers",
    })
    expect(tag).toMatchObject({ kind: 'pawn', barcode: 'PT-015670', code: 'PT-015670', headline: 'Gleybis Borrero', wrap: true })
    expect(tag.lines).toEqual([
      '(813) 555-0155',
      'Due/Vence 12/30/26',
      '1. Chain 18k fancy link · 18K YG · 16.4g',
      '2. Ring with stone · 14K WG · 3.2g',
      "Eddy's Jewelers",
    ])
    expect(tag.lines.join(' ')).not.toMatch(/\$/)
  })

  it('the built-in prints the description alone (it already has karat + weight)', () => {
    const tag = buildPawnEnvelopeTag({ item: source, fields: pickTemplate([], 'pawn').fields })
    expect(tag.lines).toContain('1. Chain 18k fancy link')
  })

  it('fields turned off stay off', () => {
    const tag = buildPawnEnvelopeTag({ item: { ...source, items: [source.items[0]] }, fields: { description: true } })
    expect(tag.headline).toBeNull()
    expect(tag.lines).toEqual(['Chain 18k fancy link'])
  })

  it('the barcode scans as the pawn ticket, imported numbers included', () => {
    expect(pawnTicketCode('PT-015670')).toBe('PT-015670')
    expect(pawnTicketCode('15664')).toBe('PT-15664')
    expect(parseScan('pt-015670')).toEqual({ kind: 'pawn', ticketNumber: 'PT-015670' })
    expect(parseScan('PT-15664')).toEqual({ kind: 'pawn', ticketNumber: 'PT-15664' })
    // A collateral tag is still a collateral tag.
    expect(parseScan('PT-015670-2')).toEqual({ kind: 'collateral', ticketNumber: 'PT-015670', position: 2 })
  })
})
