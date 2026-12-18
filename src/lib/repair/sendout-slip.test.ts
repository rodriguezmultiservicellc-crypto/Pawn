import { describe, expect, it } from 'vitest'
import { en } from '@/lib/i18n/en'
import { es } from '@/lib/i18n/es'
import { sendoutSlipHtml } from './sendout-slip'

const base = {
  shop: { name: 'Eddy’s Jewelers', address: '1 Main St', phone: '813-555-0100' },
  logo: null,
  workshop: { name: 'Ace <Repair>', phone: null, contact: null },
  number: 'SO-000001',
  ticketNumber: 'RT-000010',
  envelope: '41133',
  sentOn: '2026-12-19',
  expectedBack: '2026-12-26',
  items: [{ index: 1, title: 'Ring · 14k', weightOut: 3.25 }],
  work: 'Size down 1',
  declaredValue: 1200,
  quote: 40,
  i18n: { en: en.sendout.slip, es: es.sendout.slip },
}

describe('sendoutSlipHtml', () => {
  const html = sendoutSlipHtml(base)
  it('prints both languages, the numbers and the weight', () => {
    expect(html).toContain(en.sendout.slip.title)
    expect(html).toContain(es.sendout.slip.title)
    expect(html).toContain('SO-000001')
    expect(html).toContain('RT-000010')
    expect(html).toContain('3.25 g')
    expect(html).toContain('$1,200.00')
  })
  it('escapes what was typed', () => {
    expect(html).toContain('Ace &lt;Repair&gt;')
    expect(html).not.toContain('<Repair>')
  })
})
