import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { createAdminClient } from '@/lib/supabase/admin'
import { allRows, chunks } from '@/lib/reports/all-rows'
import { loadStaffOptions, namesOf, type StaffOption } from './server'
import { shopToday } from './followups-server'
import { CLOSED_LIST_MAX, needsNextStep, type OppKind, type OppSource, type OppStage } from './opportunities'

/**
 * Opportunity reads (patches/0247; CLAUDE.md rule 68). customer_opportunities
 * has RLS on and NO policy: every function here uses the service role and is
 * called ONLY after the caller checked 'clienteling.use' and that the store
 * has the CRM on. Every query filters tenant_id. A failed read throws —
 * never "no opportunities". `loadOpportunityLinks` is the exception to the
 * service role: it reads sales, layaways and quotes with the PERSON's own
 * client, so it never lists what their sign-in could not open.
 */

export type OpportunityView = {
  id: string
  customer_id: string
  customer_name: string
  title: string
  kind: OppKind
  stage: OppStage
  estimated_value: number | null
  /** The shop's day, YYYY-MM-DD. */
  expected_on: string | null
  owner_id: string | null
  owner_name: string | null
  source: OppSource
  /** Opened by a heart on the website / online store (patches/0282). */
  from_heart: boolean
  lost_reason: string | null
  closed_at: string | null
  created_at: string
  /** The day of the earliest open follow-up about it, or null. */
  next_followup_on: string | null
}

type Raw = {
  id: string
  customer_id: string
  title: string
  kind: string
  stage: string
  estimated_value: number | null
  expected_on: string | null
  owner_id: string | null
  source: string
  lost_reason: string | null
  closed_at: string | null
  created_at: string
  wish_id: string | null
}

const COLS = 'id, customer_id, title, kind, stage, estimated_value, expected_on, owner_id, source, lost_reason, closed_at, created_at, wish_id'

/** The earliest open follow-up day per opportunity. */
async function nextFollowups(tenantId: string, ids: ReadonlyArray<string>): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (ids.length === 0) return out
  const admin = createAdminClient()
  for (const part of chunks([...ids], 100)) {
    // Paged: 100 opportunities may have more than 1,000 open follow-ups between them.
    const data = await allRows<{ opportunity_id: string | null; due_on: string }>('clienteling_opportunity_followups', (lo, hi) =>
      admin
        .from('customer_followups')
        .select('opportunity_id, due_on')
        .eq('tenant_id', tenantId)
        .eq('status', 'open')
        .in('opportunity_id', part)
        .order('due_on')
        .order('id')
        .range(lo, hi),
    )
    for (const f of data) {
      if (!f.opportunity_id) continue
      const had = out.get(f.opportunity_id)
      if (!had || f.due_on < had) out.set(f.opportunity_id, f.due_on)
    }
  }
  return out
}

/** Adds the customer's name, the owner's name and the next follow-up day. */
async function withPeople(tenantId: string, rows: ReadonlyArray<Raw>): Promise<OpportunityView[]> {
  if (rows.length === 0) return []
  const admin = createAdminClient()
  const customers = new Map<string, string>()
  for (const part of chunks([...new Set(rows.map((r) => r.customer_id))], 100)) {
    const { data, error } = await admin.from('customers').select('id, first_name, last_name').eq('tenant_id', tenantId).in('id', part)
    if (error) throw new Error(`clienteling opportunities: customers not read (${error.message})`)
    for (const c of data ?? []) customers.set(c.id, [c.first_name, c.last_name].filter(Boolean).join(' ') || '—')
  }
  const [names, next] = await Promise.all([
    namesOf([...new Set(rows.map((r) => r.owner_id).filter((x): x is string => !!x))]),
    nextFollowups(tenantId, rows.filter((r) => r.closed_at === null).map((r) => r.id)),
  ])
  return rows.map((r) => ({
    id: r.id,
    customer_id: r.customer_id,
    customer_name: customers.get(r.customer_id) ?? '—',
    title: r.title,
    kind: r.kind as OppKind,
    stage: r.stage as OppStage,
    estimated_value: r.estimated_value == null ? null : Number(r.estimated_value),
    expected_on: r.expected_on,
    owner_id: r.owner_id,
    owner_name: r.owner_id ? names.get(r.owner_id) ?? '—' : null,
    source: r.source as OppSource,
    from_heart: r.wish_id != null,
    lost_reason: r.lost_reason,
    closed_at: r.closed_at,
    created_at: r.created_at,
    next_followup_on: next.get(r.id) ?? null,
  }))
}

