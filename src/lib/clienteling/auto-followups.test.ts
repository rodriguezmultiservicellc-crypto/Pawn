import { describe, expect, it } from 'vitest'
import { en } from '@/lib/i18n/en'
import { es } from '@/lib/i18n/es'
import {
  FOLLOWUP_RULES,
  LOOKBACK_DAYS,
  RULE_KEYS,
  autoTitle,
  cleanRuleSettings,
  effectiveRuleSettings,
  lastActivityAt,
  occurrenceOn,
  planFollowups,
  ruleVarsOf,
  windowStart,
  type CustomerFact,
  type LayawayFact,
  type OppFact,
  type HeartFact,
  type PlanContext,
  type QuoteFact,
  type RuleSetting,
  type SaleFact,
  type WishFact,
  type WishPiece,
} from './auto-followups'

const ctx = (o: Partial<Omit<PlanContext, 'setting'>> = {}, s: Partial<RuleSetting> = {}): PlanContext => ({
  today: '2026-12-20',
  timezone: 'America/New_York',
  enabledAt: '2026-12-01T05:00:00Z',
  activeStaff: new Set(['u1']),
  ...o,
  setting: { enabled: true, days: 7, minimum: null, enabledAt: null, ...s },
})
const cust = (id: string, o: Partial<CustomerFact> = {}): CustomerFact => ({
  id,
  salesperson_id: 'u1',
  deleted_at: null,
  merged_into_id: null,
  is_banned: false,
  no_followups: false,
  ...o,
})
const people = (...cs: CustomerFact[]) => new Map(cs.map((c) => [c.id, c]))

