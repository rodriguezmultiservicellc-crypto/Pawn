/**
 * The Sales CRM's automatic follow-ups (patches/0251; CLAUDE.md rule 68).
 * Pure — the browser imports it too: Settings → Sales CRM draws
 * FOLLOWUP_RULES, and every follow-up list draws a program-made title with
 * autoTitle in the reader's language.
 *
 * The daily job (/api/cron/clienteling-followups) reads the facts of each
 * rule that is on and asks planFollowups what to add; the database writes
 * them (clienteling_followups_auto_create, ON CONFLICT on the occasion), so a
 * second run adds nothing it already added. The program only ADDS
 * follow-ups: it never sends anything (spec D1).
 *
 * RULE_KEYS is also a CHECK on clienteling_rules.rule_key AND on
 * customer_followups.rule_key (0251): change all three. "Today" is always the
 * SHOP's day (rule 18), passed in.
 */

import { formatMoney } from '@/lib/format/money'
import { dayInTimezone } from '@/lib/pawn/math'
import { addDays, isYmd, type FollowupAction } from './followups'
import { cents } from './opportunities'
import { wishMatch, type StockPiece } from './wishlist'

export const RULE_KEYS = ['birthday', 'date', 'sale_thanks', 'quote_no_answer', 'layaway_paid', 'wishlist', 'opportunity_stalled', 'website_heart'] as const
export type RuleKey = (typeof RULE_KEYS)[number]

export function isRuleKey(v: unknown): v is RuleKey {
  return typeof v === 'string' && (RULE_KEYS as ReadonlyArray<string>).includes(v)
}

/** A missed morning is caught up this many days back — never before the store switch or the rule last went on (windowStart). */
export const LOOKBACK_DAYS = 14

export type RuleDef = {
  /** Days before the occasion / after the event / with nothing done; null = it fires the day it happens. */
  days: { anchor: 'before' | 'after' | 'idle'; default: number; min: number; max: number } | null
  /** The thank-you's minimum in dollars; null = the rule has none. */
  minimum: { default: number } | null
  /** Only customers who have a salesperson. */
  onlyWithSalesperson: boolean
  action: FollowupAction
}

export const FOLLOWUP_RULES: Record<RuleKey, RuleDef> = {
  // Every pawn customer's ID gives a birthday (5,212 at Eddy's Jewelers): only Sales CRM customers.
  birthday: { days: { anchor: 'before', default: 7, min: 0, max: 60 }, minimum: null, onlyWithSalesperson: true, action: 'call' },
  date: { days: { anchor: 'before', default: 7, min: 0, max: 60 }, minimum: null, onlyWithSalesperson: false, action: 'call' },
  // $200 is the spec's placeholder (open question 2): each store sets its own.
  sale_thanks: { days: { anchor: 'after', default: 3, min: 0, max: 30 }, minimum: { default: 200 }, onlyWithSalesperson: false, action: 'call' },
  quote_no_answer: { days: { anchor: 'after', default: 3, min: 1, max: 30 }, minimum: null, onlyWithSalesperson: false, action: 'call' },
  layaway_paid: { days: { anchor: 'after', default: 1, min: 0, max: 30 }, minimum: null, onlyWithSalesperson: false, action: 'call' },
  wishlist: { days: null, minimum: null, onlyWithSalesperson: false, action: 'call' },
  opportunity_stalled: { days: { anchor: 'idle', default: 7, min: 1, max: 90 }, minimum: null, onlyWithSalesperson: false, action: 'call' },
  // A customer saved a piece on the website or the online store (patches/0280): the day it happens.
  website_heart: { days: null, minimum: null, onlyWithSalesperson: false, action: 'call' },
}

// ── A store's settings ──────────────────────────────────────────────────────

export type RuleSetting = {
  enabled: boolean
  days: number | null
  minimum: number | null
  /** clienteling_rules.enabled_at: when the rule last went from off to on (0252); null = on since the store switch. */
  enabledAt: string | null
}
/** A clienteling_rules row. */
export type RuleRow = {
  rule_key: string
  is_enabled: boolean
  offset_days: number | null
  min_amount: number | null
  enabled_at?: string | null
}

function clampDays(def: RuleDef, n: number): number | null {
  if (!def.days) return null
  return Math.min(def.days.max, Math.max(def.days.min, Math.round(n)))
}