async function openOpportunities(tenantId: string): Promise<Raw[]> {
  return allRows<Raw>('clienteling_opportunities', (lo, hi) =>
    createAdminClient()
      .from('customer_opportunities')
      .select(COLS)
      .eq('tenant_id', tenantId)
      .is('closed_at', null)
      .order('created_at')
      .order('id')
      .range(lo, hi),
  )
}

export type CustomerOpportunities = { today: string; open: OpportunityView[]; recent: OpportunityView[]; staff: StaffOption[] }

/** One customer's opportunities: every open one (anyone's) and the last ten won or lost. */
export async function loadCustomerOpportunities(tenantId: string, customerId: string): Promise<CustomerOpportunities> {
  const admin = createAdminClient()
  const [today, staff, open, recent] = await Promise.all([
    shopToday(tenantId),
    loadStaffOptions(tenantId),
    admin.from('customer_opportunities').select(COLS).eq('tenant_id', tenantId).eq('customer_id', customerId).is('closed_at', null).order('created_at').order('id'),
    admin.from('customer_opportunities').select(COLS).eq('tenant_id', tenantId).eq('customer_id', customerId).not('closed_at', 'is', null).order('closed_at', { ascending: false }).limit(10),
  ])
  if (open.error || recent.error) throw new Error(`clienteling opportunities: not read (${(open.error ?? recent.error)!.message})`)
  const [openRows, recentRows] = await Promise.all([
    withPeople(tenantId, (open.data ?? []) as Raw[]),
    withPeople(tenantId, (recent.data ?? []) as Raw[]),
  ])
  return { today, staff, open: openRows, recent: recentRows }
}

export type Pipeline = { today: string; open: OpportunityView[]; staff: StaffOption[] }

/** Every open opportunity of the store. The page filters to "mine" with the pure pipelineFilter. */
export async function loadPipeline(tenantId: string): Promise<Pipeline> {
  const [today, staff, open] = await Promise.all([shopToday(tenantId), loadStaffOptions(tenantId), openOpportunities(tenantId)])
  return { today, staff, open: await withPeople(tenantId, open) }
}

/** The latest won or lost opportunities (CLOSED_LIST_MAX of them). `onlyOwner` = a person's own (someone without 'clienteling.manage'). */
export async function loadClosedOpportunities(
  tenantId: string,
  stage: 'won' | 'lost',
  onlyOwner: string | null,
  /** One kind (already checked against OPP_KINDS), or '' for every kind. Filtered BEFORE the limit. */
  kind: string,
): Promise<OpportunityView[]> {
  let q = createAdminClient().from('customer_opportunities').select(COLS).eq('tenant_id', tenantId).eq('stage', stage)
  if (onlyOwner !== null) q = q.eq('owner_id', onlyOwner)
  if (kind !== '') q = q.eq('kind', kind)
  const { data, error } = await q.order('closed_at', { ascending: false }).order('id').limit(CLOSED_LIST_MAX)
  if (error) throw new Error(`clienteling opportunities: closed not read (${error.message})`)
  return withPeople(tenantId, (data ?? []) as Raw[])
}