describe('the rules and their settings', () => {
  it('lists the eight rules, in order', () => {
    expect(RULE_KEYS).toEqual(['birthday', 'date', 'sale_thanks', 'quote_no_answer', 'layaway_paid', 'wishlist', 'opportunity_stalled', 'website_heart'])
    expect(LOOKBACK_DAYS).toBe(14)
    expect(FOLLOWUP_RULES.birthday.onlyWithSalesperson).toBe(true)
    expect(FOLLOWUP_RULES.date.onlyWithSalesperson).toBe(false)
  })

  it('no row = on, with the default days and minimum', () => {
    const s = effectiveRuleSettings([])
    expect(Object.keys(s)).toEqual([...RULE_KEYS])
    expect(s.birthday).toEqual({ enabled: true, days: 7, minimum: null, enabledAt: null })
    expect(s.sale_thanks).toEqual({ enabled: true, days: 3, minimum: 200, enabledAt: null })
    expect(s.layaway_paid).toEqual({ enabled: true, days: 1, minimum: null, enabledAt: null })
    expect(s.wishlist).toEqual({ enabled: true, days: null, minimum: null, enabledAt: null })
  })

  it('a saved row wins; days outside the rule\'s range are brought into it; unknown rows are ignored', () => {
    const s = effectiveRuleSettings([
      { rule_key: 'sale_thanks', is_enabled: false, offset_days: 5, min_amount: 150 },
      { rule_key: 'quote_no_answer', is_enabled: true, offset_days: 0, min_amount: null },
      { rule_key: 'birthday', is_enabled: true, offset_days: 90, min_amount: null },
      { rule_key: 'junk', is_enabled: false, offset_days: 1, min_amount: null },
    ])
    expect(s.sale_thanks).toEqual({ enabled: false, days: 5, minimum: 150, enabledAt: null })
    expect(s.quote_no_answer.days).toBe(1)
    expect(s.birthday.days).toBe(60)
  })

  it('a row keeps when the rule last went on (0252)', () => {
    const s = effectiveRuleSettings([{ rule_key: 'date', is_enabled: true, offset_days: 7, min_amount: null, enabled_at: '2026-12-18T15:00:00Z' }])
    expect(s.date.enabledAt).toBe('2026-12-18T15:00:00Z')
    expect(s.birthday.enabledAt).toBeNull()
  })

  it('a rule that is OFF is never refused for its days or minimum: it keeps what was saved, else the default', () => {
    const stored = effectiveRuleSettings([{ rule_key: 'sale_thanks', is_enabled: false, offset_days: 5, min_amount: 150 }])
    expect(
      cleanRuleSettings(
        [
          { rule_key: 'sale_thanks', is_enabled: false, days: '99', minimum: 'abc' },
          { rule_key: 'birthday', is_enabled: false, days: '', minimum: '' },
          { rule_key: 'date', is_enabled: false, days: '12', minimum: '' },
        ],
        stored,
      ),
    ).toEqual({
      ok: true,
      value: [
        { rule_key: 'sale_thanks', is_enabled: false, offset_days: 5, min_amount: 150 },
        { rule_key: 'birthday', is_enabled: false, offset_days: 7, min_amount: null },
        { rule_key: 'date', is_enabled: false, offset_days: 12, min_amount: null },
      ],
    })
    // Without what was saved: the rule's default.
    expect(cleanRuleSettings([{ rule_key: 'sale_thanks', is_enabled: false, days: 'x', minimum: '1.234' }])).toEqual({
      ok: true,
      value: [{ rule_key: 'sale_thanks', is_enabled: false, offset_days: 3, min_amount: 200 }],
    })
    // Turned on, the same numbers are refused, naming the line.
    expect(cleanRuleSettings([{ rule_key: 'sale_thanks', is_enabled: true, days: '99', minimum: '' }], stored)).toEqual({
      ok: false,
      error: 'bad_days',
      rule: 'sale_thanks',
    })
  })

  it('cleanRuleSettings checks every rule, its days and the minimum', () => {
    const all = RULE_KEYS.map((k) => ({ rule_key: k, is_enabled: true, days: '7', minimum: '' }))
    const ok = cleanRuleSettings(all)
    expect(ok.ok).toBe(true)
    if (!ok.ok) return
    expect(ok.value.find((r) => r.rule_key === 'wishlist')).toEqual({ rule_key: 'wishlist', is_enabled: true, offset_days: null, min_amount: null })
    expect(ok.value.find((r) => r.rule_key === 'sale_thanks')).toEqual({ rule_key: 'sale_thanks', is_enabled: true, offset_days: 7, min_amount: 0 })
    expect(ok.value.find((r) => r.rule_key === 'birthday')).toEqual({ rule_key: 'birthday', is_enabled: true, offset_days: 7, min_amount: null })

    expect(cleanRuleSettings([{ rule_key: 'nope', is_enabled: true, days: '1', minimum: '' }])).toEqual({ ok: false, error: 'bad_rule', rule: 'nope' })
    expect(cleanRuleSettings([{ rule_key: 'birthday', is_enabled: true, days: '61', minimum: '' }])).toEqual({ ok: false, error: 'bad_days', rule: 'birthday' })
    expect(cleanRuleSettings([{ rule_key: 'birthday', is_enabled: true, days: '2.5', minimum: '' }])).toEqual({ ok: false, error: 'bad_days', rule: 'birthday' })
    expect(cleanRuleSettings([{ rule_key: 'quote_no_answer', is_enabled: true, days: '0', minimum: '' }])).toEqual({ ok: false, error: 'bad_days', rule: 'quote_no_answer' })
    expect(cleanRuleSettings([{ rule_key: 'sale_thanks', is_enabled: true, days: '3', minimum: '12.345' }])).toEqual({ ok: false, error: 'bad_minimum', rule: 'sale_thanks' })
    expect(cleanRuleSettings([{ rule_key: 'sale_thanks', is_enabled: true, days: '3', minimum: ' 250.5 ' }])).toEqual({
      ok: true,
      value: [{ rule_key: 'sale_thanks', is_enabled: true, offset_days: 3, min_amount: 250.5 }],
    })
    expect(
      cleanRuleSettings([
        { rule_key: 'date', is_enabled: true, days: '3', minimum: '' },
        { rule_key: 'date', is_enabled: false, days: '3', minimum: '' },
      ]),
    ).toEqual({ ok: false, error: 'bad_rule', rule: 'date' })
  })
})