/** Every rule as the store has it: its saved row, else the default (on, default days, default minimum). */
export function effectiveRuleSettings(rows: ReadonlyArray<RuleRow>): Record<RuleKey, RuleSetting> {
  const out = {} as Record<RuleKey, RuleSetting>
  for (const key of RULE_KEYS) {
    const def = FOLLOWUP_RULES[key]
    const row = rows.find((r) => r.rule_key === key)
    out[key] = {
      enabled: row ? row.is_enabled : true,
      days: def.days === null ? null : clampDays(def, row?.offset_days ?? def.days.default),
      minimum: def.minimum === null ? null : row?.min_amount != null ? Number(row.min_amount) : def.minimum.default,
      enabledAt: row?.enabled_at ?? null,
    }
  }
  return out
}

/** What Settings → Sales CRM shows. */
export type RulesView = {
  settings: Record<RuleKey, RuleSetting>
  /** Whether the store also sends the automatic birthday MESSAGE (comm_automations 'birthday_greeting'). */
  birthdayMessage: 'on' | 'off' | 'unknown'
}

export type RuleInput = { rule_key: string; is_enabled: boolean; days: string; minimum: string }
export type CleanRule = { rule_key: RuleKey; is_enabled: boolean; offset_days: number | null; min_amount: number | null }
export type RuleSettingsError = 'bad_rule' | 'bad_days' | 'bad_minimum'

const DAYS = /^\d{1,3}$/
const DOLLARS = /^\d{1,8}(\.\d{1,2})?$/

/**
 * What a manager typed on Settings → Sales CRM. An empty minimum is $0 (every
 * sale). A rule that is OFF is never refused for its days or minimum (the
 * screen greys them out, so they could not be fixed there): a bad one keeps
 * what the store has saved (`stored`), else the rule's default.
 */
export function cleanRuleSettings(
  input: ReadonlyArray<RuleInput>,
  stored?: Readonly<Record<RuleKey, RuleSetting>>,
): { ok: true; value: CleanRule[] } | { ok: false; error: RuleSettingsError; rule: string } {
  const seen = new Set<string>()
  const value: CleanRule[] = []
  for (const r of input) {
    const key = String(r?.rule_key ?? '')
    if (!isRuleKey(key) || seen.has(key)) return { ok: false, error: 'bad_rule', rule: key }
    seen.add(key)
    const def = FOLLOWUP_RULES[key]
    const enabled = r.is_enabled === true
    const kept = stored?.[key]
    let offset_days: number | null = null
    if (def.days) {
      const d = String(r.days ?? '').trim()
      if (DAYS.test(d) && Number(d) >= def.days.min && Number(d) <= def.days.max) offset_days = Number(d)
      else if (enabled) return { ok: false, error: 'bad_days', rule: key }
      else offset_days = kept?.days ?? def.days.default
    }
    let min_amount: number | null = null
    if (def.minimum) {
      const m = String(r.minimum ?? '').trim()
      if (m === '' || DOLLARS.test(m)) min_amount = m === '' ? 0 : Number(m)
      else if (enabled) return { ok: false, error: 'bad_minimum', rule: key }
      else min_amount = kept?.minimum ?? def.minimum.default
    }
    value.push({ rule_key: key, is_enabled: enabled, offset_days, min_amount })
  }
  return { ok: true, value }
}

// ── The facts the job reads ─────────────────────────────────────────────────

export type CustomerFact = {
  id: string
  salesperson_id: string | null
  deleted_at: string | null
  merged_into_id: string | null
  is_banned: boolean
  /** customer_preferences.no_followups ("Do not contact for sales"). */
  no_followups: boolean
}
export type BirthdayFact = CustomerFact & { date_of_birth: string }
/**
 * `<customer id>:<year>` of the store's birthday follow-ups, by the customer each
 * is on NOW (a merge moves one over under its old key). The database checks it
 * again when it writes (0252).
 */
