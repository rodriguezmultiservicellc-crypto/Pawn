import 'server-only'

/**
 * Repair handoff R3 — Sol store to Sol store (patches/0334). Reads for the
 * admin's Repair partners panel, the workshop's "Jobs from partner stores"
 * page and ticket card, and Receivables; and the photo copies between the
 * two stores. repair_partnerships / repair_partner_charges / _payments have
 * RLS on with NO policy: every reader is called with the admin client AFTER
 * the caller's check, and every query names the caller's store (rule 8). A
 * store learns about the other only its name and the job's numbers — never
 * the other's customer (D1), labor or profit.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { REPAIR_PHOTOS_BUCKET } from '@/lib/supabase/storage'
import { pairLines, partnerStatusOf, type PartnerPayMethod, type PartnerStatus } from './partners'

type Admin = ReturnType<typeof createAdminClient>

function storeName(t: { name: string; dba: string | null } | null | undefined): string {
  return (t?.dba?.trim() || t?.name) ?? '—'
}

// ── Admin: who is connected to whom ─────────────────────────────────────────

export type PartnershipView = {
  id: string
  storeId: string
  store: string
  workshopId: string
  workshop: string
  createdAt: string
  pausedAt: string | null
  endedAt: string | null
  endReason: string | null
}

/** Every partnership this store is part of, either side, live first. */
export async function loadStorePartnerships(admin: Admin, tenantId: string): Promise<PartnershipView[]> {
  const { data, error } = await admin
    .from('repair_partnerships')
    .select(
      'id, store_tenant_id, workshop_tenant_id, created_at, paused_at, ended_at, end_reason, store:tenants!repair_partnerships_store_tenant_id_fkey(name, dba), workshop:tenants!repair_partnerships_workshop_tenant_id_fkey(name, dba)',
    )
    .or(`store_tenant_id.eq.${tenantId},workshop_tenant_id.eq.${tenantId}`)
    .order('created_at', { ascending: false })
  if (error) throw new Error(`loadStorePartnerships: ${error.message}`)
  type T = { name: string; dba: string | null } | null
  return (data ?? [])
    .map((p) => ({
      id: p.id,
      storeId: p.store_tenant_id,
      store: storeName(p.store as unknown as T),
      workshopId: p.workshop_tenant_id,
      workshop: storeName(p.workshop as unknown as T),
      createdAt: p.created_at,
      pausedAt: p.paused_at,
      endedAt: p.ended_at,
      endReason: p.end_reason,
    }))
    .sort((a, b) => Number(a.endedAt != null) - Number(b.endedAt != null))
}

export type StoreChoice = { id: string; name: string }

/** Every other store that could be paired with this one: active, not deleted,
 *  not a chain HQ. Whether a pair qualifies (Repair on, a bench at the
 *  workshop) is the database's check (repair_partnership_create). */
export async function loadPartnerStoreChoices(admin: Admin, tenantId: string): Promise<StoreChoice[]> {
  const { data, error } = await admin
    .from('tenants')
    .select('id, name, dba, tenant_type')
    .eq('is_active', true)
    .is('deleted_at', null)
    .neq('id', tenantId)
    .neq('tenant_type', 'chain_hq')
    .order('name')
  if (error) throw new Error(`loadPartnerStoreChoices: ${error.message}`)
  return (data ?? []).map((t) => ({ id: t.id, name: storeName(t) }))
}

// ── The workshop's side ─────────────────────────────────────────────────────

export type IncomingStore = { partnershipId: string; storeId: string; store: string; pausedAt: string | null; since: string }

export type IncomingJob = {
  ticketId: string
  ticketNumber: string
  storeTicket: string | null
  store: string
  status: string
  promisedDate: string | null
  quote: number | null
  createdAt: string
}

/** The stores that send this workshop jobs (live partnerships). */
export async function loadIncomingStores(admin: Admin, tenantId: string): Promise<IncomingStore[]> {
  const { data, error } = await admin
    .from('repair_partnerships')
    .select('id, store_tenant_id, paused_at, created_at, store:tenants!repair_partnerships_store_tenant_id_fkey(name, dba)')
    .eq('workshop_tenant_id', tenantId)
    .is('ended_at', null)
    .order('created_at')
  if (error) throw new Error(`loadIncomingStores: ${error.message}`)
  return (data ?? []).map((p) => ({
    partnershipId: p.id,
    storeId: p.store_tenant_id,
    store: storeName(p.store as unknown as { name: string; dba: string | null }),
    pausedAt: p.paused_at,
    since: p.created_at,
  }))
}