describe('birthday', () => {
  const bday = (id: string, dob: string, o: Partial<CustomerFact> = {}) => ({ ...cust(id, o), date_of_birth: dob })

  it('N days before, for the salesperson, keyed on the year of the birthday', () => {
    expect(planFollowups(ctx(), { rule: 'birthday', customers: [bday('c1', '1980-12-27')] })).toEqual([
      {
        customer_id: 'c1',
        rule_key: 'birthday',
        action: 'call',
        occasion_key: 'birthday:c1:2026',
        due_on: '2026-12-20',
        assigned_to: 'u1',
        opportunity_id: null,
        rule_vars: { on: '2026-12-27' },
      },
    ])
  })

  it('catches up a missed morning, never once the birthday has passed, never early', () => {
    const r = planFollowups(ctx(), {
      rule: 'birthday',
      customers: [bday('a', '1980-12-25'), bday('b', '1980-12-19'), bday('c', '1980-12-28')],
    })
    expect(r.map((x) => [x.customer_id, x.due_on])).toEqual([['a', '2026-12-18']])
  })

  it('looks back 14 days, no more', () => {
    const r = planFollowups(ctx({}, { days: 30 }), {
      rule: 'birthday',
      customers: [bday('in', '1990-01-05'), bday('out', '1990-01-04')],
    })
    expect(r.map((x) => [x.occasion_key, x.due_on])).toEqual([['birthday:in:2027', '2026-12-06']])
  })

  it('never before the day the Sales CRM was turned on (the shop\'s day)', () => {
    // 15:00 UTC on Dec 19 is 10:00 in New York: the switch went on Dec 19.
    const r = planFollowups(ctx({ enabledAt: '2026-12-19T15:00:00Z' }), {
      rule: 'birthday',
      customers: [bday('a', '1980-12-25'), bday('b', '1980-12-27')],
    })
    expect(r.map((x) => x.customer_id)).toEqual(['b'])
  })

  it('a rule turned back on does not catch up the days it was off (0252)', () => {
    // On Dec 19 at 10:00 New York: a (fires Dec 18) is left, b (fires Dec 20) is added.
    const facts = { rule: 'birthday' as const, customers: [bday('a', '1980-12-25'), bday('b', '1980-12-27')] }
    expect(planFollowups(ctx({}, { enabledAt: '2026-12-19T15:00:00Z' }), facts).map((x) => x.customer_id)).toEqual(['b'])
    // A rule on since before the store switch: the switch decides (both caught up).
    expect(planFollowups(ctx({}, { enabledAt: '2026-11-01T15:00:00Z' }), facts).map((x) => x.customer_id)).toEqual(['a', 'b'])
  })

  it('the store switch turned back on opens the window again too (clienteling_on_since)', () => {
    const facts = { rule: 'birthday' as const, customers: [bday('a', '1980-12-25'), bday('b', '1980-12-27')] }
    expect(planFollowups(ctx({ enabledAt: '2026-12-19T15:00:00Z' }, { enabledAt: '2026-12-10T15:00:00Z' }), facts).map((x) => x.customer_id)).toEqual(['b'])
  })

  it('windowStart is the later of the store switch and the rule', () => {
    const base = { enabledAt: '2026-12-01T05:00:00Z' }
    expect(windowStart({ ...base, setting: { enabled: true, days: 7, minimum: null, enabledAt: null } })).toBe('2026-12-01T05:00:00Z')
    expect(windowStart({ ...base, setting: { enabled: true, days: 7, minimum: null, enabledAt: '2026-12-10T00:00:00Z' } })).toBe('2026-12-10T00:00:00Z')
    expect(windowStart({ ...base, setting: { enabled: true, days: 7, minimum: null, enabledAt: '2026-11-10T00:00:00Z' } })).toBe('2026-12-01T05:00:00Z')
    expect(windowStart({ ...base, setting: { enabled: true, days: 7, minimum: null, enabledAt: 'junk' } })).toBe('2026-12-01T05:00:00Z')
  })

  it('a customer who already has this year\'s birthday follow-up (a merge moved one over) gets no second', () => {
    const r = planFollowups(ctx(), {
      rule: 'birthday',
      customers: [bday('kept', '1980-12-27'), bday('other', '1980-12-27')],
      had: new Set(['kept:2026', 'other:2025']),
    })
    expect(r.map((x) => x.occasion_key)).toEqual(['birthday:other:2026'])
  })

  it('February 29 is February 28 in other years', () => {
    expect(occurrenceOn(2027, 2, 29)).toBe('2027-02-28')
    expect(occurrenceOn(2028, 2, 29)).toBe('2028-02-29')
    expect(occurrenceOn(2100, 2, 29)).toBe('2100-02-28')
    const facts = { rule: 'birthday' as const, customers: [bday('l', '2000-02-29')] }
    const a = planFollowups(ctx({ today: '2027-02-21', enabledAt: '2027-01-01T05:00:00Z' }), facts)
    expect(a.map((x) => [x.occasion_key, x.due_on, x.rule_vars.on])).toEqual([['birthday:l:2027', '2027-02-21', '2027-02-28']])
    const b = planFollowups(ctx({ today: '2028-02-22', enabledAt: '2027-01-01T05:00:00Z' }), facts)
    expect(b.map((x) => x.rule_vars.on)).toEqual(['2028-02-29'])
  })

  it('a birthday early next year is next year\'s occasion', () => {
    const r = planFollowups(ctx({ today: '2026-12-28' }), { rule: 'birthday', customers: [bday('n', '1990-01-03')] })
    expect(r.map((x) => [x.occasion_key, x.due_on])).toEqual([['birthday:n:2027', '2026-12-27']])
  })

  it('skips deleted, merged, banned, do-not-contact, and customers with no salesperson', () => {
    const r = planFollowups(ctx(), {
      rule: 'birthday',
      customers: [
        bday('d', '1980-12-27', { deleted_at: '2026-12-01T00:00:00Z' }),
        bday('m', '1980-12-27', { merged_into_id: 'x' }),
        bday('b', '1980-12-27', { is_banned: true }),
        bday('n', '1980-12-27', { no_followups: true }),
        bday('s', '1980-12-27', { salesperson_id: null }),
        bday('ok', '1980-12-27'),
      ],
    })
    expect(r.map((x) => x.customer_id)).toEqual(['ok'])
  })

  it('a salesperson who left: the follow-up is for nobody', () => {
    const r = planFollowups(ctx(), { rule: 'birthday', customers: [bday('c', '1980-12-27', { salesperson_id: 'gone' })] })
    expect(r[0].assigned_to).toBeNull()
  })

  it('a rule that is off plans nothing; a second run plans the same keys', () => {
    const facts = { rule: 'birthday' as const, customers: [bday('c1', '1980-12-27')] }
    expect(planFollowups(ctx({}, { enabled: false }), facts)).toEqual([])
    expect(planFollowups(ctx(), facts)).toEqual(planFollowups(ctx(), facts))
  })
})