/** My day: this person's open opportunities with no open follow-up about them. */
export async function loadNeedsNextStep(tenantId: string, userId: string): Promise<OpportunityView[]> {
  const mine = await allRows<Raw>('clienteling_my_opportunities', (lo, hi) =>
    createAdminClient()
      .from('customer_opportunities')
      .select(COLS)
      .eq('tenant_id', tenantId)
      .eq('owner_id', userId)
      .is('closed_at', null)
      .order('created_at')
      .order('id')
      .range(lo, hi),
  )
  if (mine.length === 0) return []
  const next = await nextFollowups(tenantId, mine.map((r) => r.id))
  return withPeople(tenantId, needsNextStep(mine, new Set(next.keys()), userId))
}

/** For the Sales team page: the stage, owner and value of every open opportunity. */
export async function openOpportunityFacts(
  tenantId: string,
): Promise<{ stage: string; owner_id: string | null; estimated_value: number | null }[]> {
  const rows = await openOpportunities(tenantId)
  return rows.map((r) => ({ stage: r.stage, owner_id: r.owner_id, estimated_value: r.estimated_value == null ? null : Number(r.estimated_value) }))
}

export type LinkChoice = { id: string; number: string; amount: number | null }
export type OpportunityLinks = { sales: LinkChoice[]; layaways: LinkChoice[]; quotes: LinkChoice[] }

/**
 * What an opportunity can be tied to: this customer's latest sales, layaways
 * and custom quotes. Read with the PERSON's own client (RLS as on the
 * screens) and only for the modules the store has — custom quotes go with
 * the repair module, as on the timeline. Throws on a failed read.
 */
export async function loadOpportunityLinks(a: {
  supabase: SupabaseClient<Database>
  tenantId: string
  customerId: string
  modules: { repair: boolean; retail: boolean }
}): Promise<OpportunityLinks> {
  const { supabase, tenantId: t, customerId: c } = a
  const out: OpportunityLinks = { sales: [], layaways: [], quotes: [] }
  const num = (v: unknown): number | null => (v == null ? null : Number(v))
  if (a.modules.retail) {
    const [sales, layaways] = await Promise.all([
      supabase
        .from('sales')
        .select('id, sale_number, total')
        .eq('tenant_id', t)
        .eq('customer_id', c)
        .is('deleted_at', null)
        .not('completed_at', 'is', null)
        .is('voided_at', null)
        // A cancelled layaway's sale is 'voided' with voided_at EMPTY (rule 47);
        // the database refuses it too (patches/0250).
        .neq('status', 'voided')
        .order('completed_at', { ascending: false })
        .order('id')
        .limit(10),
      supabase
        .from('layaways')
        .select('id, layaway_number, total_due')
        .eq('tenant_id', t)
        .eq('customer_id', c)
        .is('deleted_at', null)
        .is('cancelled_at', null)
        .order('created_at', { ascending: false })
        .order('id')
        .limit(10),
    ])
    if (sales.error || layaways.error) throw new Error(`clienteling links: not read (${(sales.error ?? layaways.error)!.message})`)
    out.sales = (sales.data ?? []).map((r) => ({ id: r.id, number: String(r.sale_number ?? ''), amount: num(r.total) }))
    out.layaways = (layaways.data ?? []).map((r) => ({ id: r.id, number: String(r.layaway_number ?? ''), amount: num(r.total_due) }))
  }
  if (a.modules.repair) {
    const quotes = await supabase
      .from('custom_quotes')
      .select('id, quote_number, price_total')
      .eq('tenant_id', t)
      .eq('customer_id', c)
      .is('deleted_at', null)
      .is('voided_at', null)
      .order('created_at', { ascending: false })
      .order('id')
      .limit(10)
    if (quotes.error) throw new Error(`clienteling links: quotes not read (${quotes.error.message})`)
    out.quotes = (quotes.data ?? []).map((r) => ({ id: r.id, number: String(r.quote_number ?? ''), amount: num(r.price_total) }))
  }
  return out
}