/** This workshop's open trade tickets (jobs from partner stores), newest first. */
export async function loadIncomingJobs(admin: Admin, tenantId: string): Promise<IncomingJob[]> {
  const { data, error } = await admin
    .from('repair_tickets')
    .select('id, ticket_number, tracking_number, status, promised_date, quote_amount, created_at, partner_sendout_id')
    .eq('tenant_id', tenantId)
    .not('partner_sendout_id', 'is', null)
    .is('deleted_at', null)
    .not('status', 'in', '(picked_up,voided,abandoned)')
    .order('created_at', { ascending: false })
    .limit(500)
  if (error) throw new Error(`loadIncomingJobs: ${error.message}`)
  const rows = data ?? []
  const names = await storeNamesBySendout(admin, rows.map((r) => r.partner_sendout_id as string))
  return rows.map((r) => ({
    ticketId: r.id,
    ticketNumber: r.ticket_number ?? '—',
    storeTicket: r.tracking_number,
    store: names.get(r.partner_sendout_id as string) ?? '—',
    status: r.status,
    promisedDate: r.promised_date,
    quote: r.quote_amount == null ? null : Number(r.quote_amount),
    createdAt: r.created_at,
  }))
}

/** How many open jobs from partner stores (for the Repair list's link). Never
 *  throws: a failed read shows no link. */
export async function countIncomingJobs(tenantId: string): Promise<number> {
  try {
    const { count, error } = await createAdminClient()
      .from('repair_tickets')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .not('partner_sendout_id', 'is', null)
      .is('deleted_at', null)
      .not('status', 'in', '(picked_up,voided,abandoned)')
    return error ? 0 : (count ?? 0)
  } catch {
    return 0
  }
}

/** Whether this store is a workshop for anyone (live partnership). */
export async function isPartnerWorkshop(tenantId: string): Promise<boolean> {
  try {
    const { count, error } = await createAdminClient()
      .from('repair_partnerships')
      .select('id', { count: 'exact', head: true })
      .eq('workshop_tenant_id', tenantId)
      .is('ended_at', null)
    return !error && (count ?? 0) > 0
  } catch {
    return false
  }
}

async function storeNamesBySendout(admin: Admin, sendoutIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (sendoutIds.length === 0) return out
  const { data, error } = await admin
    .from('repair_sendouts')
    .select('id, store:tenants!repair_sendouts_tenant_id_fkey(name, dba)')
    .in('id', sendoutIds)
  if (error) throw new Error(`storeNamesBySendout: ${error.message}`)
  for (const s of data ?? []) out.set(s.id, storeName(s.store as unknown as { name: string; dba: string | null }))
  return out
}

export type PartnerJobView = {
  store: string
  sendoutNumber: string
  storeTicket: string | null
  sendoutOpen: boolean
}

/** The workshop's ticket card: which store's job this is. Null = not a job
 *  from a partner store. Called after the workshop's own ticket read. */
export async function loadPartnerJob(admin: Admin, tenantId: string, ticketId: string): Promise<PartnerJobView | null> {
  const { data: t, error } = await admin
    .from('repair_tickets')
    .select('partner_sendout_id, tracking_number')
    .eq('id', ticketId)
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (error) throw new Error(`loadPartnerJob: ${error.message}`)
  if (!t?.partner_sendout_id) return null
  const { data: s, error: sErr } = await admin
    .from('repair_sendouts')
    .select('sendout_number, status, store:tenants!repair_sendouts_tenant_id_fkey(name, dba)')
    .eq('id', t.partner_sendout_id)
    .maybeSingle()
  if (sErr) throw new Error(`loadPartnerJob sendout: ${sErr.message}`)
  return {
    store: storeName(s?.store as unknown as { name: string; dba: string | null } | null),
    sendoutNumber: s?.sendout_number ?? '—',
    storeTicket: t.tracking_number,
    sendoutOpen: s?.status === 'out',
  }
}

// ── The store's side: the Sol workshop's progress on a send-out ─────────────

export type PartnerProgress = { status: PartnerStatus | null; quote: number | null; price: number | null; updatedAt: string | null }