describe('date', () => {
  it('N days before a saved date, with its kind or its own words; no salesperson needed', () => {
    const r = planFollowups(ctx(), {
      rule: 'date',
      dates: [
        { id: 'd1', customer_id: 'c1', kind: 'anniversary', label: null, month: 12, day: 27 },
        { id: 'd2', customer_id: 'c2', kind: 'other', label: 'Graduation', month: 12, day: 26 },
        { id: 'd3', customer_id: 'zz', kind: 'anniversary', label: null, month: 12, day: 27 },
      ],
      customers: people(cust('c1'), cust('c2', { salesperson_id: null })),
    })
    expect(r.map((x) => [x.occasion_key, x.due_on, x.assigned_to, x.rule_vars])).toEqual([
      ['date:d1:2026', '2026-12-20', 'u1', { on: '2026-12-27', kind: 'anniversary' }],
      ['date:d2:2026', '2026-12-19', null, { on: '2026-12-26', kind: 'other', label: 'Graduation' }],
    ])
  })
})

describe('sale_thanks', () => {
  const sale = (id: string, o: Partial<SaleFact> = {}): SaleFact => ({
    id,
    customer_id: 'c1',
    sale_number: '1001',
    sale_kind: 'retail',
    status: 'completed',
    legacy_ref: null,
    completed_at: '2026-12-17T20:00:00Z',
    total: 450,
    returned_total: 0,
    deleted_at: null,
    voided_at: null,
    ...o,
  })
  const thanks = (sales: SaleFact[], s: Partial<RuleSetting> = {}, o: Partial<Omit<PlanContext, 'setting'>> = {}) =>
    planFollowups(ctx(o, { days: 3, minimum: 200, ...s }), { rule: 'sale_thanks', sales, customers: people(cust('c1')) })

  it('N days after the sale, on the shop\'s calendar', () => {
    expect(thanks([sale('s1')])).toEqual([
      {
        customer_id: 'c1',
        rule_key: 'sale_thanks',
        action: 'call',
        occasion_key: 'sale:s1',
        due_on: '2026-12-20',
        assigned_to: 'u1',
        opportunity_id: null,
        rule_vars: { number: '1001', amount: '45000', on: '2026-12-17' },
      },
    ])
    // 22:30 in New York is already the 18th in UTC: still the 17th's sale.
    expect(thanks([sale('s2', { completed_at: '2026-12-18T03:30:00Z' })]).map((x) => x.due_on)).toEqual(['2026-12-20'])
  })

  it('only sales of at least the minimum, after returns, compared in cents', () => {
    const r = thanks([
      sale('low', { total: 250, returned_total: 100 }),
      sale('even', { total: 200 }),
      sale('part', { status: 'partial_returned', total: 500, returned_total: 100 }),
      sale('float', { total: 200.1, returned_total: 0.11 }),
    ])
    expect(r.map((x) => x.occasion_key)).toEqual(['sale:even', 'sale:part'])
    expect(thanks([sale('any', { total: 5 })], { minimum: 0 })).toHaveLength(1)
  })

  it('skips imported, layaway, voided, fully returned, walk-in, unfinished and deleted sales', () => {
    expect(
      thanks([
        sale('a', { legacy_ref: 'lightspeed:1:2:2026-12-17 10:00:00' }),
        sale('b', { sale_kind: 'layaway' }),
        sale('c', { status: 'voided', voided_at: '2026-12-18T00:00:00Z' }),
        sale('d', { status: 'fully_returned' }),
        sale('e', { customer_id: null }),
        sale('f', { status: 'open', completed_at: null }),
        sale('g', { deleted_at: '2026-12-18T00:00:00Z' }),
      ]),
    ).toEqual([])
  })

  it('nothing completed before the switch went on; nothing older than the look-back', () => {
    expect(thanks([sale('x', { completed_at: '2026-12-17T20:00:00Z' })], {}, { enabledAt: '2026-12-17T21:00:00Z' })).toEqual([])
    // Nor before the RULE last went on (0252): the sale while it was off is not caught up.
    expect(thanks([sale('w', { completed_at: '2026-12-10T20:00:00Z' })], { enabledAt: '2026-12-15T21:00:00Z' })).toEqual([])
    expect(thanks([sale('v', { completed_at: '2026-12-16T20:00:00Z' })], { enabledAt: '2026-12-15T21:00:00Z' }).map((x) => x.due_on)).toEqual(['2026-12-19'])
    // Completed Dec 2: its day (Dec 5) is 15 days ago.
    expect(thanks([sale('y', { completed_at: '2026-12-02T20:00:00Z' })])).toEqual([])
    // Completed Dec 3: Dec 6 is exactly 14 days ago — caught up, and Overdue.
    expect(thanks([sale('z', { completed_at: '2026-12-03T20:00:00Z' })]).map((x) => x.due_on)).toEqual(['2026-12-06'])
  })
})

