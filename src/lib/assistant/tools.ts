import 'server-only'

import type Anthropic from '@anthropic-ai/sdk'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import type { Database } from '@/types/database'
import type { PermissionKey } from '@/lib/permissions/catalog'
import { globalSearchAction } from '@/lib/search/global-search'
import { saleHref } from '@/lib/pos/sale-href'
import { loadTenantRules } from '@/lib/jurisdictions/load'
import { chargeModelOf, todayInTimezone } from '@/lib/jurisdictions/rules'
import { payoffFromLoan, toMoney, type LoanMoneyEvent } from '@/lib/pawn/math'
import { bringCurrent } from '@/lib/pawn/bring-current'
import { formatMoney } from '@/lib/format/money'
import { assistantTicketOf, assistantTicketsToday, createTicket } from '@/lib/help/tickets-server'
import { ticketRef } from '@/lib/help/tickets'
import type { Guide, GuideModule } from './guides'

/**
 * What the assistant can DO besides talk (CLAUDE.md rule 67): read a guide,
 * say it could not answer, and look up this store's own records.
 *
 * Every lookup is READ-ONLY, filtered to the active store (rule 8) and run
 * with the PERSON'S OWN client, so RLS applies exactly as on the screens:
 * the assistant never sees more than the person could open themselves. A
 * lookup is offered only when the store has the module (rule 16) and the
 * person holds the permission its screen asks for (rule 56). Nothing here
 * writes to a store's books, and no tool ever will without its own rule.
 *
 * read_screen (Eddy, 2026-12-19) gives the model what is on the person's own
 * screen, as the browser read it for THIS question (screen.ts) — nothing is
 * fetched. report_problem is the ONE tool that writes, and what it writes is
 * a problem report to Sol (support_tickets, rule 65) on the person's behalf:
 * only for someone who may send reports, only after the screen was read,
 * once per chat and a few a day.
 */

export type ToolRun = {
  supabase: SupabaseClient<Database>
  tenantId: string
  modules: Record<GuideModule, boolean>
  can: (key: PermissionKey) => boolean
  /** The guides this person may read, already in their language. */
  guides: ReadonlyArray<Guide>
  /** Filled by the tools as they run; saved with the answer. */
  guidesRead: Set<string>
  gap: { missing: string } | null
  /** Who is asking, and from where — for a report filed on their behalf. */
  userId: string
  tenantRole: string
  conversationId: string
  pagePath: string
  userAgent: string | null
  /** Their screen as the browser read it for this question; null = not sent. */
  screen: string | null
  /** read_screen ran in this answer. */
  screenRead: boolean
  /** The report this answer filed (the chat shows it as a card). */
  ticket: { id: string; ref: number } | null
}

/** Reports the assistant may file for one person in 24 hours. */
export const ASSISTANT_REPORTS_PER_DAY = 3

export type AssistantTool = {
  schema: Anthropic.Tool
  /** Offered to this person at this store? */
  gate: (run: Pick<ToolRun, 'modules' | 'can'>) => boolean
  execute: (input: unknown, run: ToolRun) => Promise<string>
}

const idInput = z.object({ id: z.uuid() })
const json = (v: unknown) => JSON.stringify(v)
const OPEN_LOAN = ['active', 'extended', 'partial_paid']
const person = (c: { first_name: string | null; last_name: string | null } | null) =>
  c ? [c.first_name, c.last_name].filter(Boolean).join(' ') || null : null
const money = (v: number | string | null | undefined) => (v == null ? null : formatMoney(Number(v)))

const readGuides: AssistantTool = {
  schema: {
    name: 'read_guides',
    description:
      'Read the full text of one to three user guides from the guide index. Call this before explaining how to do anything in the program; choose the guides whose index line covers the question. Returns each guide\'s text, or "not_available" for a slug that is not in the index.',
    input_schema: {
      type: 'object',
      properties: {
        slugs: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          maxItems: 3,
          description: 'Guide slugs exactly as written in the guide index, most relevant first.',
        },
      },
      required: ['slugs'],
      additionalProperties: false,
    },
  },
  gate: () => true,
  async execute(input, run) {
    const parsed = z.object({ slugs: z.array(z.string().max(80)).min(1).max(3) }).safeParse(input)
    if (!parsed.success) return json({ error: 'bad_input' })
    return parsed.data.slugs
      .map((slug) => {
        const g = run.guides.find((x) => x.slug === slug.trim())
        if (!g) return `## ${slug}\nnot_available`
        run.guidesRead.add(g.slug)
        return `## ${g.title} (${g.slug})\n${g.body}`
      })
      .join('\n\n---\n\n')
  },
}