export async function loadPartnerProgress(admin: Admin, tenantId: string, sendoutIds: string[]): Promise<Map<string, PartnerProgress>> {
  const out = new Map<string, PartnerProgress>()
  if (sendoutIds.length === 0) return out
  const { data, error } = await admin
    .from('repair_sendouts')
    .select('id, partner_status, partner_quote, partner_price, partner_updated_at')
    .eq('tenant_id', tenantId)
    .in('id', sendoutIds)
    .not('partner_ticket_id', 'is', null)
  if (error) throw new Error(`loadPartnerProgress: ${error.message}`)
  for (const r of data ?? []) {
    out.set(r.id, {
      status: partnerStatusOf(r.partner_status),
      quote: r.partner_quote == null ? null : Number(r.partner_quote),
      price: r.partner_price == null ? null : Number(r.partner_price),
      updatedAt: r.partner_updated_at,
    })
  }
  return out
}

// ── Receivables: what partner stores owe this workshop ──────────────────────

export type ChargePaymentView = {
  id: string
  amount: number
  method: PartnerPayMethod
  paidOn: string
  reference: string | null
  voidsPaymentId: string | null
  voidReason: string | null
  voided: boolean
}

export type ChargeView = {
  id: string
  number: string
  store: string
  ticketId: string
  ticketNumber: string
  storeTicket: string | null
  sendoutNumber: string
  amount: number
  paidTotal: number
  chargedOn: string
  dueOn: string
  payments: ChargePaymentView[]
}

export async function loadCharges(admin: Admin, tenantId: string): Promise<ChargeView[]> {
  const { data, error } = await admin
    .from('repair_partner_charges')
    .select(
      'id, charge_number, amount, paid_total, charged_on, due_on, ticket_id, store:tenants!repair_partner_charges_store_tenant_id_fkey(name, dba), ticket:repair_tickets(ticket_number, tracking_number), sendout:repair_sendouts(sendout_number)',
    )
    .eq('tenant_id', tenantId)
    .order('charged_on', { ascending: false })
    .limit(1000)
  if (error) throw new Error(`loadCharges: ${error.message}`)
  const charges = data ?? []
  const ids = charges.map((c) => c.id)
  const { data: pays, error: payErr } = ids.length
    ? await admin
        .from('repair_partner_charge_payments')
        .select('id, charge_id, amount, method, paid_on, reference, voids_payment_id, void_reason')
        .eq('tenant_id', tenantId)
        .in('charge_id', ids)
        .order('created_at')
    : { data: [], error: null }
  if (payErr) throw new Error(`loadCharges payments: ${payErr.message}`)
  const voided = new Set((pays ?? []).map((p) => p.voids_payment_id).filter((x): x is string => !!x))
  return charges.map((c) => {
    const tk = c.ticket as unknown as { ticket_number: string | null; tracking_number: string | null } | null
    return {
      id: c.id,
      number: c.charge_number,
      store: storeName(c.store as unknown as { name: string; dba: string | null }),
      ticketId: c.ticket_id,
      ticketNumber: tk?.ticket_number ?? '—',
      storeTicket: tk?.tracking_number ?? null,
      sendoutNumber: (c.sendout as unknown as { sendout_number: string } | null)?.sendout_number ?? '—',
      amount: Number(c.amount),
      paidTotal: Number(c.paid_total),
      chargedOn: c.charged_on,
      dueOn: c.due_on,
      payments: (pays ?? [])
        .filter((p) => p.charge_id === c.id)
        .map((p) => ({
          id: p.id,
          amount: Number(p.amount),
          method: p.method as PartnerPayMethod,
          paidOn: p.paid_on,
          reference: p.reference,
          voidsPaymentId: p.voids_payment_id,
          voidReason: p.void_reason,
          voided: voided.has(p.id),
        })),
    }
  })
}

// ── Photos between the two stores (copies, never a link into the other's folder) ──

const MAX_COPY = 12

type PhotoRow = { storage_path: string; line_item_id: string | null; caption: string | null }

