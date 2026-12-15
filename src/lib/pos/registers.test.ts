import { describe, expect, it } from 'vitest'
import { en } from '@/lib/i18n/en'
import { es } from '@/lib/i18n/es'
import { emptyDrawerCash, summarizeDrawerTenders, type DrawerRawRows } from './drawer-cash'
import {
  cashToBank,
  checkRegisterSetup,
  denominationTotal,
  expectedByTender,
  maskTenders,
  varianceKind,
} from './registers'
import { registerCloseLines, type RegisterCloseDoc } from './register-close-receipt'
import { BIG_LINE } from './receipt-thermal'

const raw = (over: Partial<DrawerRawRows> = {}): DrawerRawRows => ({
  salePayments: [],
  returns: [],
  returnRepaid: [],
  layawayRefunds: [],
  voidedSales: [],
  loanPayments: [],
  loansWritten: [],
  loansVoided: [],
  repairPayments: [],
  buyPayouts: [],
  consignmentPayouts: [],
  vendorPaymentsPaid: [],
  vendorPaymentsVoided: [],
  ...over,
})

describe('summarizeDrawerTenders', () => {
  it('a return refunded two ways counts each way on its own payment type (patches/0211)', () => {
    const t = summarizeDrawerTenders(
      raw({ returns: [{ refunds: [{ method: 'card', amount: 143.5 }, { method: 'other', amount: 50 }] }] }),
    )
    expect(t.card.posRefunds).toBe(143.5)
    expect(t.other.posRefunds).toBe(50)
    expect(t.cash.posRefunds).toBe(0)
  })

  it('splits by payment type; card only what the counter took', () => {
    const t = summarizeDrawerTenders(
      raw({
        salePayments: [
          { amount: 100, payment_method: 'cash', card_present_status: 'not_used', card_entry: null },
          { amount: 50, payment_method: 'card', card_present_status: 'succeeded', card_entry: 'reader' },
          { amount: 50, payment_method: 'card', card_present_status: 'failed', card_entry: 'reader' },
          { amount: 20, payment_method: 'card', card_present_status: 'not_used', card_entry: 'external' },
          // Online Checkout: no card_entry.
          { amount: 70, payment_method: 'card', card_present_status: 'not_used', card_entry: null },
          { amount: 30, payment_method: 'store_credit', card_present_status: 'not_used', card_entry: null },
          { amount: 15, payment_method: 'check', card_present_status: 'not_used', card_entry: null },
        ],
        loanPayments: [
          { amount: 40, payment_method: 'cash', stripe_session_id: null },
          { amount: 25, payment_method: 'card', stripe_session_id: null },
          { amount: 99, payment_method: 'card', stripe_session_id: 'cs_online' },
        ],
        loansWritten: [{ principal: 300 }],
        buyPayouts: [{ amount: 80, payout_method: 'check' }],
      }),
    )
    expect(t.cash.posSales).toBe(100)
    expect(t.cash.pawnPayments).toBe(40)
    expect(t.cash.pawnLoans).toBe(300)
    expect(t.card.posSales).toBe(70)
    expect(t.card.pawnPayments).toBe(25)
    expect(t.card.pawnLoans).toBe(0)
    expect(t.check.posSales).toBe(15)
    expect(t.check.buys).toBe(80)
  })

  it('a voided card sale comes off card, not cash', () => {
    const t = summarizeDrawerTenders(
      raw({
        voidedSales: [
          {
            sale_payments: [{ amount: 60, payment_method: 'card', deleted_at: null, card_present_status: 'succeeded', card_entry: 'reader' }],
            returns: [],
          },
        ],
      }),
    )
    expect(t.cash.posRefunds).toBe(0)
    expect(t.card.posRefunds).toBe(60)
  })

  it('a voided sale whose card was DECLINED gives nothing back (S-000129, 2026-12-15)', () => {
    // The declined $215 try never came in (CARD_TOOK_MONEY), so voiding the
    // sale must not take it out: the card line was $215 short of Stripe.
    const t = summarizeDrawerTenders(
      raw({
        salePayments: [{ amount: 215, payment_method: 'card', card_present_status: 'failed', card_entry: 'reader' }],
        voidedSales: [
          {
            sale_payments: [{ amount: 215, payment_method: 'card', deleted_at: null, card_present_status: 'failed', card_entry: 'reader' }],
            returns: [],
          },
        ],
      }),
    )
    expect(t.card.posSales).toBe(0)
    expect(t.card.posRefunds).toBe(0)
  })
})