export type BirthdaysHad = ReadonlySet<string>
export type DateFact = { id: string; customer_id: string; kind: string; label: string | null; month: number; day: number }
export type SaleFact = {
  id: string
  customer_id: string | null
  sale_number: string | null
  sale_kind: string
  status: string
  legacy_ref: string | null
  completed_at: string | null
  total: number
  returned_total: number
  deleted_at: string | null
  voided_at: string | null
}
export type QuoteFact = {
  id: string
  customer_id: string
  quote_number: string | null
  status: string
  sent_at: string | null
  deleted_at: string | null
  voided_at: string | null
}
export type LayawayFact = { id: string; customer_id: string; layaway_number: string | null; status: string; completed_at: string | null; deleted_at: string | null }
export type WishFact = {
  id: string
  customer_id: string
  description: string
  item_key: string | null
  price_when_added: number | null
  stock_when_added: string[]
  removed_at: string | null
  fulfilled_at: string | null
}
export type WishPiece = StockPiece & { sku: string }
/** A wish the shopper saved on the website or Sol's online store (patches/0277 / 0279). */
export type HeartFact = {
  id: string
  customer_id: string
  description: string
  source: string
  created_at: string
  removed_at: string | null
  fulfilled_at: string | null
}
/** An earlier wish-list follow-up of the store (any status). */
export type PriorAuto = { occasion_key: string; rule_vars: Record<string, string> | null }
export type OppFact = {
  id: string
  customer_id: string
  title: string
  owner_id: string | null
  created_at: string
  /** Moments something was done: stage moves, follow-ups about it closed, contacts with the customer. */
  activity: string[]
  has_open_followup: boolean
}

export type RuleFacts =
  | { rule: 'birthday'; customers: BirthdayFact[]; had?: BirthdaysHad }
  | { rule: 'date'; dates: DateFact[]; customers: ReadonlyMap<string, CustomerFact> }
  | { rule: 'sale_thanks'; sales: SaleFact[]; customers: ReadonlyMap<string, CustomerFact> }
  | { rule: 'quote_no_answer'; quotes: QuoteFact[]; customers: ReadonlyMap<string, CustomerFact> }
  | { rule: 'layaway_paid'; layaways: LayawayFact[]; customers: ReadonlyMap<string, CustomerFact> }
  | { rule: 'wishlist'; wishes: WishFact[]; pieces: WishPiece[]; prior: PriorAuto[]; customers: ReadonlyMap<string, CustomerFact> }
  | { rule: 'opportunity_stalled'; opportunities: OppFact[]; customers: ReadonlyMap<string, CustomerFact> }
  | { rule: 'website_heart'; hearts: HeartFact[]; customers: ReadonlyMap<string, CustomerFact> }

export type PlanContext = {
  /** The shop's today, YYYY-MM-DD. */
  today: string
  /** tenants.timezone */
  timezone: string
  /** tenants.clienteling_on_since: when the store switch last went on (0252), not the first time. */
  enabledAt: string
  /** Who can hold a follow-up at the store (loadStaffOptions). */
  activeStaff: ReadonlySet<string>
  setting: RuleSetting
}

/** A row for clienteling_followups_auto_create (the job adds the English title). */
export type PlannedFollowup = {
  customer_id: string
  rule_key: RuleKey
  occasion_key: string
  action: FollowupAction
  due_on: string
  assigned_to: string | null
  opportunity_id: string | null
  rule_vars: Record<string, string>
}

// ── Helpers ─────────────────────────────────────────────────────────────────

const pad = (n: number) => String(n).padStart(2, '0')
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0

/** The day a month / day falls on in `year`. February 29 is February 28 in other years. */
export function occurrenceOn(year: number, month: number, day: number): string {
  const d = month === 2 && day === 29 && !isLeap(year) ? 28 : day
  return `${year}-${pad(month)}-${pad(d)}`
}

/** The latest of the moments (junk ignored). */
export function lastActivityAt(createdAt: string, moments: ReadonlyArray<string>): string {
  let best = createdAt
  let bestMs = Date.parse(createdAt)
  for (const m of moments) {
    const ms = Date.parse(m)
    if (Number.isFinite(ms) && (!Number.isFinite(bestMs) || ms > bestMs)) {
      best = m
      bestMs = ms
    }
  }
  return best
}

const WORDS_MAX = 60
function short(s: string): string {
  const t = s.trim()
  return t.length > WORDS_MAX ? `${t.slice(0, WORDS_MAX - 1)}…` : t
}

function usable(c: CustomerFact | undefined): c is CustomerFact {
  return c !== undefined && c.deleted_at === null && c.merged_into_id === null && !c.is_banned && !c.no_followups
}

/** The first candidate still on the store's Sales CRM staff, else nobody. */
function assignee(ctx: PlanContext, ...ids: Array<string | null>): string | null {
  for (const id of ids) if (id && ctx.activeStaff.has(id)) return id
  return null
}

