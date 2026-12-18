import 'server-only'

/**
 * Repair send-outs (patches/0331): reads for the ticket's Workshop card, the
 * Workshops page and the Repair list. repair_sendouts / repair_sendout_items
 * have RLS on with NO policy, and vendors too (patches/0140): read with the
 * admin client ONLY after requirePermission('repair.send_out')
 * (sendoutContext), always filtered by tenant_id (rule 8).
 */

import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { REPAIR_PHOTOS_BUCKET, getSignedUrls } from '@/lib/supabase/storage'
import { allRows } from '@/lib/reports/all-rows'
import { workshopModeOf, type SendoutStatus, type WorkshopMode } from './sendout'
import { partnerStatusOf, type PartnerStatus } from './partners'

type Admin = ReturnType<typeof createAdminClient>

/** Signed in, a store with Repair on, and 'repair.send_out'. */
export async function sendoutContext() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { userId } = await requirePermission(ctx.tenantId, 'repair.send_out')
  const admin = createAdminClient()
  const { data: tenant } = await admin.from('tenants').select('has_repair').eq('id', ctx.tenantId).maybeSingle()
  if (!tenant?.has_repair) redirect('/dashboard')
  return { ctx, tenantId: ctx.tenantId, userId, admin }
}

export type WorkshopView = {
  id: string
  name: string
  contactName: string | null
  phone: string | null
  email: string | null
  turnaroundDays: number | null
  netDays: number | null
  isActive: boolean
  /** Another Sol store (patches/0334): it quotes in its own Sol. */
  isSol: boolean
}

/** The store's workshops (vendors marked as one), active first, by name. */
export async function loadWorkshops(admin: Admin, tenantId: string): Promise<WorkshopView[]> {
  const { data, error } = await admin
    .from('vendors')
    .select('id, name, contact_name, phone, email, is_active, workshop_turnaround_days, workshop_net_days, partner_tenant_id')
    .eq('tenant_id', tenantId)
    .eq('is_repair_workshop', true)
    .is('deleted_at', null)
    .order('name')
  if (error) throw new Error(`loadWorkshops: ${error.message}`)
  return (data ?? [])
    .map((v) => ({
      id: v.id,
      name: v.name,
      contactName: v.contact_name,
      phone: v.phone,
      email: v.email,
      turnaroundDays: v.workshop_turnaround_days,
      netDays: v.workshop_net_days,
      isActive: v.is_active,
      isSol: v.partner_tenant_id != null,
    }))
    .sort((a, b) => Number(b.isActive) - Number(a.isActive))
}

/** Vendors that are not workshops yet (to mark one). */
export async function loadOtherVendors(admin: Admin, tenantId: string): Promise<Array<{ id: string; name: string }>> {
  const { data, error } = await admin
    .from('vendors')
    .select('id, name')
    .eq('tenant_id', tenantId)
    .eq('is_repair_workshop', false)
    .eq('is_active', true)
    .is('deleted_at', null)
    .order('name')
  if (error) throw new Error(`loadOtherVendors: ${error.message}`)
  return data ?? []
}

export async function loadWorkshopMode(admin: Admin, tenantId: string): Promise<WorkshopMode> {
  const { data, error } = await admin.from('settings').select('repair_workshop_mode').eq('tenant_id', tenantId).maybeSingle()
  if (error) throw new Error(`loadWorkshopMode: ${error.message}`)
  return workshopModeOf(data?.repair_workshop_mode)
}

export type SendoutItemView = {
  lineItemId: string
  lineIndex: number | null
  title: string
  weightOut: number
  weightBack: number | null
}

export type SendoutPhotoView = { id: string; kind: 'sendout_out' | 'sendout_back'; url: string | null }

export type SendoutView = {
  id: string
  number: string
  ticketId: string
  ticketNumber: string
  envelope: string | null
  bagId: string | null
  bagNumber: string | null
  status: SendoutStatus
  vendorId: string
  vendor: string
  vendorPhone: string | null
  workRequested: string | null
  expectedBack: string | null
  declaredValue: number | null
  quote: number | null
  finalCost: number | null
  billId: string | null
  billNumber: string | null
  previousId: string | null
  sentAt: string
  sentBy: string | null
  endedAt: string | null
  endedBy: string | null
  endNote: string | null
  items: SendoutItemView[]
  photos: SendoutPhotoView[]
  /** A Sol workshop's progress (patches/0334); null = an outside workshop. */
  partner: { status: PartnerStatus | null; quote: number | null; price: number | null; updatedAt: string | null } | null
}

