import { describe, expect, it } from 'vitest'
import { planSplit, type SplitTenderInput } from './split-payment'

const t = (method: SplitTenderInput['method'], amount: number, typeId: string | null = null): SplitTenderInput => ({
  method,
  typeId,
  amount,
  reference: null,
})

describe('planSplit', () => {
  it('cash + rest on the reader', () => {
    const p = planSplit(437.5, [t('cash', 200)])
    expect(p).toMatchObject({ ok: true, paid: 200, remaining: 237.5, change: 0 })
  })

  it('cash handed over beyond what is owed is change, booked only up to the balance', () => {
    const p = planSplit(437.5, [t('transfer', 300, 'zelle'), t('cash', 140)])
    expect(p).toMatchObject({ ok: true, paid: 437.5, remaining: 0, change: 2.5 })
    if (p.ok) expect(p.lines.map((l) => l.applied)).toEqual([300, 137.5])
  })

  it('cash first, then the other tenders: cash still only covers what they leave', () => {
    const p = planSplit(100, [t('cash', 100), t('check', 40)])
    expect(p).toMatchObject({ ok: true, paid: 100, remaining: 0, change: 40 })
    if (p.ok) expect(p.lines.map((l) => [l.method, l.applied])).toEqual([['cash', 60], ['check', 40]])
  })

  it('never more than owed on money that is not cash', () => {
    expect(planSplit(100, [t('card', 60), t('transfer', 50)])).toEqual({ ok: false, error: 'over_due' })
  })

  it('a cash tender that covers nothing is not booked', () => {
    const p = planSplit(50, [t('card', 50), t('cash', 20)])
    expect(p).toMatchObject({ ok: true, paid: 50, remaining: 0, change: 20 })
    if (p.ok) expect(p.lines).toHaveLength(1)
  })

  it('adds up in whole cents', () => {
    const p = planSplit(0.3, [t('cash', 0.1), t('check', 0.2)])
    expect(p).toMatchObject({ ok: true, paid: 0.3, remaining: 0, change: 0 })
  })

  it('refuses zero, negative and fractions of a cent', () => {
    expect(planSplit(10, [t('cash', 0)])).toEqual({ ok: false, error: 'bad_amount' })
    expect(planSplit(10, [t('cash', -5)])).toEqual({ ok: false, error: 'bad_amount' })
    expect(planSplit(10, [t('cash', 1.005)])).toEqual({ ok: false, error: 'bad_amount' })
    expect(planSplit(0, [t('cash', 1)])).toEqual({ ok: false, error: 'nothing' })
  })
})
