import { describe, expect, it } from 'vitest'
import { en } from '@/lib/i18n/en'
import { es } from '@/lib/i18n/es'
import {
  layawayGroupReceiptHtml,
  layawayGroupReceiptLines,
  layawayGroupTotal,
  layawayLineBalance,
  type LayawayGroupReceiptDoc,
} from './layaway-group-receipt'

const doc: LayawayGroupReceiptDoc = {
  tenant: { name: "Eddy's Jewelers Corp.", dba: null, address: '123 Main St', city: 'Tampa', state: 'FL', zip: '33602', phone: '(813) 555-0100' },
  timezone: 'America/New_York',
  i18n: { en, es },
  customer_name: 'Teresa Gafas',
  paid_at: '2026-12-01T21:15:00Z',
  payment_method: 'cash',
  layaways: [
    { layaway_number: 'L-000020', items: ['14K yellow gold rope chain 22 in, 18.4 g'], amount: 1371, total_due: 1671, paid_to_date: 1671 },
    { layaway_number: 'L-000035', items: ['2 × Sterling silver hoop earrings'], amount: 5, total_due: 2500, paid_to_date: 392.5 },
  ],
}

describe('layaway group receipt', () => {
  it('adds the visit and figures each balance from what was recorded', () => {
    expect(layawayGroupTotal(doc)).toBe(1376)
    expect(layawayLineBalance(doc.layaways[0])).toBe(0)
    expect(layawayLineBalance(doc.layaways[1])).toBe(2107.5)
  })

  it('prints a 40-column thermal receipt in both languages', () => {
    const lines = layawayGroupReceiptLines(doc)
    expect(lines.every((l) => l.length <= 40)).toBe(true)
    const text = lines.join('\n')
    expect(text).toContain('L-000020, L-000035')
    expect(text).toContain('Paid now / Pagado ahora')
    expect(text).toContain('PAID IN FULL — READY FOR PICKUP')
    expect(text).toMatch(/TOTAL PAID \/ TOTAL PAGADO\s+\$1,376\.00/)
    // Only the paid-off layaway says so.
    expect(text.match(/READY FOR PICKUP/g)).toHaveLength(1)
  })

  it('escapes the letter page', () => {
    const html = layawayGroupReceiptHtml({ ...doc, customer_name: '<b>x</b>' }, 'letter')
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;')
    expect(html).toContain('$2,107.50')
  })
})