const num = (v: number | string | null) => (v == null ? null : Number(v))

/** Every send-out of one ticket, newest first, with its items, bill and photos. */
export function loadTicketSendouts(admin: Admin, tenantId: string, ticketId: string): Promise<SendoutView[]> {
  return loadSendouts(admin, tenantId, { ticketId })
}

/** Every send-out of one bag (patches/0333). */
export function loadBagSendouts(admin: Admin, tenantId: string, bagId: string): Promise<SendoutView[]> {
  return loadSendouts(admin, tenantId, { bagId })
}

async function loadSendouts(admin: Admin, tenantId: string, by: { ticketId: string } | { bagId: string }): Promise<SendoutView[]> {
  let q = admin
    .from('repair_sendouts')
    .select(
      'id, ticket_id, bag_id, sendout_number, status, vendor_id, work_requested, expected_back, declared_value, quote, final_cost, bill_id, previous_id, sent_at, sent_by, ended_at, ended_by, end_note, partner_ticket_id, partner_status, partner_quote, partner_price, partner_updated_at, vendor:vendors(name, phone), bill:inventory_receipts!repair_sendouts_bill_id_fkey(receipt_number), ticket:repair_tickets!repair_sendouts_ticket_id_fkey(ticket_number, tracking_number), bag:repair_sendout_bags(bag_number)',
    )
    .eq('tenant_id', tenantId)
  q = 'ticketId' in by ? q.eq('ticket_id', by.ticketId) : q.eq('bag_id', by.bagId)
  const { data: rows, error } = await q.order('sent_at', { ascending: false }).order('sendout_number')
  if (error) throw new Error(`loadSendouts: ${error.message}`)
  if (!rows || rows.length === 0) return []
  const ids = rows.map((r) => r.id)

  const [{ data: items, error: itemErr }, { data: photos, error: photoErr }] = await Promise.all([
    admin
      .from('repair_sendout_items')
      .select('sendout_id, line_item_id, weight_out, weight_back, line:repair_ticket_line_items(line_index, title)')
      .eq('tenant_id', tenantId)
      .in('sendout_id', ids),
    admin
      .from('repair_ticket_photos')
      .select('id, sendout_id, kind, storage_path, position')
      .eq('tenant_id', tenantId)
      .in('sendout_id', ids)
      .is('deleted_at', null)
      .order('position'),
  ])
  if (itemErr) throw new Error(`loadTicketSendouts items: ${itemErr.message}`)
  if (photoErr) throw new Error(`loadTicketSendouts photos: ${photoErr.message}`)
  const urls = await getSignedUrls({ bucket: REPAIR_PHOTOS_BUCKET, paths: (photos ?? []).map((p) => p.storage_path) })

  type Raw = (typeof rows)[number] & {
    vendor: { name: string; phone: string | null } | null
    bill: { receipt_number: string } | null
    ticket: { ticket_number: string | null; tracking_number: string | null } | null
    bag: { bag_number: string } | null
  }
  return (rows as unknown as Raw[]).map((r) => ({
    id: r.id,
    number: r.sendout_number,
    ticketId: r.ticket_id,
    ticketNumber: r.ticket?.ticket_number ?? '—',
    envelope: r.ticket?.tracking_number ?? null,
    bagId: r.bag_id,
    bagNumber: r.bag?.bag_number ?? null,
    status: r.status as SendoutStatus,
    vendorId: r.vendor_id,
    vendor: r.vendor?.name ?? '—',
    vendorPhone: r.vendor?.phone ?? null,
    workRequested: r.work_requested,
    expectedBack: r.expected_back,
    declaredValue: num(r.declared_value),
    quote: num(r.quote),
    finalCost: num(r.final_cost),
    billId: r.bill_id,
    billNumber: r.bill?.receipt_number ?? null,
    previousId: r.previous_id,
    sentAt: r.sent_at,
    sentBy: r.sent_by,
    endedAt: r.ended_at,
    endedBy: r.ended_by,
    endNote: r.end_note,
    partner: r.partner_ticket_id
      ? { status: partnerStatusOf(r.partner_status), quote: num(r.partner_quote), price: num(r.partner_price), updatedAt: r.partner_updated_at }
      : null,
    items: (items ?? [])
      .filter((i) => i.sendout_id === r.id)
      .map((i) => {
        const line = i.line as unknown as { line_index: number; title: string } | null
        return {
          lineItemId: i.line_item_id,
          lineIndex: line?.line_index ?? null,
          title: line?.title ?? '—',
          weightOut: Number(i.weight_out),
          weightBack: num(i.weight_back),
        }
      })
      .sort((a, b) => (a.lineIndex ?? 0) - (b.lineIndex ?? 0)),
    photos: (photos ?? [])
      .filter((p) => p.sendout_id === r.id)
      .map((p) => ({ id: p.id, kind: p.kind as 'sendout_out' | 'sendout_back', url: urls.get(p.storage_path) ?? null })),
  }))
}