const noteGap: AssistantTool = {
  schema: {
    name: 'note_gap',
    description:
      'Record that the guides did not cover what the person asked, so the people who run the program can add it. Call it whenever you have to tell the person you do not have the answer. It returns nothing useful; still answer the person afterwards.',
    input_schema: {
      type: 'object',
      properties: {
        missing: {
          type: 'string',
          description: 'One sentence in English: what the person wanted to know that the guides do not say.',
        },
      },
      required: ['missing'],
      additionalProperties: false,
    },
  },
  gate: () => true,
  async execute(input, run) {
    const parsed = z.object({ missing: z.string().trim().min(1).max(500) }).safeParse(input)
    run.gap = { missing: parsed.success ? parsed.data.missing : 'not stated' }
    return json({ noted: true })
  },
}

const readScreen: AssistantTool = {
  schema: {
    name: 'read_screen',
    description:
      'See what is on the person\'s screen right now: the page, the messages it is showing, every field with what is in it and whether it is required, empty, locked or not accepted, every button and whether it is greyed out, and the page\'s own words. Call it BEFORE answering whenever the person says something does not work, will not save, a button does nothing or is grey, something is missing, or asks what is wrong or why they cannot do something. Returns the reading as text, or "no_screen" when the page could not be read (then ask the person what the page shows).',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  gate: () => true,
  async execute(_input, run) {
    if (!run.screen) return json({ error: 'no_screen' })
    run.screenRead = true
    return run.screen
  },
}

const reportInput = z.object({
  subject: z.string().trim().min(3).max(150),
  what_they_asked: z.string().trim().min(3).max(1500),
  what_you_checked: z.string().trim().min(3).max(1500),
})

const reportProblem: AssistantTool = {
  schema: {
    name: 'report_problem',
    description:
      'Send a problem report to the people who run the program, on this person\'s behalf, with what was on their screen attached. Use it ONLY when the person says something on their screen does not work, you have read the screen with read_screen and the guide for that page, and you still cannot tell them what to do. Never for a how-to question, a missing guide (that is note_gap), or a request for a new feature. Returns the report\'s number and its page; tell the person the number and that the answer will come under Help & updates. One report per chat: a second call returns the first one.',
    input_schema: {
      type: 'object',
      properties: {
        subject: { type: 'string', description: 'One line in English: the page and what does not work, e.g. "New repair ticket: Open ticket stays grey with a customer and an item".' },
        what_they_asked: { type: 'string', description: 'What the person is trying to do and what happens instead. Quote their own words.' },
        what_you_checked: { type: 'string', description: 'In English: what you saw on the screen and in the guide, and why none of it explains the problem.' },
      },
      required: ['subject', 'what_they_asked', 'what_you_checked'],
      additionalProperties: false,
    },
  },
  gate: (r) => r.can('help.report_problem'),
  async execute(input, run) {
    const parsed = reportInput.safeParse(input)
    if (!parsed.success) return json({ error: 'bad_input' })
    // A report without the screen is a guess sent to a person: look first.
    if (run.screen && !run.screenRead) return json({ filed: false, error: 'read_screen_first' })
    const answer = (t: { id: string; ref: number }, already: boolean) => {
      run.ticket = t
      return json({ filed: true, already_sent_from_this_chat: already, report_number: ticketRef(t.ref), page: `/help/tickets/${t.id}` })
    }
    const before = await assistantTicketOf(run.conversationId)
    if (before) return answer(before, true)
    const today = await assistantTicketsToday(run.userId)
    // Not counted = not sent: the person can still send it themselves.
    if (today === null || today >= ASSISTANT_REPORTS_PER_DAY) {
      return json({ filed: false, error: today === null ? 'unavailable' : 'daily_limit', tell_them: 'Use "Report a problem" at the bottom of this panel to send it themselves.' })
    }
    const v = parsed.data
    const made = await createTicket({
      tenantId: run.tenantId,
      userId: run.userId,
      reporterRole: run.tenantRole,
      category: 'bug',
      severity: 'normal',
      subject: v.subject,
      description: `Sent by the assistant for this person.\n\nWhat they asked:\n${v.what_they_asked}\n\nWhat the assistant checked:\n${v.what_you_checked}`,
      pageUrl: run.pagePath,
      appVersion: process.env.NEXT_PUBLIC_APP_VERSION ?? null,
      userAgent: run.userAgent,
      assistant: { conversationId: run.conversationId, screenText: run.screen },
    })
    if (made) return answer(made, false)
    // Two answers of one chat at once: the other one filed it.
    const raced = await assistantTicketOf(run.conversationId)
    return raced ? answer(raced, true) : json({ filed: false, error: 'unavailable', tell_them: 'Use "Report a problem" at the bottom of this panel to send it themselves.' })
  },
}

const searchRecords: AssistantTool = {
  schema: {
    name: 'search_records',
    description:
      'Search this store\'s records the way the search box at the top of the screen does: customers (name, phone, email, ID number), pawn tickets (ticket number or customer), repair tickets (ticket number, envelope number, title or customer), sales and layaways (sale number, envelope number or customer) and inventory (SKU, description, brand, metal…). Returns up to 8 newest matches per area, each with the address of its page. Use it when the person asks about a specific record; then use a detail lookup for amounts and dates.',
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'What to search for: a number, a name, a phone, or item words. At least 2 characters.' },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  gate: () => true,
  async execute(input) {
    const parsed = z.object({ query: z.string().trim().min(2).max(80) }).safeParse(input)
    if (!parsed.success) return json({ error: 'bad_input' })
    // The header search itself: same guard, same store, same RLS.
    const r = await globalSearchAction(parsed.data.query)
    if (!r) return json({ error: 'search_unavailable' })
    return json({
      customers: r.customers.rows.map((c) => ({ name: c.name, phone: c.phone, email: c.email, page: `/customers/${c.id}` })),
      more_customers: r.customers.more,
      pawn_tickets:
        r.pawns?.rows.map((p) => ({
          id: p.id,
          ticket_number: p.ticket_number,
          customer: p.customer,
          principal: money(p.principal),
          status: p.status,
          page: `/pawn/${p.id}`,
        })) ?? 'this store has no pawn module',
      repair_tickets:
        r.repairs?.rows.map((t) => ({
          id: t.id,
          ticket_number: t.ticket_number,
          envelope_number: t.envelope,
          customer: t.customer,
          title: t.title,
          status: t.status,
          page: `/repair/${t.id}`,
        })) ?? 'this store has no repair module',
      sales_and_layaways:
        r.pos?.rows.map((s) => ({
          sale_number: s.sale_number,
          is_layaway: !!s.layaway_id,
          layaway_id: s.layaway_id,
          envelope_number: s.envelope,
          customer: s.customer,
          total: money(s.total),
          status: s.status,
          page: saleHref(s),
        })) ?? 'this store has no sales module',
      inventory: r.inventory.rows.map((i) => ({
        sku: i.sku,
        description: i.description,
        status: i.status,
        price: money(i.list_price),
        page: `/inventory/${i.id}`,
      })),
      more_inventory: r.inventory.more,
    })
  },
}

const pawnTicket: AssistantTool = {
  schema: {
    name: 'pawn_ticket',
    description:
      'Details of ONE pawn ticket by its id (from search_records, or from the page address /pawn/<id>): status, customer, dates, the items, and for an open ticket what it costs to pick up today and what brings it up to date. The amounts are figured the same way as on the ticket page.',
    input_schema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'The ticket\'s id (a UUID), not its ticket number.' } },
      required: ['id'],
      additionalProperties: false,
    },
  },
  gate: (r) => r.modules.pawn && r.can('pawn.tickets'),
  async execute(input, run) {
    const parsed = idInput.safeParse(input)
    if (!parsed.success) return json({ error: 'bad_input', hint: 'pass the id from search_records' })
    const { supabase, tenantId } = run
    const { data: loan, error } = await supabase
      .from('loans')
      .select(
        'id, ticket_number, status, principal, interest_rate_monthly, min_monthly_charge, issue_date, due_date, legacy_ref, customer:customers(first_name, last_name, phone)',
      )
      .eq('tenant_id', tenantId)
      .eq('id', parsed.data.id)
      .is('deleted_at', null)
      .maybeSingle()
    if (error) return json({ error: 'lookup_failed' })
    if (!loan) return json({ found: false })

    const [{ data: items }, { data: rows, error: evError }] = await Promise.all([
      supabase
        .from('loan_collateral_items')
        .select('description')
        .eq('tenant_id', tenantId)
        .eq('loan_id', loan.id)
        .is('deleted_at', null)
        .limit(20),
      supabase
        .from('loan_events')
        .select('id, reverses_event_id, principal_paid, interest_paid, fees_paid, interest_waived, occurred_at')
        .eq('tenant_id', tenantId)
        .eq('loan_id', loan.id)
        .order('occurred_at', { ascending: true }),
    ])

    const base = {
      found: true,
      ticket_number: loan.ticket_number,
      status: loan.status,
      customer: person(loan.customer),
      customer_phone: loan.customer?.phone ?? null,
      amount_loaned: money(loan.principal),
      pawn_date: loan.issue_date,
      due_date: loan.due_date,
      items: (items ?? []).map((i) => i.description),
      came_from_the_old_system: !!loan.legacy_ref,
      page: `/pawn/${loan.id}`,
    }
    if (!OPEN_LOAN.includes(loan.status)) return json(base)
    // A payoff from half the payments would be a wrong number: none is given.
    if (evError) return json({ ...base, amounts: 'could not be figured right now; open the ticket' })

    try {
      const rules = await loadTenantRules(supabase, tenantId)
      const today = todayInTimezone(rules.timezone)
      const charge = chargeModelOf(rules)
      const events: LoanMoneyEvent[] = (rows ?? []).map((e) => ({
        id: e.id,
        reverses_event_id: e.reverses_event_id,
        principal_paid: Number(e.principal_paid ?? 0),
        interest_paid: Number(e.interest_paid ?? 0),
        fees_paid: Number(e.fees_paid ?? 0),
        interest_waived: Number(e.interest_waived ?? 0),
        occurred_at: e.occurred_at,
      }))
      const minCharge = loan.min_monthly_charge == null ? null : toMoney(loan.min_monthly_charge)
      const payoff = payoffFromLoan(
        {
          principal: toMoney(loan.principal),
          interest_rate_monthly: toMoney(loan.interest_rate_monthly),
          issue_date: loan.issue_date,
          min_monthly_charge: minCharge,
        },
        events,
        today,
        charge,
      )
      const current = bringCurrent(
        {
          principal: toMoney(loan.principal),
          monthlyRate: toMoney(loan.interest_rate_monthly),
          minMonthlyCharge: minCharge,
          issueDate: loan.issue_date,
          dueDate: loan.due_date,
          events,
          charge,
        },
        today,
      )
      return json({
        ...base,
        as_of: today,
        past_due: loan.due_date < today,
        to_pick_up_today: money(payoff.payoff),
        still_owed_on_the_loan: money(payoff.principalOutstanding),
        interest_owed_today: money(payoff.interestOutstanding),
        to_bring_it_up_to_date: { amount: money(current.amount), months: current.months },
      })
    } catch {
      return json({ ...base, amounts: 'could not be figured right now; open the ticket' })
    }
  },
}

