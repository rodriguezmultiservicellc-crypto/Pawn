import { describe, expect, it } from 'vitest'
import { planTenders } from './tenders'

const zelle = '11111111-1111-4111-8111-111111111111'

describe('planTenders', () => {
  it('books applied amounts only; cash over the balance is change', () => {
    const r = planTenders(
      JSON.stringify([
        { method: 'transfer', amount: '300', type_id: zelle, reference: '  ZL  123 ' },
        { method: 'cash', amount: 140 },
      ]),
      437.5,
    )
    expect(r).toEqual({
      ok: true,
      plan: {
        lines: [
          { method: 'transfer', amount: 300, type_id: zelle, reference: 'ZL 123' },
          { method: 'cash', amount: 137.5, type_id: null, reference: null },
        ],
        paid: 437.5,
        remaining: 0,
        change: 2.5,
      },
    })
  })

  it('a card machine tender needs its slip, checked like a single card payment', () => {
    expect(planTenders([{ method: 'card', amount: 50 }], 100)).toEqual({ ok: false, error: 'cardDetailsInvalid' })
    const r = planTenders([{ method: 'card', amount: 50, last4: '4242', brand: 'visa', auth_code: 'ab12' }], 100)
    expect(r.ok && r.plan.lines[0]).toEqual({
      method: 'card', amount: 50, type_id: null, reference: null, last4: '4242', brand: 'visa', auth_code: 'AB12',
    })
    expect(r.ok && r.plan.remaining).toBe(50)
  })

  it('refuses junk, store credit, too many lines and paying non-cash over the balance', () => {
    expect(planTenders('not json', 10)).toEqual({ ok: false, error: 'tendersInvalid' })
    expect(planTenders([{ method: 'store_credit', amount: 5 }], 10)).toEqual({ ok: false, error: 'tendersInvalid' })
    expect(planTenders(Array.from({ length: 9 }, () => ({ method: 'cash', amount: 1 })), 100)).toEqual({ ok: false, error: 'tendersInvalid' })
    expect(planTenders([{ method: 'check', amount: 11 }], 10)).toEqual({ ok: false, error: 'tendersOverDue' })
    expect(planTenders([{ method: 'cash', amount: 5, type_id: 'nope' }], 10)).toEqual({ ok: false, error: 'tendersInvalid' })
  })
})

describe('planTenders without card slips (repair pickup)', () => {
  it('books a card with no slip', () => {
    const r = planTenders([{ method: 'card', amount: 40 }, { method: 'cash', amount: 20 }], 60, { cardSlip: false })
    expect(r.ok && r.plan.lines).toEqual([
      { method: 'card', amount: 40, type_id: null, reference: null },
      { method: 'cash', amount: 20, type_id: null, reference: null },
    ])
  })
})
