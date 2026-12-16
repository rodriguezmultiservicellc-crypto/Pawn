import { describe, expect, it } from 'vitest'
import { parseCsv } from './csv'
import {
  checkLightspeedSalesHeaders,
  mapLightspeedSales,
  mapLines,
  lightspeedReceiptOf,
  nameKey,
  paymentMethodOf,
  planLayawaySync,
  splitName,
  registerSlug,
} from './lightspeed-sales'
import { wallClockToUtc } from '@/lib/jurisdictions/rules'

const HEAD = 'Date,Receipt Number,Line Type,Customer Code,Customer Name,Note,Quantity,Subtotal,Sales Tax,Discount,Loyalty,Total,Paid,Details,Register,User,Status,Sku,AccountCodeSale,AccountCodePurchase,State,Attributes'

// Real shapes from Eddy's Jewelers' export (customer names changed).
const CSV = [
  HEAD,
  // Cash with change: 20 handed over, 3.87 back.
  '2026-11-30 10:39:02,9963,Sale,WALKIN,,,1,15.00,1.12,0.00000,0.00000,16.12,,1 X The Basics,Main Register,Eduardo,CLOSED,,,,closed,',
  '2026-11-30 10:39:02,9963,Sale Line,,,,1.00000,15.00000,1.12500,0.00000,0.00000,16.12500,,The Basics / repair,,,,1,,,,',
  '2026-11-30 10:39:02,9963,Payment,,,,,,,,,,20.00000,Cash,,,,,,,,',
  '2026-11-30 10:39:02,9963,Payment,,,,,,,,,,-3.87000,Cash,,,,,,,,',
  // Marked down: list 250, sold 139.53.
  '2026-11-28 14:28:13,9960,Sale,WALKIN,,,1,139.53,10.46,110.46900,0.00000,149.99,,1 X 14k Box Link Chain,Main Register,Blanca,CLOSED,,,,closed,',
  '2026-11-28 14:28:13,9960,Sale Line,,,,1.00000,139.53100,10.46483,110.46900,0.00000,149.99583,,14k Box Link Chain / 1.0g,,,,17385,,,,',
  '2026-11-28 14:28:13,9960,Payment,,,,,,,,,,150.00000,Cash,,,,,,,,',
  // Finished layaway: paid on two days.
  '2026-11-09 14:58:00,9831,Sale,ana-CN67,Ana Prueba,,1,279.07,20.93,20.93000,0.00000,300,,1 X The Basics,Main Register,Blanca,LAYBY_CLOSED,,,,closed,layby',
  '2026-11-09 14:58:00,9831,Sale Line,,,,1.00000,279.07000,20.93025,20.93000,0.00000,300.00025,,The Basics / nameplate,,,,2,,,,',
  '2026-11-16 11:55:03,9831,Payment,,,,,,,,,,150.00000,Lightspeed Payments,,,,,,,,',
  '2026-11-09 14:57:50,9831,Payment,,,,,,,,,,150.00000,Lightspeed Payments,,,,,,,,',
  // Open layaway: waits.
  '2026-11-28 13:40:08,9958,Sale,carl-74J2,Carl Prueba,,1,160.00,12.00,-160.00000,0.00000,172,,1 X The Basics,Main Register,Blanca,LAYBY,,,,pending,layby',
  '2026-11-28 13:40:08,9958,Sale Line,,,,1.00000,160.00000,12.00000,-160.00000,0.00000,172.00000,,The Basics / watch,,,,8,,,,',
  '2026-11-28 13:39:44,9958,Payment,,,,,,,,,,72.00000,Lightspeed Payments,,,,,,,,',
  // Refund.
  '2026-11-20 10:00:00,9753,Sale,WALKIN,,,-1,-138.56,-10.39,138.56000,0.00000,-148.95,,-1 X The Basics,Main Register,Blanca,CLOSED,,,,closed,',
  '2026-11-20 10:00:00,9753,Sale Line,,,,-1.00000,-138.56000,-10.39200,138.56000,0.00000,-148.95200,,The Basics,,,,1,,,,',
  '2026-11-20 10:00:00,9753,Payment,,,,,,,,,,-148.95000,Cash,,,,,,,,',
  // Voided.
  '2026-11-18 10:57:26,9894,Sale,WALKIN,,,1,250.00,18.75,100.00000,0.00000,268.75,,1 X women ring 10k,Main Register,Blanca,VOIDED,,,,voided,',
  '2026-11-18 10:57:26,9894,Sale Line,,,,1.00000,250.00000,18.75000,100.00000,0.00000,268.75000,,women ring 10k / 2.4g/7,,,,17786,,,,',
  // Online order 6 (its own numbering) — note with a line break.
  '2026-04-21 21:53:32,6,Sale,WALKIN,,"Order ID:6\n\nTotal Discount Amount: 0",1,54.00,0.00,0.00000,0.00000,54,,1 X Gold Filled Bead Bracelet,Online Register,eddysjewelers@example.com,CLOSED,,,,closed,',
  '2026-04-21 21:53:32,6,Sale Line,,,,1.00000,54.00000,0.00000,0.00000,0.00000,54.00000,,Gold Filled Bead Bracelet,,,,40,,,,',
  '2026-04-21 21:53:32,6,Payment,,,,,,,,,,54.00000,Lightspeed Payments,,,,,,,,',
  // Parked.
  '2026-11-11 15:22:33,9846,Sale,WALKIN,,,1,0.00,0.00,0.00000,0.00000,0,,1 X CREDIT,Main Register,Blanca,SAVED,,,,parked,',
].join('\n')