const layaway: AssistantTool = {
  schema: {
    name: 'layaway',
    description:
      'Details of ONE layaway by its id (the layaway_id from search_records, or from the page address /pos/layaways/<id>): status, customer, total, what is paid, the balance, the dates and the items.',
    input_schema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'The layaway\'s id (a UUID).' } },
      required: ['id'],
      additionalProperties: false,
    },
  },
  gate: (r) => r.modules.retail && r.can('pos.sell'),
  async execute(input, run) {
    const parsed = idInput.safeParse(input)
    if (!parsed.success) return json({ error: 'bad_input', hint: 'pass the layaway_id from search_records' })
    const { supabase, tenantId } = run
    const { data: l, error } = await supabase
      .from('layaways')
      .select(
        'id, layaway_number, tracking_number, status, total_due, paid_total, balance_remaining, down_payment, first_payment_due, final_due_date, created_at, sale_id, customer:customers(first_name, last_name, phone), sale:sales(sale_number)',
      )
      .eq('tenant_id', tenantId)
      .eq('id', parsed.data.id)
      .is('deleted_at', null)
      .maybeSingle()
    if (error) return json({ error: 'lookup_failed' })
    if (!l) return json({ found: false })
    const { data: lines } = await supabase
      .from('sale_items')
      .select('description, quantity')
      .eq('tenant_id', tenantId)
      .eq('sale_id', l.sale_id)
      .is('deleted_at', null)
      .order('position')
      .limit(20)
    return json({
      found: true,
      layaway_number: l.layaway_number,
      envelope_number: l.tracking_number,
      sale_number: l.sale?.sale_number ?? null,
      status: l.status,
      customer: person(l.customer),
      customer_phone: l.customer?.phone ?? null,
      total: money(l.total_due),
      paid_so_far: money(l.paid_total),
      balance: money(l.balance_remaining),
      down_payment: money(l.down_payment),
      opened: l.created_at.slice(0, 10),
      first_payment_due: l.first_payment_due,
      final_due_date: l.final_due_date,
      items: (lines ?? []).map((i) => `${Number(i.quantity)} × ${i.description}`),
      page: `/pos/layaways/${l.id}`,
    })
  },
}