/**
 * The moment the window opens: the later of the store switch and this rule
 * last going on. Turning either back on never catches up the days it was off.
 */
export function windowStart(ctx: Pick<PlanContext, 'enabledAt' | 'setting'>): string {
  const rule = ctx.setting.enabledAt
  if (!rule) return ctx.enabledAt
  const r = Date.parse(rule)
  const s = Date.parse(ctx.enabledAt)
  return Number.isFinite(r) && (!Number.isFinite(s) || r > s) ? rule : ctx.enabledAt
}

/** Today or up to LOOKBACK_DAYS back, and never before the shop's day the window opened (windowStart). */
function inWindow(fire: string, ctx: PlanContext): boolean {
  return fire <= ctx.today && fire >= addDays(ctx.today, -LOOKBACK_DAYS) && fire >= dayInTimezone(windowStart(ctx), ctx.timezone)
}

/** The coming occurrence of a month / day whose follow-up day is in the window (the day itself not passed). */
function comingOccasion(ctx: PlanContext, month: number, day: number, days: number): { on: string; fire: string } | null {
  const year = Number(ctx.today.slice(0, 4))
  for (const y of [year, year + 1]) {
    const on = occurrenceOn(y, month, day)
    if (on < ctx.today) continue
    const fire = addDays(on, -days)
    if (inWindow(fire, ctx)) return { on, fire }
  }
  return null
}

/** An event N days ago (the shop's days), at or after the window opened, inside the window. */
function afterEvent(ctx: PlanContext, at: string | null, days: number): { day: string; fire: string } | null {
  if (!at) return null
  const ms = Date.parse(at)
  if (!Number.isFinite(ms) || ms < Date.parse(windowStart(ctx))) return null
  const day = dayInTimezone(at, ctx.timezone)
  const fire = addDays(day, days)
  return inWindow(fire, ctx) ? { day, fire } : null
}

const THANKED_STATUSES: ReadonlyArray<string> = ['completed', 'partial_returned']

/** What earlier wish-list follow-ups already told, per wish: the pieces they named and the lowest price they gave. */
function toldByWish(prior: ReadonlyArray<PriorAuto>): Map<string, { pieces: Set<string>; lowestCents: number | null }> {
  const out = new Map<string, { pieces: Set<string>; lowestCents: number | null }>()
  for (const p of prior) {
    const m = /^wish:([^:]+):/.exec(p.occasion_key)
    if (!m) continue
    const entry = out.get(m[1]) ?? { pieces: new Set<string>(), lowestCents: null }
    for (const id of (p.rule_vars?.pieces ?? '').split(',')) if (id) entry.pieces.add(id)
    const price = p.rule_vars?.price_cents
    if (price && /^\d+$/.test(price)) {
      entry.lowestCents = entry.lowestCents === null ? Number(price) : Math.min(entry.lowestCents, Number(price))
    }
    out.set(m[1], entry)
  }
  return out
}

// ── The planner ─────────────────────────────────────────────────────────────

