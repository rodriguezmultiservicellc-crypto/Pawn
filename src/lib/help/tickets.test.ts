import { describe, expect, it } from 'vitest'
import { acceptsReplies, cleanPageUrl, newTicketSchema, ticketRef } from './tickets'

describe('tickets', () => {
  it('keeps only a path on this site', () => {
    const o = 'https://app.soljewelrysuite.com'
    expect(cleanPageUrl('https://app.soljewelrysuite.com/pos/sales/new?x=1', o)).toBe('/pos/sales/new?x=1')
    expect(cleanPageUrl('https://evil.example/pos', o)).toBeNull()
    expect(cleanPageUrl('', o)).toBeNull()
    expect(cleanPageUrl('/repair', o)).toBe('/repair')
  })

  it('checks a new ticket', () => {
    expect(newTicketSchema.safeParse({ category: 'bug', severity: 'normal', subject: ' x ', description: 'y' }).success).toBe(true)
    expect(newTicketSchema.safeParse({ category: 'bug', severity: 'normal', subject: '  ', description: 'y' }).success).toBe(false)
    expect(newTicketSchema.safeParse({ category: 'nope', severity: 'normal', subject: 'x', description: 'y' }).success).toBe(false)
  })

  it('a closed ticket takes no replies', () => {
    expect(acceptsReplies('closed')).toBe(false)
    expect(acceptsReplies('resolved')).toBe(true)
    expect(ticketRef(12)).toBe('#12')
  })
})