const repairTicket: AssistantTool = {
  schema: {
    name: 'repair_ticket',
    description:
      'Details of ONE repair ticket by its id (from search_records, or from the page address /repair/<id>): status, customer, what the job is, the promised date, the quote, what is paid and the balance.',
    input_schema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'The repair ticket\'s id (a UUID), not its ticket number.' } },
      required: ['id'],
      additionalProperties: false,
    },
  },
  gate: (r) => r.modules.repair && (r.can('repair.tickets') || r.can('repair.bench')),
  async execute(input, run) {
    const parsed = idInput.safeParse(input)
    if (!parsed.success) return json({ error: 'bad_input', hint: 'pass the id from search_records' })
    const { supabase, tenantId } = run
    const { data: t, error } = await supabase
      .from('repair_tickets')
      .select(
        'id, ticket_number, tracking_number, title, item_description, service_type, status, promised_date, quote_amount, quote_approved_at, deposit_amount, paid_amount, balance_due, created_at, picked_up_at, customer:customers(first_name, last_name, phone)',
      )
      .eq('tenant_id', tenantId)
      .eq('id', parsed.data.id)
      .is('deleted_at', null)
      .maybeSingle()
    if (error) return json({ error: 'lookup_failed' })
    if (!t) return json({ found: false })
    return json({
      found: true,
      ticket_number: t.ticket_number,
      envelope_number: t.tracking_number,
      status: t.status,
      customer: person(t.customer),
      customer_phone: t.customer?.phone ?? null,
      job: t.title,
      item: t.item_description,
      service: t.service_type,
      dropped_off: t.created_at.slice(0, 10),
      promised_date: t.promised_date,
      quote: money(t.quote_amount),
      quote_approved: !!t.quote_approved_at,
      deposit: money(t.deposit_amount),
      paid_so_far: money(t.paid_amount),
      balance: money(t.balance_due),
      picked_up: t.picked_up_at ? t.picked_up_at.slice(0, 10) : null,
      page: `/repair/${t.id}`,
    })
  },
}

