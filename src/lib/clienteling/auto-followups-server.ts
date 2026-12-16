import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { allRows, chunks } from '@/lib/reports/all-rows'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import { getAutomationDef } from '@/lib/comms/automations'
import { en } from '@/lib/i18n/en'
import type { Json } from '@/types/database'
import { loadStaffOptions } from './server'
import { piecesOf } from './wishlist-server'
import {
  FOLLOWUP_RULES,
  LOOKBACK_DAYS,
  RULE_KEYS,
  autoTitle,
  effectiveRuleSettings,
  planFollowups,
  ruleVarsOf,
  type BirthdayFact,
  type CustomerFact,
  type DateFact,
  type HeartFact,
  type LayawayFact,
  type OppFact,
  type PlannedFollowup,
  type QuoteFact,
  type RuleFacts,
  type RuleKey,
  type RuleSetting,
  type RulesView,
  type SaleFact,
  type WishFact,
} from './auto-followups'

/**
 * The Sales CRM's automatic follow-ups, server side (patches/0251; CLAUDE.md
 * rule 68). clienteling_rules has RLS on and NO policy: read with the service
 * role, by the settings page after its permission check and by the daily job
 * (no user; the cron secret guards it).
 *
 * runAutoFollowups: for every store with the CRM on, each rule that is on is
 * read, planned by the pure planFollowups and written by the database
 * (clienteling_followups_auto_create: ON CONFLICT DO NOTHING, so a run can be
 * repeated). It ADDS follow-ups only — it never sends anything. A failed read
 * skips THAT rule for that store and is reported; it never plans from a
 * half-read list (rule 53). Every list that can pass 1,000 rows is paged
 * (allRows, rule 22). "Today" is the SHOP's day (rule 18).
 */

type Admin = ReturnType<typeof createAdminClient>
/** on_since = tenants.clienteling_on_since: when the switch last went on (0252), not the first time. */
type Store = { id: string; timezone: string; on_since: string }

/** The database function refuses more than this in one call. */
const WRITE_BATCH = 500
const DAY_MS = 86_400_000