describe('quote_no_answer', () => {
  const quote = (id: string, o: Partial<QuoteFact> = {}): QuoteFact => ({
    id,
    customer_id: 'c1',
    quote_number: 'Q-0007',
    status: 'sent',
    sent_at: '2026-12-17T14:00:00Z',
    deleted_at: null,
    voided_at: null,
    ...o,
  })
  it('N days after it was sent, while it is still only sent', () => {
    const r = planFollowups(ctx({}, { days: 3 }), {
      rule: 'quote_no_answer',
      quotes: [
        quote('q1'),
        quote('q2', { status: 'accepted' }),
        quote('q3', { status: 'declined' }),
        quote('q4', { status: 'expired' }),
        quote('q5', { voided_at: '2026-12-18T00:00:00Z' }),
        quote('q6', { sent_at: null }),
      ],
      customers: people(cust('c1')),
    })
    expect(r.map((x) => [x.occasion_key, x.due_on, x.rule_vars])).toEqual([['quote:q1', '2026-12-20', { number: 'Q-0007', sent_on: '2026-12-17' }]])
  })
})

describe('layaway_paid', () => {
  const lay = (id: string, o: Partial<LayawayFact> = {}): LayawayFact => ({
    id,
    customer_id: 'c1',
    layaway_number: 'L-12',
    status: 'completed',
    completed_at: '2026-12-19T16:00:00Z',
    deleted_at: null,
    ...o,
  })
  it('N days after it was paid off; a reopened or cancelled one never', () => {
    const r = planFollowups(ctx({}, { days: 1 }), {
      rule: 'layaway_paid',
      layaways: [lay('l1'), lay('l2', { status: 'active', completed_at: null }), lay('l3', { status: 'cancelled' })],
      customers: people(cust('c1')),
    })
    expect(r.map((x) => [x.occasion_key, x.due_on, x.rule_vars])).toEqual([['layaway:l1', '2026-12-20', { number: 'L-12' }]])
  })
})