/** The follow-ups one rule adds for one store today. Same facts, same rows: the keys make a second run add nothing. */
export function planFollowups(ctx: PlanContext, facts: RuleFacts): PlannedFollowup[] {
  if (!ctx.setting.enabled) return []
  const days = ctx.setting.days ?? 0
  const def = FOLLOWUP_RULES[facts.rule]
  const out: PlannedFollowup[] = []
  const add = (r: Omit<PlannedFollowup, 'rule_key' | 'action'>) => out.push({ ...r, rule_key: facts.rule, action: def.action })

  switch (facts.rule) {
    case 'birthday': {
      for (const c of facts.customers) {
        if (!usable(c) || (def.onlyWithSalesperson && c.salesperson_id === null) || !isYmd(c.date_of_birth)) continue
        const when = comingOccasion(ctx, Number(c.date_of_birth.slice(5, 7)), Number(c.date_of_birth.slice(8, 10)), days)
        if (!when || facts.had?.has(`${c.id}:${when.on.slice(0, 4)}`)) continue
        add({
          customer_id: c.id,
          occasion_key: `birthday:${c.id}:${when.on.slice(0, 4)}`,
          due_on: when.fire,
          assigned_to: assignee(ctx, c.salesperson_id),
          opportunity_id: null,
          rule_vars: { on: when.on },
        })
      }
      break
    }
    case 'date': {
      for (const d of facts.dates) {
        const c = facts.customers.get(d.customer_id)
        if (!usable(c) || (def.onlyWithSalesperson && c.salesperson_id === null)) continue
        const when = comingOccasion(ctx, d.month, d.day, days)
        if (!when) continue
        add({
          customer_id: d.customer_id,
          occasion_key: `date:${d.id}:${when.on.slice(0, 4)}`,
          due_on: when.fire,
          assigned_to: assignee(ctx, c.salesperson_id),
          opportunity_id: null,
          rule_vars: d.label ? { on: when.on, kind: d.kind, label: d.label } : { on: when.on, kind: d.kind },
        })
      }
      break
    }
    case 'sale_thanks': {
      const minimum = cents(ctx.setting.minimum ?? 0)
      for (const s of facts.sales) {
        if (s.customer_id === null || s.sale_kind !== 'retail' || s.legacy_ref !== null) continue
        if (s.deleted_at !== null || s.voided_at !== null || !THANKED_STATUSES.includes(s.status)) continue
        const c = facts.customers.get(s.customer_id)
        if (!usable(c)) continue
        const net = Math.max(0, cents(s.total) - cents(s.returned_total))
        if (net < minimum) continue
        const when = afterEvent(ctx, s.completed_at, days)
        if (!when) continue
        add({
          customer_id: s.customer_id,
          occasion_key: `sale:${s.id}`,
          due_on: when.fire,
          assigned_to: assignee(ctx, c.salesperson_id),
          opportunity_id: null,
          rule_vars: { number: s.sale_number ?? '', amount: String(net), on: when.day },
        })
      }
      break
    }
    case 'quote_no_answer': {
      for (const q of facts.quotes) {
        if (q.status !== 'sent' || q.deleted_at !== null || q.voided_at !== null) continue
        const c = facts.customers.get(q.customer_id)
        if (!usable(c)) continue
        const when = afterEvent(ctx, q.sent_at, days)
        if (!when) continue
        add({
          customer_id: q.customer_id,
          occasion_key: `quote:${q.id}`,
          due_on: when.fire,
          assigned_to: assignee(ctx, c.salesperson_id),
          opportunity_id: null,
          rule_vars: { number: q.quote_number ?? '', sent_on: when.day },
        })
      }
      break
    }
    case 'layaway_paid': {
      for (const l of facts.layaways) {
        if (l.status !== 'completed' || l.deleted_at !== null) continue
        const c = facts.customers.get(l.customer_id)
        if (!usable(c)) continue
        const when = afterEvent(ctx, l.completed_at, days)
        if (!when) continue
        add({
          customer_id: l.customer_id,
          occasion_key: `layaway:${l.id}`,
          due_on: when.fire,
          assigned_to: assignee(ctx, c.salesperson_id),
          opportunity_id: null,
          rule_vars: { number: l.layaway_number ?? '' },
        })
      }
      break
    }
    case 'wishlist': {
      const told = toldByWish(facts.prior)
      for (const w of facts.wishes) {
        const c = facts.customers.get(w.customer_id)
        if (!usable(c)) continue
        const m = wishMatch(w, facts.pieces)
        const had = told.get(w.id)
        const fresh = m.cameIn.filter((p) => !had?.pieces.has(p.id))
        const lowest = m.cheaper.length > 0 ? cents(m.cheaper[0].list_price) : null
        const base = { customer_id: w.customer_id, due_on: ctx.today, assigned_to: assignee(ctx, c.salesperson_id), opportunity_id: null }
        if (fresh.length > 0) {
          add({
            ...base,
            occasion_key: `wish:${w.id}:in:${fresh[0].id}`,
            rule_vars: {
              wish: short(w.description),
              why: 'in',
              count: String(m.available.length),
              sku: fresh[0].sku,
              pieces: fresh.map((p) => p.id).join(','),
              ...(lowest === null ? {} : { price_cents: String(lowest) }),
            },
          })
        } else if (lowest !== null && (had?.lowestCents == null || lowest < had.lowestCents)) {
          add({
            ...base,
            occasion_key: `wish:${w.id}:price:${lowest}`,
            rule_vars: { wish: short(w.description), why: 'price', sku: m.cheaper[0].sku, price_cents: String(lowest) },
          })
        }
      }
      break
    }
    case 'opportunity_stalled': {
      for (const o of facts.opportunities) {
        const c = facts.customers.get(o.customer_id)
        if (!usable(c) || o.has_open_followup) continue
        const since = dayInTimezone(lastActivityAt(o.created_at, o.activity), ctx.timezone)
        if (addDays(since, days) > ctx.today) continue
        add({
          customer_id: o.customer_id,
          occasion_key: `opp:${o.id}:${since}`,
          due_on: ctx.today,
          assigned_to: assignee(ctx, o.owner_id, c.salesperson_id),
          opportunity_id: o.id,
          rule_vars: { title: short(o.title), since },
        })
      }
      break
    }
    case 'website_heart': {
      // One follow-up per heart, the day it was saved; still on the list (not taken off, not got).
      for (const h of facts.hearts) {
        if (h.removed_at !== null || h.fulfilled_at !== null) continue
        if (h.source !== 'website' && h.source !== 'store') continue
        const c = facts.customers.get(h.customer_id)
        if (!usable(c)) continue
        const when = afterEvent(ctx, h.created_at, 0)
        if (!when) continue
        add({
          customer_id: h.customer_id,
          occasion_key: `heart:${h.id}`,
          due_on: when.fire,
          assigned_to: assignee(ctx, c.salesperson_id),
          opportunity_id: null,
          rule_vars: { wish: short(h.description), where: h.source },
        })
      }
      break
    }
  }
  return out
}