export type OpenSendoutRow = {
  id: string
  number: string
  ticketId: string
  ticketNumber: string
  trackingNumber: string | null
  vendorId: string
  vendor: string
  expectedBack: string | null
  quote: number | null
  sentAt: string
  itemCount: number
  /** A Sol workshop's progress (patches/0334); null = an outside workshop. */
  partnerStatus: PartnerStatus | null
}

/** Everything at a workshop now, expected back soonest first (no date last). Paged. */
export async function loadOpenSendouts(admin: Admin, tenantId: string): Promise<OpenSendoutRow[]> {
  type Raw = {
    id: string
    sendout_number: string
    ticket_id: string
    vendor_id: string
    expected_back: string | null
    quote: number | string | null
    sent_at: string
    partner_status: string | null
    ticket: { ticket_number: string | null; tracking_number: string | null } | null
    vendor: { name: string } | null
    items: Array<{ count: number }>
  }
  const rows = await allRows<Raw>('repair_open_sendouts', (from, to) =>
    admin
      .from('repair_sendouts')
      .select(
        'id, sendout_number, ticket_id, vendor_id, expected_back, quote, sent_at, partner_status, ticket:repair_tickets!repair_sendouts_ticket_id_fkey(ticket_number, tracking_number), vendor:vendors(name), items:repair_sendout_items(count)',
      )
      .eq('tenant_id', tenantId)
      .eq('status', 'out')
      .order('expected_back', { ascending: true, nullsFirst: false })
      .order('id')
      .range(from, to),
  )
  return rows.map((r) => ({
    id: r.id,
    number: r.sendout_number,
    ticketId: r.ticket_id,
    ticketNumber: r.ticket?.ticket_number ?? '—',
    trackingNumber: r.ticket?.tracking_number ?? null,
    vendorId: r.vendor_id,
    vendor: r.vendor?.name ?? '—',
    expectedBack: r.expected_back,
    quote: num(r.quote),
    sentAt: r.sent_at,
    itemCount: r.items?.[0]?.count ?? 0,
    partnerStatus: partnerStatusOf(r.partner_status),
  }))
}

/** Ticket id → where it is (for the Repair list's "At workshop" tag). Never
 *  throws: a failed read shows no tags (null), never a wrong one. */
export async function loadAtWorkshopByTicket(
  tenantId: string,
): Promise<Map<string, { vendor: string; expectedBack: string | null }> | null> {
  try {
    const rows = await loadOpenSendouts(createAdminClient(), tenantId)
    return new Map(rows.map((r) => [r.ticketId, { vendor: r.vendor, expectedBack: r.expectedBack }]))
  } catch {
    return null
  }
}

// ── Bags (patches/0333) ──────────────────────────────────────────────────────

/** Ticket statuses that can still send something out (repair_sendout_create). */
const SENDABLE_STATUSES = ['intake', 'quoted', 'awaiting_approval', 'assigned', 'in_progress', 'needs_parts'] as const

export type BagCandidate = {
  ticketId: string
  ticketNumber: string
  envelope: string | null
  customer: string
  items: Array<{ id: string; lineIndex: number; title: string; workNeeded: string | null; startWeight: number | null }>
}

/** Open tickets with at least one item not at a workshop now, newest first
 *  (at most 300): what "Send several" can put in a bag. */