describe('wishlist', () => {
  const wish = (o: Partial<WishFact> = {}): WishFact => ({
    id: 'w1',
    customer_id: 'c1',
    description: 'Cuban link chain 14k',
    item_key: 'k',
    price_when_added: 500,
    stock_when_added: ['a'],
    removed_at: null,
    fulfilled_at: null,
    ...o,
  })
  const piece = (id: string, price: number | null, o: Partial<WishPiece> = {}): WishPiece => ({
    id,
    sku: `SKU-${id}`,
    same_item_key: 'k',
    status: 'available',
    list_price: price,
    reserved_order_id: null,
    deleted_at: null,
    ...o,
  })
  const plan = (w: WishFact[], pieces: WishPiece[], prior: { occasion_key: string; rule_vars: Record<string, string> | null }[] = []) =>
    planFollowups(ctx({}, { days: null }), { rule: 'wishlist', wishes: w, pieces, prior, customers: people(cust('c1')) })
  const asPrior = (rows: ReturnType<typeof plan>) => rows.map((r) => ({ occasion_key: r.occasion_key, rule_vars: r.rule_vars }))

  it('a piece that came in since the wish: one follow-up, today, naming it and the lowest price', () => {
    expect(plan([wish()], [piece('a', 500), piece('n', 450)])).toEqual([
      {
        customer_id: 'c1',
        rule_key: 'wishlist',
        action: 'call',
        occasion_key: 'wish:w1:in:n',
        due_on: '2026-12-20',
        assigned_to: 'u1',
        opportunity_id: null,
        rule_vars: { wish: 'Cuban link chain 14k', why: 'in', count: '2', sku: 'SKU-n', pieces: 'n', price_cents: '45000' },
      },
    ])
  })

  it('a second run plans nothing new; a later piece does', () => {
    const first = plan([wish()], [piece('a', 500), piece('n', 450)])
    expect(plan([wish()], [piece('a', 500), piece('n', 450)], asPrior(first))).toEqual([])
    const later = plan([wish()], [piece('a', 500), piece('n', 450), piece('p', 480)], asPrior(first))
    expect(later.map((r) => [r.occasion_key, r.rule_vars.pieces])).toEqual([['wish:w1:in:p', 'p']])
  })

  it('a lower price on what was there: one follow-up per new lowest price', () => {
    const r = plan([wish()], [piece('a', 400)])
    expect(r.map((x) => [x.occasion_key, x.rule_vars.why, x.rule_vars.price_cents])).toEqual([['wish:w1:price:40000', 'price', '40000']])
    expect(plan([wish()], [piece('a', 400)], asPrior(r))).toEqual([])
    expect(plan([wish()], [piece('a', 350)], asPrior(r)).map((x) => x.occasion_key)).toEqual(['wish:w1:price:35000'])
  })

  it('the came-in follow-up counts its price: no second one for the same news', () => {
    const first = plan([wish()], [piece('a', 500), piece('n', 450)])
    expect(plan([wish()], [piece('a', 450), piece('n', 450)], asPrior(first))).toEqual([])
  })

  it('a typed wish, a closed one, a held piece and another item match nothing', () => {
    expect(plan([wish({ item_key: null })], [piece('n', 1)])).toEqual([])
    expect(plan([wish({ removed_at: '2026-12-19T00:00:00Z' })], [piece('n', 1)])).toEqual([])
    expect(plan([wish()], [piece('h', 1, { reserved_order_id: 'o1' }), piece('x', 1, { same_item_key: 'other' })])).toEqual([])
  })

  it('a long wish is shortened in what the title is made of', () => {
    const r = plan([wish({ description: 'x'.repeat(80) })], [piece('n', 450)])
    expect(r[0].rule_vars.wish).toHaveLength(60)
    expect(r[0].rule_vars.wish.endsWith('…')).toBe(true)
  })
})