export type StoreRun = {
  tenantId: string
  created: Partial<Record<RuleKey, number>>
  failed: { rule: RuleKey | 'store'; error: string }[]
}
export type AutoRun = { stores: StoreRun[]; failures: number }

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** A timezone Intl can use. todayInTimezone falls back to UTC on a bad one — the job must not (rule 18). */
function validTimezone(tz: string | null | undefined): tz is string {
  if (!tz) return false
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

// ── Settings ────────────────────────────────────────────────────────────────

/** Every rule as the store has it (no row = the default). Throws when the read fails. */
export async function loadRuleSettings(tenantId: string): Promise<Record<RuleKey, RuleSetting>> {
  const { data, error } = await createAdminClient()
    .from('clienteling_rules')
    .select('rule_key, is_enabled, offset_days, min_amount, enabled_at')
    .eq('tenant_id', tenantId)
  if (error) throw new Error(`clienteling rules: not read (${error.message})`)
  return effectiveRuleSettings(
    (data ?? []).map((r) => ({ ...r, min_amount: r.min_amount == null ? null : Number(r.min_amount) })),
  )
}

/** What Settings → Sales CRM shows; null when the rules could not be read (the page says so). */
export async function loadRulesView(tenantId: string): Promise<RulesView | null> {
  try {
    const settings = await loadRuleSettings(tenantId)
    const { data, error } = await createAdminClient()
      .from('comm_automations')
      .select('is_enabled')
      .eq('tenant_id', tenantId)
      .eq('kind', 'birthday_greeting')
      .maybeSingle()
    // An absent row means the automation's default (patches/0050).
    const on = data ? data.is_enabled : getAutomationDef('birthday_greeting')?.defaultEnabled === true
    return { settings, birthdayMessage: error ? 'unknown' : on ? 'on' : 'off' }
  } catch (e) {
    console.error('[clienteling auto] settings not read', message(e))
    return null
  }
}

// ── The facts ───────────────────────────────────────────────────────────────

/** Customers marked "Do not contact for sales". */
async function doNotContact(admin: Admin, tenantId: string): Promise<Set<string>> {
  const rows = await allRows<{ customer_id: string }>('clienteling_auto_no_followups', (lo, hi) =>
    admin
      .from('customer_preferences')
      .select('customer_id')
      .eq('tenant_id', tenantId)
      .eq('no_followups', true)
      .order('customer_id')
      .range(lo, hi),
  )
  return new Set(rows.map((r) => r.customer_id))
}

async function customerFacts(
  admin: Admin,
  tenantId: string,
  ids: Iterable<string>,
  dnc: ReadonlySet<string>,
): Promise<Map<string, CustomerFact>> {
  const out = new Map<string, CustomerFact>()
  for (const part of chunks([...new Set(ids)], 100)) {
    const { data, error } = await admin
      .from('customers')
      .select('id, salesperson_id, deleted_at, merged_into_id, is_banned')
      .eq('tenant_id', tenantId)
      .in('id', part)
    if (error) throw new Error(`clienteling auto customers: not read (${error.message})`)
    for (const c of data ?? []) out.set(c.id, { ...c, is_banned: c.is_banned === true, no_followups: dnc.has(c.id) })
  }
  return out
}

/** Read events from here on: the look-back plus the rule's days and a margin, never before the switch last went on. */
function since(store: Store, days: number, now: Date): string {
  const back = new Date(now.getTime() - (LOOKBACK_DAYS + days + 2) * DAY_MS).toISOString()
  return Date.parse(back) > Date.parse(store.on_since) ? back : store.on_since
}

/** Days back that cover every birthday follow-up of this year or next (60 days before at most, plus the look-back). */
const BIRTHDAY_HAD_DAYS = 450

/** `<customer id>:<year>` of the store's recent birthday follow-ups (any status), by the customer each is on now. */
async function birthdaysHad(admin: Admin, tenantId: string, now: Date): Promise<Set<string>> {
  const from = new Date(now.getTime() - BIRTHDAY_HAD_DAYS * DAY_MS).toISOString().slice(0, 10)
  const rows = await allRows<{ customer_id: string; occasion_key: string | null }>('clienteling_auto_birthdays_had', (lo, hi) =>
    admin
      .from('customer_followups')
      .select('customer_id, occasion_key')
      .eq('tenant_id', tenantId)
      .eq('rule_key', 'birthday')
      .gte('first_due_on', from)
      .order('id')
      .range(lo, hi),
  )
  const out = new Set<string>()
  for (const r of rows) {
    const year = /:(\d{4})$/.exec(r.occasion_key ?? '')
    if (year) out.add(`${r.customer_id}:${year[1]}`)
  }
  return out
}

async function loadFacts(
  admin: Admin,
  store: Store,
  rule: RuleKey,
  setting: RuleSetting,
  dnc: ReadonlySet<string>,
  now: Date,
): Promise<RuleFacts> {
  const t = store.id
  const from = since(store, setting.days ?? 0, now)
  switch (rule) {
    case 'birthday': {
      const had = await birthdaysHad(admin, t, now)
      const rows = await allRows<Omit<BirthdayFact, 'no_followups'>>('clienteling_auto_birthdays', (lo, hi) => {
        let q = admin
          .from('customers')
          .select('id, salesperson_id, deleted_at, merged_into_id, is_banned, date_of_birth')
          .eq('tenant_id', t)
          .is('deleted_at', null)
          .is('merged_into_id', null)
          .not('date_of_birth', 'is', null)
        // Narrowing only: planFollowups applies the same rule.
        if (FOLLOWUP_RULES.birthday.onlyWithSalesperson) q = q.not('salesperson_id', 'is', null)
        return q.order('id').range(lo, hi)
      })
      return { rule, customers: rows.map((c) => ({ ...c, is_banned: c.is_banned === true, no_followups: dnc.has(c.id) })), had }
    }
    case 'date': {
      const dates = await allRows<DateFact>('clienteling_auto_dates', (lo, hi) =>
        admin
          .from('customer_dates')
          .select('id, customer_id, kind, label, month, day')
          .eq('tenant_id', t)
          .is('deleted_at', null)
          .order('id')
          .range(lo, hi),
      )
      return { rule, dates, customers: await customerFacts(admin, t, dates.map((d) => d.customer_id), dnc) }
    }
    case 'sale_thanks': {
      const sales = await allRows<SaleFact>('clienteling_auto_sales', (lo, hi) =>
        admin
          .from('sales')
          .select('id, customer_id, sale_number, sale_kind, status, legacy_ref, completed_at, total, returned_total, deleted_at, voided_at')
          .eq('tenant_id', t)
          .eq('sale_kind', 'retail')
          .not('customer_id', 'is', null)
          .is('legacy_ref', null)
          .gte('completed_at', from)
          .order('id')
          .range(lo, hi),
      )
      const clean = sales.map((s) => ({ ...s, total: Number(s.total), returned_total: Number(s.returned_total ?? 0) }))
      return {
        rule,
        sales: clean,
        customers: await customerFacts(admin, t, clean.flatMap((s) => (s.customer_id ? [s.customer_id] : [])), dnc),
      }
    }
    case 'quote_no_answer': {
      const quotes = await allRows<QuoteFact>('clienteling_auto_quotes', (lo, hi) =>
        admin
          .from('custom_quotes')
          .select('id, customer_id, quote_number, status, sent_at, deleted_at, voided_at')
          .eq('tenant_id', t)
          .eq('status', 'sent')
          .gte('sent_at', from)
          .order('id')
          .range(lo, hi),
      )
      return { rule, quotes, customers: await customerFacts(admin, t, quotes.map((q) => q.customer_id), dnc) }
    }
    case 'layaway_paid': {
      const layaways = await allRows<LayawayFact>('clienteling_auto_layaways', (lo, hi) =>
        admin
          .from('layaways')
          .select('id, customer_id, layaway_number, status, completed_at, deleted_at')
          .eq('tenant_id', t)
          .eq('status', 'completed')
          .gte('completed_at', from)
          .order('id')
          .range(lo, hi),
      )
      return { rule, layaways, customers: await customerFacts(admin, t, layaways.map((l) => l.customer_id), dnc) }
    }
    case 'wishlist': {
      const wishes = await allRows<WishFact>('clienteling_auto_wishes', (lo, hi) =>
        admin
          .from('customer_wishlist_items')
          .select('id, customer_id, description, item_key, price_when_added, stock_when_added, removed_at, fulfilled_at')
          .eq('tenant_id', t)
          .is('removed_at', null)
          .is('fulfilled_at', null)
          .not('item_key', 'is', null)
          .order('id')
          .range(lo, hi),
      )
      const keys = [...new Set(wishes.flatMap((w) => (w.item_key ? [w.item_key] : [])))]
      const [pieces, prior, customers] = await Promise.all([
        keys.length > 0 ? piecesOf(t, keys) : Promise.resolve([]),
        allRows<{ occasion_key: string; rule_vars: unknown }>('clienteling_auto_prior_wishes', (lo, hi) =>
          admin
            .from('customer_followups')
            .select('occasion_key, rule_vars')
            .eq('tenant_id', t)
            .eq('rule_key', 'wishlist')
            .order('id')
            .range(lo, hi),
        ),
        customerFacts(admin, t, wishes.map((w) => w.customer_id), dnc),
      ])
      return {
        rule,
        wishes: wishes.map((w) => ({
          ...w,
          price_when_added: w.price_when_added == null ? null : Number(w.price_when_added),
          stock_when_added: w.stock_when_added ?? [],
        })),
        pieces,
        prior: prior.map((p) => ({ occasion_key: p.occasion_key, rule_vars: ruleVarsOf(p.rule_vars) })),
        customers,
      }
    }
    case 'website_heart': {
      // Hearts saved since the window opened (the planner keeps those inside it).
      const hearts = await allRows<HeartFact>('clienteling_auto_hearts', (lo, hi) =>
        admin
          .from('customer_wishlist_items')
          .select('id, customer_id, description, source, created_at, removed_at, fulfilled_at')
          .eq('tenant_id', t)
          .in('source', ['website', 'store'])
          .is('removed_at', null)
          .is('fulfilled_at', null)
          .gte('created_at', from)
          .order('id')
          .range(lo, hi),
      )
      return { rule, hearts, customers: await customerFacts(admin, t, hearts.map((h) => h.customer_id), dnc) }
    }
    case 'opportunity_stalled': {
      const opps = await allRows<Omit<OppFact, 'activity' | 'has_open_followup'>>('clienteling_auto_opps', (lo, hi) =>
        admin
          .from('customer_opportunities')
          .select('id, customer_id, title, owner_id, created_at')
          .eq('tenant_id', t)
          .is('closed_at', null)
          .order('id')
          .range(lo, hi),
      )
      const open = new Set<string>()
      const moments = new Map<string, string[]>()
      const note = (map: Map<string, string[]>, key: string, at: string | null) => {
        if (!at) return
        const list = map.get(key)
        if (list) list.push(at)
        else map.set(key, [at])
      }
      for (const part of chunks(opps.map((o) => o.id), 100)) {
        const [openRows, closedRows, events] = await Promise.all([
          allRows<{ opportunity_id: string | null }>('clienteling_auto_opp_open', (lo, hi) =>
            admin
              .from('customer_followups')
              .select('opportunity_id')
              .eq('tenant_id', t)
              .eq('status', 'open')
              .in('opportunity_id', part)
              .order('id')
              .range(lo, hi),
          ),
          allRows<{ opportunity_id: string | null; closed_at: string | null }>('clienteling_auto_opp_closed', (lo, hi) =>
            admin
              .from('customer_followups')
              .select('opportunity_id, closed_at')
              .eq('tenant_id', t)
              .neq('status', 'open')
              .in('opportunity_id', part)
              .order('id')
              .range(lo, hi),
          ),
          allRows<{ opportunity_id: string; created_at: string }>('clienteling_auto_opp_events', (lo, hi) =>
            admin
              .from('customer_opportunity_events')
              .select('opportunity_id, created_at')
              .eq('tenant_id', t)
              .in('opportunity_id', part)
              .order('id')
              .range(lo, hi),
          ),
        ])
        for (const r of openRows) if (r.opportunity_id) open.add(r.opportunity_id)
        for (const r of closedRows) if (r.opportunity_id) note(moments, r.opportunity_id, r.closed_at)
        for (const r of events) note(moments, r.opportunity_id, r.created_at)
      }
      const customerIds = [...new Set(opps.map((o) => o.customer_id))]
      const touched = new Map<string, string[]>()
      for (const part of chunks(customerIds, 100)) {
        const rows = await allRows<{ customer_id: string; created_at: string }>('clienteling_auto_opp_touches', (lo, hi) =>
          admin
            .from('customer_touches')
            .select('customer_id, created_at')
            .eq('tenant_id', t)
            .is('deleted_at', null)
            .in('customer_id', part)
            .order('id')
            .range(lo, hi),
        )
        for (const r of rows) note(touched, r.customer_id, r.created_at)
      }
      const opportunities: OppFact[] = opps.map((o) => ({
        ...o,
        activity: [...(moments.get(o.id) ?? []), ...(touched.get(o.customer_id) ?? [])],
        has_open_followup: open.has(o.id),
      }))
      return { rule, opportunities, customers: await customerFacts(admin, t, customerIds, dnc) }
    }
  }
}

// ── Writing ─────────────────────────────────────────────────────────────────

const WORDS = { titles: en.clienteling.auto.titles, dayMonth: en.clienteling.auto.dayMonth, dateKinds: en.clienteling.dates.kinds }

/** The English title kept on the row; every screen draws it from rule_vars in the reader's language. */
function titleOf(r: PlannedFollowup): string {
  return (autoTitle(r.rule_key, r.rule_vars, WORDS, en.clienteling.months) ?? r.rule_key).slice(0, 120)
}

async function createFollowups(admin: Admin, tenantId: string, rows: ReadonlyArray<PlannedFollowup>): Promise<number> {
  let made = 0
  for (const part of chunks([...rows], WRITE_BATCH)) {
    const payload = part.map((r) => ({ ...r, title: titleOf(r) }))
    const { data, error } = await admin.rpc('clienteling_followups_auto_create', {
      p_tenant: tenantId,
      p_rows: payload as unknown as Json,
    })
    if (error) throw new Error(`clienteling_followups_auto_create: ${error.message}`)
    made += Number(data ?? 0)
  }
  return made
}

// ── The run ─────────────────────────────────────────────────────────────────

async function runStore(admin: Admin, store: Store, now: Date): Promise<StoreRun> {
  const run: StoreRun = { tenantId: store.id, created: {}, failed: [] }
  let settings: Record<RuleKey, RuleSetting>
  let dnc: Set<string>
  let activeStaff: Set<string>
  try {
    const [s, d, staff] = await Promise.all([loadRuleSettings(store.id), doNotContact(admin, store.id), loadStaffOptions(store.id)])
    settings = s
    dnc = d
    activeStaff = new Set(staff.map((x) => x.id))
  } catch (e) {
    run.failed.push({ rule: 'store', error: message(e) })
    return run
  }
  const today = todayInTimezone(store.timezone, now)
  for (const rule of RULE_KEYS) {
    const setting = settings[rule]
    if (!setting.enabled) continue
    try {
      const facts = await loadFacts(admin, store, rule, setting, dnc, now)
      const rows = planFollowups(
        { today, timezone: store.timezone, enabledAt: store.on_since, activeStaff, setting },
        facts,
      )
      run.created[rule] = rows.length > 0 ? await createFollowups(admin, store.id, rows) : 0
    } catch (e) {
      run.failed.push({ rule, error: message(e) })
    }
  }
  return run
}

/** Every store with the Sales CRM on, one after the other. Throws only when the list of stores cannot be read. */
export async function runAutoFollowups(now: Date = new Date()): Promise<AutoRun> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('tenants')
    .select('id, timezone, clienteling_on_since')
    .eq('has_clienteling', true)
    .eq('is_active', true)
    .is('deleted_at', null)
    .order('id')
  if (error) throw new Error(`clienteling auto: the stores were not read (${error.message})`)
  const stores: StoreRun[] = []
  for (const s of data ?? []) {
    if (!s.clienteling_on_since) {
      // The 0252 trigger stamps it each time the switch goes on; a store without it is reported, never planned.
      stores.push({ tenantId: s.id, created: {}, failed: [{ rule: 'store', error: 'clienteling_on_since is empty' }] })
      continue
    }
    if (!validTimezone(s.timezone)) {
      // Never plan a store's days in UTC by accident (rule 18).
      stores.push({ tenantId: s.id, created: {}, failed: [{ rule: 'store', error: `the store's timezone is not usable (${s.timezone ?? 'empty'})` }] })
      continue
    }
    stores.push(await runStore(admin, { id: s.id, timezone: s.timezone, on_since: s.clienteling_on_since }, now))
  }
  for (const s of stores) for (const f of s.failed) console.error('[clienteling auto]', s.tenantId, f.rule, f.error)
  return { stores, failures: stores.reduce((n, s) => n + s.failed.length, 0) }
}