// ── The title, in the reader's language ─────────────────────────────────────

export type AutoTitleWords = {
  titles: Record<
    | 'birthday'
    | 'date'
    | 'sale_thanks'
    | 'quote_no_answer'
    | 'layaway_paid'
    | 'wishlist_in'
    | 'wishlist_price'
    | 'opportunity_stalled'
    | 'heart_website'
    | 'heart_store',
    string
  >
  /** '{month} {day}' in English, '{day} de {month}' in Spanish. */
  dayMonth: string
  dateKinds: Record<string, string>
}

/** `{name}` → its value. A value is put in as it is: never read as a pattern. */
function fill(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(/\{(\w+)\}/g, (whole, k: string) => (k in values ? values[k] : whole))
}

/** A program-made follow-up's title from its rule_vars; null for a rule this code does not know. */
export function autoTitle(
  rule: string,
  vars: Readonly<Record<string, string>>,
  words: AutoTitleWords,
  months: ReadonlyArray<string>,
): string | null {
  const day = (ymd: string | undefined) =>
    ymd && isYmd(ymd) ? fill(words.dayMonth, { month: months[Number(ymd.slice(5, 7)) - 1] ?? '', day: String(Number(ymd.slice(8, 10))) }) : ''
  const money = (c: string | undefined) => (c && /^\d+$/.test(c) ? formatMoney(Number(c) / 100) : '')
  const v = (k: string) => vars[k] ?? ''
  const T = words.titles
  switch (rule) {
    case 'birthday':
      return fill(T.birthday, { date: day(vars.on) })
    case 'date':
      return fill(T.date, { what: v('label') || words.dateKinds[v('kind')] || '', date: day(vars.on) })
    case 'sale_thanks':
      return fill(T.sale_thanks, { number: v('number'), amount: money(vars.amount) })
    case 'quote_no_answer':
      return fill(T.quote_no_answer, { number: v('number'), date: day(vars.sent_on) })
    case 'layaway_paid':
      return fill(T.layaway_paid, { number: v('number') })
    case 'wishlist':
      return vars.why === 'price'
        ? fill(T.wishlist_price, { wish: v('wish'), price: money(vars.price_cents) })
        : fill(T.wishlist_in, { wish: v('wish'), count: v('count') })
    case 'opportunity_stalled':
      return fill(T.opportunity_stalled, { title: v('title'), date: day(vars.since) })
    case 'website_heart':
      return fill(vars.where === 'store' ? T.heart_store : T.heart_website, { wish: v('wish') })
    default:
      return null
  }
}

/** customer_followups.rule_vars as read (an object, or its JSON text): its string values, or null. */
export function ruleVarsOf(v: unknown): Record<string, string> | null {
  let o: unknown = v
  if (typeof o === 'string') {
    try {
      o = JSON.parse(o)
    } catch {
      return null
    }
  }
  if (o === null || typeof o !== 'object' || Array.isArray(o)) return null
  const out: Record<string, string> = {}
  for (const [k, x] of Object.entries(o)) if (typeof x === 'string') out[k] = x
  return out
}