async function copyInto(
  admin: Admin,
  photos: PhotoRow[],
  to: { tenantId: string; ticketId: string; kind: 'intake' | 'sendout_back'; sendoutId: string | null; lineMap: Map<string, string> },
): Promise<number> {
  if (photos.length === 0) return 0
  const bucket = admin.storage.from(REPAIR_PHOTOS_BUCKET)
  const { data: last } = await admin
    .from('repair_ticket_photos')
    .select('position')
    .eq('ticket_id', to.ticketId)
    .order('position', { ascending: false })
    .limit(1)
    .maybeSingle()
  let position = (last?.position ?? -1) + 1
  let n = 0
  for (const p of photos.slice(0, MAX_COPY)) {
    const ext = (p.storage_path.split('.').pop() ?? 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'jpg'
    const path = `${to.tenantId}/intake/${crypto.randomUUID()}.${ext}`
    const { error: copyErr } = await bucket.copy(p.storage_path, path)
    if (copyErr) {
      console.error('[repair.partner] photo copy failed', copyErr.message)
      continue
    }
    const { error } = await admin.from('repair_ticket_photos').insert({
      ticket_id: to.ticketId,
      tenant_id: to.tenantId,
      storage_path: path,
      kind: to.kind,
      position: position++,
      line_item_id: p.line_item_id ? (to.lineMap.get(p.line_item_id) ?? null) : null,
      sendout_id: to.sendoutId,
      caption: p.caption,
    })
    if (error) console.error('[repair.partner] photo row failed', error.message)
    else n++
  }
  return n
}

async function linesOf(admin: Admin, ticketId: string, ids?: string[]) {
  let q = admin.from('repair_ticket_line_items').select('id, line_index').eq('ticket_id', ticketId).is('deleted_at', null)
  if (ids) q = q.in('id', ids)
  const { data, error } = await q
  if (error) throw new Error(`linesOf: ${error.message}`)
  return (data ?? []).map((l) => ({ id: l.id, lineIndex: l.line_index }))
}

/** After a send-out to a Sol workshop: the store's intake photos of the items
 *  sent and the send-out's own photos become the workshop ticket's intake
 *  photos. Best effort — never fails the send-out; returns how many copied. */
export async function copyPhotosToWorkshop(admin: Admin, sendoutId: string): Promise<number> {
  try {
    const { data: s } = await admin.from('repair_sendouts').select('id, ticket_id, partner_ticket_id').eq('id', sendoutId).maybeSingle()
    if (!s?.partner_ticket_id) return 0
    const { data: bt } = await admin.from('repair_tickets').select('tenant_id').eq('id', s.partner_ticket_id).maybeSingle()
    if (!bt) return 0
    const { data: items } = await admin.from('repair_sendout_items').select('line_item_id').eq('sendout_id', s.id)
    const sentIds = (items ?? []).map((i) => i.line_item_id)
    const [aLines, bLines] = await Promise.all([linesOf(admin, s.ticket_id, sentIds), linesOf(admin, s.partner_ticket_id)])
    const lineMap = new Map(pairLines(aLines, bLines).map((p) => [p.from.id, p.to.id]))
    const { data: photos } = await admin
      .from('repair_ticket_photos')
      .select('storage_path, line_item_id, caption, kind, sendout_id, position')
      .eq('ticket_id', s.ticket_id)
      .is('deleted_at', null)
      .order('position')
    const pick = (photos ?? []).filter(
      (p) => p.sendout_id === s.id || (p.kind === 'intake' && (p.line_item_id == null || lineMap.has(p.line_item_id))),
    )
    return await copyInto(admin, pick, { tenantId: bt.tenant_id, ticketId: s.partner_ticket_id, kind: 'intake', sendoutId: null, lineMap })
  } catch (err) {
    console.error('[repair.partner] copyPhotosToWorkshop', err)
    return 0
  }
}

/** After the workshop ships it back: its in-progress and final photos go on the
 *  store's send-out (kind sendout_back). Best effort, like the other way. */
export async function copyPhotosToStore(admin: Admin, workshopTicketId: string): Promise<number> {
  try {
    const { data: bt } = await admin.from('repair_tickets').select('id, partner_sendout_id').eq('id', workshopTicketId).maybeSingle()
    if (!bt?.partner_sendout_id) return 0
    const { data: s } = await admin.from('repair_sendouts').select('id, tenant_id, ticket_id').eq('id', bt.partner_sendout_id).maybeSingle()
    if (!s) return 0
    const { data: items } = await admin.from('repair_sendout_items').select('line_item_id').eq('sendout_id', s.id)
    const [aLines, bLines] = await Promise.all([
      linesOf(admin, s.ticket_id, (items ?? []).map((i) => i.line_item_id)),
      linesOf(admin, bt.id),
    ])
    const lineMap = new Map(pairLines(aLines, bLines).map((p) => [p.to.id, p.from.id]))
    const { data: photos } = await admin
      .from('repair_ticket_photos')
      .select('storage_path, line_item_id, caption')
      .eq('ticket_id', bt.id)
      .in('kind', ['in_progress', 'final'])
      .is('deleted_at', null)
      .order('position')
    return await copyInto(admin, photos ?? [], { tenantId: s.tenant_id, ticketId: s.ticket_id, kind: 'sendout_back', sendoutId: s.id, lineMap })
  } catch (err) {
    console.error('[repair.partner] copyPhotosToStore', err)
    return 0
  }
}