const TZ = 'America/New_York'

function run(over: Partial<Parameters<typeof mapLightspeedSales>[0]> = {}) {
  const { headers, rows } = parseCsv(CSV)
  expect(checkLightspeedSalesHeaders(headers)).toEqual({ ok: true })
  return mapLightspeedSales({ rows, timezone: TZ, existing: new Map(), native: [], skipDoubleRung: true, ...over })
}

describe('Lightspeed sales import', () => {
  it('refuses a file that is not the sales export', () => {
    expect(checkLightspeedSalesHeaders(['id', 'sku', 'name'])).toMatchObject({ ok: false })
  })

  it('imports closed / finished / voided receipts and leaves open ones waiting', () => {
    const { sales, report } = run()
    expect(sales.map((s) => s.sale_number)).toEqual(['9963', '9960', '9831', '9753', '9894', 'W-6'])
    expect(report).toMatchObject({
      totalReceipts: 8, toImport: 6, completed: 5, layaways: 1, refunds: 1, voided: 1,
      layawaysToMove: 1, parked: 1, alreadyImported: 0, invalidRows: 0,
    })
    expect(report.firstDate).toBe('2026-04-21')
    expect(report.lastDate).toBe('2026-11-30')
  })

  it('keys each receipt by register: the online register numbers on its own', () => {
    const { sales } = run()
    expect(sales.find((s) => s.sale_number === 'W-6')).toMatchObject({
      legacy_ref: 'lightspeed:online-register:6:2026-04-21 21:53:32', channel: 'online',
    })
    expect(sales[0]!.legacy_ref).toBe('lightspeed:main-register:9963:2026-11-30 10:39:02')
    expect(registerSlug('Main Register')).toBe('main-register')
  })

  it('nets cash change into one payment, at the shop time turned to UTC', () => {
    const s = run().sales[0]!
    expect(s.payments).toEqual([{
      legacy_ref: 'lightspeed:main-register:9963:2026-11-30 10:39:02:pay:1', amount: 16.13, payment_method: 'cash',
      notes: 'Lightspeed: Cash', occurred_at: '2026-11-30T15:39:02.000Z',
    }])
    expect(s.paid_total).toBe(16.13)
    expect(s).toMatchObject({ subtotal: 15, tax_amount: 1.12, total: 16.12, tax_rate: 0.075, status: 'completed' })
    expect(s.created_at).toBe(wallClockToUtc('2026-11-30', '10:39:02', TZ))
  })

  it('a markdown is a line discount; a price above a $0 list is not', () => {
    expect(mapLines([{ quantity: 1, subtotal: 139.531, tax: 10.46483, discount: 110.469, details: '14k Box Link Chain / 1.0g' }])[0])
      .toEqual({ position: 0, description: '14k Box Link Chain / 1.0g', quantity: 1, unit_price: 250, line_discount: 110.469, line_total: 139.531, tax_amount: 10.4648 })
    expect(mapLines([{ quantity: 1, subtotal: 160, tax: 12, discount: -160, details: 'The Basics / watch' }])[0])
      .toMatchObject({ unit_price: 160, line_discount: 0, line_total: 160 })
  })

  it('a finished layaway completes on its last payment, payments in order', () => {
    const s = run().sales.find((x) => x.sale_number === '9831')!
    expect(s.sale_kind).toBe('layaway')
    expect(s.payments.map((p) => [p.amount, p.payment_method])).toEqual([[150, 'card'], [150, 'card']])
    expect(s.completed_at).toBe(wallClockToUtc('2026-11-16', '11:55:03', TZ))
    expect(s.counterparty_name).toBe('Ana Prueba')
  })

  it('a refund keeps its negative line and negative payment', () => {
    const s = run().sales.find((x) => x.sale_number === '9753')!
    expect(s.total).toBe(-148.95)
    expect(s.items[0]).toMatchObject({ quantity: -1, unit_price: 138.56, line_discount: 0, line_total: -138.56 })
    expect(s.payments[0]!.amount).toBe(-148.95)
  })

  it('a voided receipt is never completed', () => {
    const s = run().sales.find((x) => x.sale_number === '9894')!
    expect(s).toMatchObject({ status: 'voided', completed_at: null, void_reason: 'Voided in Lightspeed.' })
    expect(s.voided_at).toBe(s.created_at)
  })

  it('notes say where it came from, then the Lightspeed note', () => {
    const s = run({ fileName: 'sales.csv' }).sales.find((x) => x.sale_number === 'W-6')!
    expect(s.notes).toBe('Imported from Lightspeed (Online Register, receipt 6, rung by eddysjewelers@example.com, file sales.csv).\nOrder ID:6\n\nTotal Discount Amount: 0')
  })

  it('a re-run skips what is there and voids what Lightspeed voided since', () => {
    const existing = new Map([
      ['lightspeed:main-register:9963:2026-11-30 10:39:02', 'completed'],
      ['lightspeed:main-register:9894:2026-11-18 10:57:26', 'completed'],
    ])
    const { sales, toVoid, report } = run({ existing })
    expect(sales).toHaveLength(4)
    expect(report.alreadyImported).toBe(2)
    expect(toVoid).toEqual(['lightspeed:main-register:9894:2026-11-18 10:57:26'])
  })

  it('spots a sale also rung in Sol Jewelry Suite (same total within 15 minutes)', () => {
    const native = [{ id: 'n1', sale_number: 'S-000018', total: 149.99, created_at: wallClockToUtc('2026-11-28', '14:30:00', TZ) }]
    const left = run({ native })
    expect(left.report.doubleRung).toBe(1)
    expect(left.doubleRings[0]).toMatchObject({ sale_number: '9960', match_sale_number: 'S-000018' })
    expect(left.sales.some((s) => s.sale_number === '9960')).toBe(false)
    const kept = run({ native, skipDoubleRung: false })
    expect(kept.sales.some((s) => s.sale_number === '9960')).toBe(true)
  })

  it('a receipt number Lightspeed used again (another day, or the same day) is its own sale, numbered -2', () => {
    const csv = [
      HEAD,
      '2024-03-29 15:52:11,1644,Sale,WALKIN,,,1,12.90,0.00,0.00000,0.00000,12.9,,1 X The Basics,Main Register,Blanca,CLOSED,,,,closed,',
      '2024-03-29 15:52:11,1644,Payment,,,,,,,,,,12.90000,Lightspeed Payments,,,,,,,,',
      '2024-03-23 16:57:32,1644,Sale,WALKIN,,,4,21.50,0.00,0.00000,0.00000,21.5,,4 X battery,Main Register,Blanca,CLOSED,,,,closed,',
      '2024-03-23 16:57:32,1644,Payment,,,,,,,,,,21.50000,Lightspeed Payments,,,,,,,,',
      '2024-03-23 11:09:42,1644,Sale,WALKIN,,,1,10.75,0.00,0.00000,0.00000,10.75,,1 X The Basics,Main Register,Blanca,CLOSED,,,,closed,',
      // A parked snapshot of a receipt does not count as a use of its number.
      '2024-06-04 10:13:15,2358,Sale,WALKIN,,,1,5.00,0.00,0.00000,0.00000,5,,1 X x,Main Register,Blanca,SAVED,,,,parked,',
      '2024-06-04 10:13:39,2358,Sale,WALKIN,,,1,5.00,0.00,0.00000,0.00000,5,,1 X x,Main Register,Blanca,CLOSED,,,,closed,',
    ].join('\n')
    const { rows } = parseCsv(csv)
    const { sales } = mapLightspeedSales({ rows, timezone: TZ, existing: new Map(), native: [], skipDoubleRung: true })
    expect(sales.map((x) => [x.sale_number, x.legacy_ref, x.total])).toEqual([
      ['1644-3', 'lightspeed:main-register:1644:2024-03-29 15:52:11', 12.9],
      ['1644-2', 'lightspeed:main-register:1644:2024-03-23 16:57:32', 21.5],
      ['1644', 'lightspeed:main-register:1644:2024-03-23 11:09:42', 10.75],
      ['2358', 'lightspeed:main-register:2358:2024-06-04 10:13:39', 5],
    ])
  })

  it('an open layaway moves as a live layaway: customer found, terms from the day it opened', () => {
    const customers = [
      { id: 'c1', first_name: 'Carl', last_name: 'Prueba', legacy_ref: null },
      { id: 'c2', first_name: 'Ana', last_name: 'Otra', legacy_ref: null },
    ]
    const terms = { schedule_kind: 'monthly', first_payment_days: 30, term_days: 90, cancellation_fee_pct: 0.1 }
    const { layaways, layawayPreview, report, sales } = run({ customers, terms })
    expect(sales.some((s) => s.sale_number === '9958')).toBe(false)
    expect(layaways).toHaveLength(1)
    const l = layaways[0]!
    expect(l).toMatchObject({
      legacy_ref: 'lightspeed:main-register:9958:2026-11-28 13:40:08',
      sale_number: '9958', total: 172, tax_amount: 12, tax_rate: 0.075,
      customer: { id: 'c1' },
      terms: { schedule_kind: 'monthly', first_payment_due: '2026-12-28', final_due_date: '2027-02-26', cancellation_fee_pct: 0.1 },
    })
    expect(l.payments).toEqual([{
      legacy_ref: 'lightspeed:main-register:9958:2026-11-28 13:40:08:pay:1', amount: 72, payment_method: 'card',
      notes: 'Lightspeed: Lightspeed Payments', occurred_at: wallClockToUtc('2026-11-28', '13:39:44', TZ),
    }])
    expect(layawayPreview[0]).toMatchObject({ customer: 'Carl Prueba', match: 'matched', paid: 72, balance: 100 })
    expect(report).toMatchObject({ layawaysToMove: 1, layawayBalance: 100, customersMatched: 1, customersNew: 0, layawaysPaidUp: 0 })
  })

  it('no customer with that name: one is made from the Lightspeed name, found again next time', () => {
    const fresh = run({ customers: [] })
    expect(fresh.layaways[0]!.customer).toMatchObject({ legacy_ref: 'lightspeed:customer:carl-74J2', first_name: 'Carl', last_name: 'Prueba' })
    expect(fresh.layawayPreview[0]!.match).toBe('new')
    expect(fresh.layaways[0]!.terms).toEqual({ schedule_kind: 'custom', first_payment_due: null, final_due_date: null, cancellation_fee_pct: 0 })
    const again = run({ customers: [{ id: 'made', first_name: 'Carl', last_name: 'Prueba', legacy_ref: 'lightspeed:customer:carl-74J2' }] })
    expect(again.layaways[0]!.customer).toEqual({ id: 'made' })
    expect(again.layawayPreview[0]!.match).toBe('linked')
    const twins = run({ customers: [
      { id: 'a', first_name: 'Carl', last_name: 'Prueba', legacy_ref: null },
      { id: 'b', first_name: 'carl', last_name: 'PRUEBA', legacy_ref: null },
    ] })
    expect(twins.layawayPreview[0]!.match).toBe('ambiguous')
    expect(twins.report.customersAmbiguous).toBe(1)
  })

  it('a layaway that moved is never voided by a re-run, even if Lightspeed voids it', () => {
    const csv = [
      HEAD,
      '2026-11-28 13:40:08,9958,Sale,carl-74J2,Carl Prueba,,1,160.00,12.00,-160.00000,0.00000,172,,1 X The Basics,Main Register,Blanca,VOIDED,,,,voided,layby',
    ].join('\n')
    const { rows } = parseCsv(csv)
    const ref = 'lightspeed:main-register:9958:2026-11-28 13:40:08'
    const base = { rows, timezone: TZ, native: [], skipDoubleRung: true }
    expect(mapLightspeedSales({ ...base, existing: new Map([[ref, 'completed']]), moved: new Set([ref]) }).toVoid).toEqual([])
    expect(mapLightspeedSales({ ...base, existing: new Map([[ref, 'open']]) }).toVoid).toEqual([])
    expect(mapLightspeedSales({ ...base, existing: new Map([[ref, 'completed']]) }).toVoid).toEqual([ref])
  })

  it('names: compared without accents or case, split into first and last', () => {
    expect(nameKey('  Carlos   VELÁZCO ')).toBe('carlos velazco')
    expect(splitName('carlos de la Cruz')).toEqual({ first: 'Carlos', last: 'De La Cruz' })
    expect(splitName('Cher')).toEqual({ first: 'Cher', last: '-' })
  })

  describe('a moved layaway is kept in step with Lightspeed (patches/0149)', () => {
    const ref = 'lightspeed:main-register:9958:2026-11-28 13:40:08'
    const first = { legacy_ref: `${ref}:pay:1`, amount: 72, payment_method: 'card' as const, notes: 'Lightspeed: Lightspeed Payments', occurred_at: '2026-11-28T18:39:44.000Z' }
    const second = { legacy_ref: `${ref}:pay:2`, amount: 50, payment_method: 'cash' as const, notes: 'Lightspeed: Cash', occurred_at: '2026-12-05T15:00:00.000Z' }
    const state = {
      sale_number: '9958', customer: 'Carl Prueba', status: 'active', total: 172, balance: 100,
      // As the database returns it.
      lightspeedPayments: [{ occurred_at: '2026-11-28T18:39:44+00:00', amount: 72, payment_method: 'card' }],
      solPawnPayments: 0,
    }

    it('adds only the payments it does not have, keyed by what they are', () => {
      const { sync, preview } = planLayawaySync(ref, 'LAYBY', 172, [first, second], state)
      expect(sync).toEqual({ legacy_ref: ref, cancel: false, payments: [{ ...second, legacy_ref: `${ref}:pay:${Date.parse(second.occurred_at)}:cash:50.00` }] })
      expect(preview).toMatchObject({ new_payments: 1, amount: 50, outcome: 'updated', flags: [] })
    })

    it('nothing new: nothing to do', () => {
      expect(planLayawaySync(ref, 'LAYBY', 172, [first], state)).toEqual({ sync: null, preview: null })
    })

    it('paid off in Lightspeed: completes', () => {
      const last = { ...second, amount: 100 }
      expect(planLayawaySync(ref, 'LAYBY_CLOSED', 172, [first, last], state).preview).toMatchObject({ outcome: 'completed', flags: [] })
    })

    it('voided in Lightspeed: cancelled here', () => {
      expect(planLayawaySync(ref, 'VOIDED', 172, [first], state)).toMatchObject({ sync: { cancel: true, payments: [] }, preview: { outcome: 'cancelled' } })
    })

    it('what an import must not fix is only flagged', () => {
      const r = planLayawaySync(ref, 'LAYBY_CLOSED', 180, [], { ...state, solPawnPayments: 1 })
      expect(r.sync).toBeNull()
      expect(r.preview!.flags).toEqual(['total_differs', 'payment_gone', 'paid_in_sol_pawn', 'closed_with_balance'])
      expect(r.preview!.outcome).toBe('flag_only')
    })

    it('a layaway no longer active here is left alone', () => {
      expect(planLayawaySync(ref, 'LAYBY', 172, [first, second], { ...state, status: 'completed' })).toEqual({ sync: null, preview: null })
    })

    it('the import picks it up from the file for a moved layaway', () => {
      const movedState = new Map([[ref, state]])
      const r = run({ existing: new Map([[ref, 'open']]), moved: new Set([ref]), movedState })
      expect(r.layaways).toHaveLength(0)
      expect(r.layawaySync).toEqual([])
      const csv = [
        HEAD,
        '2026-11-28 13:40:08,9958,Sale,carl-74J2,Carl Prueba,,1,160.00,12.00,-160.00000,0.00000,172,,1 X The Basics,Main Register,Blanca,LAYBY,,,,pending,layby',
        '2026-11-28 13:40:08,9958,Sale Line,,,,1.00000,160.00000,12.00000,-160.00000,0.00000,172.00000,,The Basics / watch,,,,8,,,,',
        '2026-12-05 10:00:00,9958,Payment,,,,,,,,,,50.00000,Cash,,,,,,,,',
        '2026-11-28 13:39:44,9958,Payment,,,,,,,,,,72.00000,Lightspeed Payments,,,,,,,,',
      ].join('\n')
      const { rows } = parseCsv(csv)
      const s = mapLightspeedSales({ rows, timezone: TZ, existing: new Map([[ref, 'open']]), moved: new Set([ref]), movedState, native: [], skipDoubleRung: true })
      expect(s.layawaySync[0]!.payments.map((p) => p.amount)).toEqual([50])
      expect(s.report).toMatchObject({ syncLayaways: 1, syncPayments: 1, syncAmount: 50, alreadyImported: 1 })
    })
  })

  it('a Lightspeed key reads back as its receipt number and day', () => {
    expect(lightspeedReceiptOf('lightspeed:main-register:9958:2026-11-28 13:40:08')).toEqual({ receipt: '9958', date: '2026-11-28' })
    expect(lightspeedReceiptOf('lightspeed:online-register:6:2026-04-21 21:53:32')).toEqual({ receipt: '6', date: '2026-04-21' })
    expect(lightspeedReceiptOf(null)).toBeNull()
    expect(lightspeedReceiptOf('xpawn:ticket:1')).toBeNull()
  })

  it('tenders map to Sol Jewelry Suite methods', () => {
    expect(paymentMethodOf('Lightspeed Payments')).toBe('card')
    expect(paymentMethodOf('Cash')).toBe('cash')
    expect(paymentMethodOf('Online Transfer')).toBe('transfer')
    expect(paymentMethodOf('Store Credit')).toBe('other')
    expect(paymentMethodOf('SNAP')).toBe('other')
    expect(paymentMethodOf('Acima Payment')).toBe('other')
  })
})