describe('opportunity_stalled', () => {
  const opp = (o: Partial<OppFact> = {}): OppFact => ({
    id: 'o1',
    customer_id: 'c1',
    title: 'Engagement ring',
    owner_id: 'u1',
    created_at: '2026-12-01T15:00:00Z',
    activity: ['2026-12-10T15:00:00Z'],
    has_open_followup: false,
    ...o,
  })
  const stalled = (opps: OppFact[], customers = people(cust('c1'))) =>
    planFollowups(ctx({}, { days: 7 }), { rule: 'opportunity_stalled', opportunities: opps, customers })

  it('N days with nothing done and no next step: a follow-up about it, today, keyed on the quiet day', () => {
    expect(stalled([opp()])).toEqual([
      {
        customer_id: 'c1',
        rule_key: 'opportunity_stalled',
        action: 'call',
        occasion_key: 'opp:o1:2026-12-10',
        due_on: '2026-12-20',
        assigned_to: 'u1',
        opportunity_id: 'o1',
        rule_vars: { title: 'Engagement ring', since: '2026-12-10' },
      },
    ])
    // 03:00 UTC on Dec 11 is Dec 10 in New York.
    expect(stalled([opp({ activity: ['2026-12-11T03:00:00Z'] })])[0].occasion_key).toBe('opp:o1:2026-12-10')
  })

  it('not while a follow-up is planned about it, nor before N days', () => {
    expect(stalled([opp({ has_open_followup: true })])).toEqual([])
    expect(stalled([opp({ activity: ['2026-12-15T15:00:00Z'] })])).toEqual([])
  })

  it('for its owner; else the customer\'s salesperson; else nobody', () => {
    expect(stalled([opp({ owner_id: 'gone' })])[0].assigned_to).toBe('u1')
    expect(stalled([opp({ owner_id: null })], people(cust('c1', { salesperson_id: 'gone' })))[0].assigned_to).toBeNull()
  })

  it('the last activity is the latest moment, junk ignored', () => {
    expect(lastActivityAt('2026-12-01T15:00:00Z', ['2026-12-10T15:00:00Z', '2026-12-05T15:00:00Z', 'junk'])).toBe('2026-12-10T15:00:00Z')
    expect(lastActivityAt('2026-12-01T15:00:00Z', [])).toBe('2026-12-01T15:00:00Z')
  })
})

describe('website_heart', () => {
  const heart = (id: string, o: Partial<HeartFact> = {}): HeartFact => ({
    id,
    customer_id: 'c1',
    description: '14k Cuban link 22in',
    source: 'website',
    created_at: '2026-12-19T18:00:00Z',
    removed_at: null,
    fulfilled_at: null,
    ...o,
  })
  it('the day it was saved, for the salesperson; one per heart', () => {
    const r = planFollowups(ctx({}, { days: null }), {
      rule: 'website_heart',
      hearts: [heart('h1'), heart('h2', { source: 'store', created_at: '2026-12-20T15:00:00Z' })],
      customers: people(cust('c1')),
    })
    expect(r.map((x) => [x.occasion_key, x.due_on, x.assigned_to, x.rule_vars])).toEqual([
      ['heart:h1', '2026-12-19', 'u1', { wish: '14k Cuban link 22in', where: 'website' }],
      ['heart:h2', '2026-12-20', 'u1', { wish: '14k Cuban link 22in', where: 'store' }],
    ])
  })
  it('never for a heart taken off, got, made by staff, before the window, or for a customer who asked not to be contacted', () => {
    const r = planFollowups(ctx({}, { days: null }), {
      rule: 'website_heart',
      hearts: [
        heart('a', { removed_at: '2026-12-19T19:00:00Z' }),
        heart('b', { fulfilled_at: '2026-12-19T19:00:00Z' }),
        heart('c', { source: 'staff' }),
        heart('d', { created_at: '2026-11-20T18:00:00Z' }),
        heart('e', { customer_id: 'c2' }),
      ],
      customers: people(cust('c1'), cust('c2', { no_followups: true })),
    })
    expect(r).toEqual([])
  })
  it('a rule that is off adds nothing', () => {
    expect(planFollowups(ctx({}, { days: null, enabled: false }), { rule: 'website_heart', hearts: [heart('h1')], customers: people(cust('c1')) })).toEqual([])
  })
})