/** Deterministic order: the tool list is part of the cached prompt prefix. */
const ALL_TOOLS: ReadonlyArray<AssistantTool> = [readGuides, noteGap, readScreen, reportProblem, searchRecords, pawnTicket, layaway, repairTicket]

/** The tools this person gets at this store. */
export function toolsFor(run: Pick<ToolRun, 'modules' | 'can'>): AssistantTool[] {
  return ALL_TOOLS.filter((t) => t.gate(run))
}

/** The lookups among them, by name (told to the model, saved with the answer). */
export const LOOKUP_TOOLS: ReadonlySet<string> = new Set(['search_records', 'pawn_ticket', 'layaway', 'repair_ticket'])

/** Run one tool call. A wrong name or a thrown error becomes an error result, never a crash. */
export async function runTool(tools: ReadonlyArray<AssistantTool>, name: string, input: unknown, run: ToolRun): Promise<{ content: string; isError: boolean }> {
  const tool = tools.find((t) => t.schema.name === name)
  if (!tool) return { content: json({ error: `unknown_tool:${name}` }), isError: true }
  try {
    return { content: await tool.execute(input, run), isError: false }
  } catch (e) {
    console.error('[assistant] tool', name, e instanceof Error ? e.message : e)
    return { content: json({ error: 'lookup_failed' }), isError: true }
  }
}