describe('registers', () => {
  it('a register keeps only its sources: POS and Pawn never count the same money', () => {
    const t = summarizeDrawerTenders(
      raw({
        salePayments: [{ amount: 100, payment_method: 'cash', card_present_status: 'not_used', card_entry: null }],
        loanPayments: [{ amount: 40, payment_method: 'cash', stripe_session_id: null }],
        loansWritten: [{ principal: 300 }],
        repairPayments: [{ amount: 25, payment_method: 'cash' }],
        buyPayouts: [{ amount: 80, payout_method: 'cash' }],
      }),
    )
    const pos = maskTenders(t, ['pos', 'repair', 'consignment'])
    const pawn = maskTenders(t, ['pawn', 'buys', 'vendor'])
    expect(expectedByTender(200, pos).cash).toBe(325)
    expect(expectedByTender(500, pawn).cash).toBe(160)
    // Together they are the whole shop.
    expect(expectedByTender(0, pos).cash + expectedByTender(0, pawn).cash).toBe(expectedByTender(0, t).cash)
  })

  it('every source on exactly one active register', () => {
    const ok = [
      { id: null, name: 'POS', cash_sources: ['pos', 'repair', 'consignment'] as const, is_active: true },
      { id: null, name: 'Pawn', cash_sources: ['pawn', 'buys', 'vendor'] as const, is_active: true },
    ].map((r) => ({ ...r, cash_sources: [...r.cash_sources] }))
    expect(checkRegisterSetup(ok)).toBeNull()
    expect(checkRegisterSetup([{ ...ok[0] }, { ...ok[1], cash_sources: ['pawn', 'buys'] }])).toEqual({
      kind: 'source_missing',
      source: 'vendor',
    })
    expect(checkRegisterSetup([ok[0], { ...ok[1], cash_sources: [...ok[1].cash_sources, 'pos'] }])).toEqual({
      kind: 'source_twice',
      source: 'pos',
    })
    expect(checkRegisterSetup([ok[0], { ...ok[1], name: 'pos' }])).toEqual({ kind: 'duplicate_name', index: 1 })
    // An unused register's sources do not count.
    expect(checkRegisterSetup([ok[0], { ...ok[1], is_active: false }])).toEqual({ kind: 'source_missing', source: 'pawn' })
  })

  it('counts denominations in whole cents', () => {
    expect(denominationTotal({ '0.01': 3, '0.10': 7, '0.25': 4, '20': 5, '100': 2 })).toBe(301.73)
    expect(denominationTotal({ '0.05': 2.9 as number })).toBe(0.1)
  })

  it('balanced, over, short — and the bank gets the rest', () => {
    expect(varianceKind(0)).toBe('balanced')
    expect(varianceKind(0.001)).toBe('balanced')
    expect(varianceKind(1)).toBe('over')
    expect(varianceKind(-0.5)).toBe('short')
    expect(cashToBank(3385.16, 200)).toBe(3185.16)
    expect(cashToBank(100, 300)).toBe(0)
  })
})

describe('registerCloseLines', () => {
  const doc: RegisterCloseDoc = {
    tenant: { name: "Eddy's Jewelers Corp.", dba: "EDDY'S JEWELERS", address: '3306 W Columbus Dr.', city: 'Tampa', state: 'FL', zip: '33607', phone: '813-876-3119' },
    logo: null,
    timezone: 'America/New_York',
    register_name: 'Pawn',
    closure_number: 12,
    opened_at: '2026-12-02T14:08:00Z',
    closed_at: '2026-12-02T23:10:00Z',
    opened_by: 'Blanca',
    closed_by: 'Eddy',
    opening_cash: 500,
    cash: { ...emptyDrawerCash(), pawnPayments: 1234.56, pawnLoans: 800, buys: 75 },
    tenders: {
      cash: { expected: 859.56, counted: 860 },
      card: { expected: 120, counted: 120 },
      check: { expected: 0, counted: 0 },
      transfer: { expected: 0, counted: 0 },
      other: { expected: 0, counted: 0 },
    },
    denominations: { '20': 40, '100': 0.5 as number },
    closing_float: 500,
    cash_to_bank: 360,
    notes: 'All good',
    i18n: { en, es },
  }

  it('fits 40 columns and prints both languages, the closure number and the variance', () => {
    const lines = registerCloseLines(doc)
    expect(lines.every((l) => l.replace(BIG_LINE, '').length <= 40)).toBe(true)
    const text = lines.join('\n')
    expect(text).toContain('REGISTER CLOSE / CIERRE DE CAJA')
    expect(text).toContain('12')
    expect(text).toContain('$859.56')
    expect(text).toContain(`${en.registers.over.toUpperCase()} / ${es.registers.over.toUpperCase()}`)
    expect(text).toContain('40 x $20')
    // Unused payment types are left out.
    expect(text).not.toContain(en.registers.tenders.check)
  })
})