describe('autoTitle and ruleVarsOf', () => {
  const words = (d: typeof en) => ({ titles: d.clienteling.auto.titles, dayMonth: d.clienteling.auto.dayMonth, dateKinds: d.clienteling.dates.kinds })
  const E = (rule: string, vars: Record<string, string>) => autoTitle(rule, vars, words(en), en.clienteling.months)

  it('writes each rule\'s title from what it kept', () => {
    expect(E('birthday', { on: '2026-12-27' })).toBe('Birthday on December 27')
    expect(E('date', { on: '2026-12-26', kind: 'other', label: 'Graduation' })).toBe('Graduation on December 26')
    expect(E('date', { on: '2026-12-27', kind: 'anniversary' })).toBe('Anniversary on December 27')
    expect(E('sale_thanks', { number: '1001', amount: '45000', on: '2026-12-17' })).toBe('Thank them for sale 1001 ($450.00)')
    expect(E('quote_no_answer', { number: 'Q-0007', sent_on: '2026-12-17' })).toBe('No answer yet on custom quote Q-0007 (sent December 17)')
    expect(E('layaway_paid', { number: 'L-12' })).toBe('Layaway L-12 is paid off: thank them')
    expect(E('wishlist', { wish: 'Cuban link', why: 'in', count: '2' })).toBe('Wish list: Cuban link is in stock (2)')
    expect(E('wishlist', { wish: 'Cuban link', why: 'price', price_cents: '40000' })).toBe('Wish list: Cuban link is now $400.00')
    expect(E('opportunity_stalled', { title: 'Engagement ring', since: '2026-12-10' })).toBe('Nothing done on "Engagement ring" since December 10')
    expect(E('website_heart', { wish: 'Cuban link', where: 'website' })).toBe('Saved Cuban link on the website: reach out')
    expect(E('website_heart', { wish: 'Cuban link', where: 'store' })).toBe('Saved Cuban link on the online store: reach out')
    expect(E('nope', {})).toBeNull()
  })

  it('a customer\'s own words are never read as a pattern', () => {
    expect(E('wishlist', { wish: 'Ring $& $1 {count}', why: 'in', count: '1' })).toBe('Wish list: Ring $& $1 {count} is in stock (1)')
  })

  it('in Spanish, with the day before the month', () => {
    expect(autoTitle('birthday', { on: '2026-12-27' }, words(es), es.clienteling.months)).toBe('Cumpleaños el 27 de diciembre')
    for (const rule of RULE_KEYS) {
      const vars = { on: '2026-12-27', kind: 'anniversary', number: '7', amount: '100', sent_on: '2026-12-01', wish: 'x', why: 'in', count: '1', title: 't', since: '2026-12-01' }
      expect(autoTitle(rule, vars, words(es), es.clienteling.months)).not.toMatch(/[{}]/)
      expect(autoTitle(rule, vars, words(en), en.clienteling.months)).not.toMatch(/[{}]/)
    }
  })

  it('ruleVarsOf keeps string values only, from an object or its JSON', () => {
    expect(ruleVarsOf({ on: '2026-12-27', n: 3 })).toEqual({ on: '2026-12-27' })
    expect(ruleVarsOf('{"on":"2026-12-27"}')).toEqual({ on: '2026-12-27' })
    expect(ruleVarsOf('not json')).toBeNull()
    expect(ruleVarsOf(null)).toBeNull()
    expect(ruleVarsOf(['a'])).toBeNull()
  })
})
