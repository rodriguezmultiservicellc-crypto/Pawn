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
}

/** The store's workshops (vendors marked as one), active first, by name. */
export async function loadWorkshops(admin: Admin, tenantId: string): Promise<WorkshopView[]> {
  const { data, error } = await admin
    .from('vendors')
    .select('id, name, contact_name, phone, email, is_active, workshop_turnaround_days, workshop_net_days')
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
}

const num = (v: number | string | null) => (v == null ? null : Number(v))

/** Every send-out of one ticket, newest first, with its items, bill and photos. */
export async function loadTicketSendouts(admin: Admin, tenantId: string, ticketId: string): Promise<SendoutView[]> {
  const { data: rows, error } = await admin
    .from('repair_sendouts')
    .select(
      'id, sendout_number, status, vendor_id, work_requested, expected_back, declared_value, quote, final_cost, bill_id, previous_id, sent_at, sent_by, ended_at, ended_by, end_note, vendor:vendors(name, phone), bill:inventory_receipts!repair_sendouts_bill_id_fkey(receipt_number)',
    )
    .eq('tenant_id', tenantId)
    .eq('ticket_id', ticketId)
    .order('sent_at', { ascending: false })
  if (error) throw new Error(`loadTicketSendouts: ${error.message}`)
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

  type Raw = (typeof rows)[number] & { vendor: { name: string; phone: string | null } | null; bill: { receipt_number: string } | null }
  return (rows as Raw[]).map((r) => ({
    id: r.id,
    number: r.sendout_number,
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
    ticket: { ticket_number: string | null; tracking_number: string | null } | null
    vendor: { name: string } | null
    items: Array<{ count: number }>
  }
  const rows = await allRows<Raw>('repair_open_sendouts', (from, to) =>
    admin
      .from('repair_sendouts')
      .select(
        'id, sendout_number, ticket_id, vendor_id, expected_back, quote, sent_at, ticket:repair_tickets(ticket_number, tracking_number), vendor:vendors(name), items:repair_sendout_items(count)',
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

/** Something of this ticket is at a workshop now (the actions check it before
 *  a step the database would refuse, to answer in words). */
export async function ticketAtWorkshop(tenantId: string, ticketId: string): Promise<boolean> {
  const { count, error } = await createAdminClient()
    .from('repair_sendouts')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
    .eq('ticket_id', ticketId)
    .eq('status', 'out')
  if (error) throw new Error(`ticketAtWorkshop: ${error.message}`)
  return (count ?? 0) > 0
}