export async function loadBagCandidates(admin: Admin, tenantId: string): Promise<BagCandidate[]> {
  const { data: tickets, error } = await admin
    .from('repair_tickets')
    .select('id, ticket_number, tracking_number, customer:customers(first_name, last_name)')
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .in('status', [...SENDABLE_STATUSES])
    .order('created_at', { ascending: false })
    .limit(300)
  if (error) throw new Error(`loadBagCandidates: ${error.message}`)
  if (!tickets || tickets.length === 0) return []
  const ids = tickets.map((t) => t.id)
  const [{ data: lines, error: lineErr }, out] = await Promise.all([
    admin
      .from('repair_ticket_line_items')
      .select('id, ticket_id, line_index, title, work_needed, weight_grams, received_weight_grams')
      .eq('tenant_id', tenantId)
      .in('ticket_id', ids)
      .is('deleted_at', null)
      .order('line_index'),
    admin
      .from('repair_sendout_items')
      .select('line_item_id, sendout:repair_sendouts!inner(status)')
      .eq('tenant_id', tenantId)
      .eq('sendout.status', 'out'),
  ])
  if (lineErr) throw new Error(`loadBagCandidates lines: ${lineErr.message}`)
  if (out.error) throw new Error(`loadBagCandidates out: ${out.error.message}`)
  const outIds = new Set((out.data ?? []).map((o) => o.line_item_id))
  return tickets
    .map((t) => {
      const c = t.customer as unknown as { first_name: string; last_name: string } | null
      return {
        ticketId: t.id,
        ticketNumber: t.ticket_number ?? '—',
        envelope: t.tracking_number,
        customer: c ? `${c.last_name}, ${c.first_name}` : '—',
        items: (lines ?? [])
          .filter((l) => l.ticket_id === t.id && !outIds.has(l.id))
          .map((l) => ({
            id: l.id,
            lineIndex: l.line_index,
            title: l.title,
            workNeeded: l.work_needed,
            startWeight: l.received_weight_grams != null ? Number(l.received_weight_grams) : l.weight_grams != null ? Number(l.weight_grams) : null,
          })),
      }
    })
    .filter((t) => t.items.length > 0)
}

export type BagView = { id: string; number: string; vendorId: string; vendor: string; notes: string | null; createdAt: string }

export async function loadBag(admin: Admin, tenantId: string, bagId: string): Promise<BagView | null> {
  const { data, error } = await admin
    .from('repair_sendout_bags')
    .select('id, bag_number, vendor_id, notes, created_at, vendor:vendors(name)')
    .eq('tenant_id', tenantId)
    .eq('id', bagId)
    .maybeSingle()
  if (error) throw new Error(`loadBag: ${error.message}`)
  if (!data) return null
  return {
    id: data.id,
    number: data.bag_number,
    vendorId: data.vendor_id,
    vendor: (data.vendor as unknown as { name: string } | null)?.name ?? '—',
    notes: data.notes,
    createdAt: data.created_at,
  }
}

export type RecentBag = BagView & { total: number; out: number }

/** The latest bags (at most 30) with how many of their send-outs are still out. */
export async function loadRecentBags(admin: Admin, tenantId: string): Promise<RecentBag[]> {
  const { data, error } = await admin
    .from('repair_sendout_bags')
    .select('id, bag_number, vendor_id, notes, created_at, vendor:vendors(name), sendouts:repair_sendouts(status)')
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false })
    .limit(30)
  if (error) throw new Error(`loadRecentBags: ${error.message}`)
  return (data ?? []).map((b) => {
    const so = (b.sendouts as unknown as Array<{ status: string }> | null) ?? []
    return {
      id: b.id,
      number: b.bag_number,
      vendorId: b.vendor_id,
      vendor: (b.vendor as unknown as { name: string } | null)?.name ?? '—',
      notes: b.notes,
      createdAt: b.created_at,
      total: so.length,
      out: so.filter((s) => s.status === 'out').length,
    }
  })
}

/** The store's name / address / phone + timezone for a printed slip or bag list. */
export async function loadSlipShop(admin: Admin, tenantId: string) {
  const { data: tenant } = await admin.from('tenants').select('name, dba, address, city, state, zip, phone, timezone').eq('id', tenantId).maybeSingle()
  if (!tenant) return null
  const cityLine = [tenant.city, [tenant.state, tenant.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  return {
    shop: { name: tenant.dba || tenant.name, address: [tenant.address, cityLine].filter(Boolean).join(', ') || null, phone: tenant.phone as string | null },
    /** "YYYY-MM-DD" of a moment on the store's calendar. */
    day: (iso: string) =>
      new Intl.DateTimeFormat('en-CA', { timeZone: tenant.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso)),
  }
}
