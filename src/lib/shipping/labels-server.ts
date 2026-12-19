import 'server-only'
import { randomUUID } from 'node:crypto'
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import type { PermissionKey } from '@/lib/permissions/catalog'
import {
  EasyPostError,
  buyShipment,
  convertLabel,
  createShipment,
  createVerifiedAddress,
  fetchLabelFile,
  getShipment,
  refundShipment,
  type EpAddressInput,
  type EpShipment,
} from './easypost-server'
import {
  addressComplete,
  cleanAddress,
  cleanParcel,
  isBought,
  keyMode,
  labelFormat,
  moneyToCents,
  parseBoxPresets,
  rateViews,
  shipmentReference,
  statusFromShipment,
  type BoxPreset,
  type LabelAddress,
  type LabelError,
  type LabelFormat,
  type LabelStatus,
  type RateView,
} from './labels'
import { easyPostKey } from './webhook-server'

/**
 * Shipping labels on the server (patches/0339; rule 92). Every write of a
 * label's status or money goes through the database functions
 * shipping_label_claim / _release / _apply / _set_file / _ring_up; this file
 * only talks to EasyPost and calls them. The tables have RLS on and NO
 * policy: everything here uses the service role AFTER the permission check.
 */

export const LABEL_BUCKET = 'shipping-labels'

type Admin = ReturnType<typeof createAdminClient>
export type Fail = { ok: false; error: LabelError; detail?: string }

export type ShippingCtx = { tenantId: string; userId: string; admin: Admin; can: (k: PermissionKey) => boolean }

/** Signed in, the permission, and the store's switch on — or why not. */
export async function shippingContext(key: PermissionKey): Promise<{ ok: true; c: ShippingCtx } | Fail> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { userId } = await requirePermission(ctx.tenantId, key)
  const admin = createAdminClient()
  const { data: t, error } = await admin.from('tenants').select('has_shipping_labels').eq('id', ctx.tenantId).maybeSingle()
  if (error) return { ok: false, error: 'failed' }
  if (!t?.has_shipping_labels) return { ok: false, error: 'not_enabled' }
  return { ok: true, c: { tenantId: ctx.tenantId, userId, admin, can: ctx.can } }
}

// ── Settings ───────────────────────────────────────────────────────────────

export type LabelSettingsView = {
  defaultMarkupCents: number
  labelFormat: LabelFormat
  boxPresets: BoxPreset[]
  /** What is saved (blank = the store's own). */
  fromSaved: LabelAddress
  /** What a label ships from: the saved field, else the store's. */
  from: LabelAddress
}

export const DEFAULT_MARKUP_CENTS = 100

export async function loadLabelSettings(admin: Admin, tenantId: string): Promise<LabelSettingsView> {
  const [s, t] = await Promise.all([
    admin.from('shipping_label_settings').select('*').eq('tenant_id', tenantId).maybeSingle(),
    admin.from('tenants').select('name, dba, address, city, state, zip, phone').eq('id', tenantId).maybeSingle(),
  ])
  if (s.error || t.error) throw new Error('shipping_settings_read_failed')
  const row = s.data
  const store = t.data
  const saved = cleanAddress({
    name: row?.from_name, company: row?.from_company, street1: row?.from_street1, street2: row?.from_street2,
    city: row?.from_city, state: row?.from_state, zip: row?.from_zip, phone: row?.from_phone,
  })
  const pick = (own: string, shop: string | null | undefined) => own || String(shop ?? '').trim()
  return {
    defaultMarkupCents: row ? (moneyToCents(row.default_markup) ?? DEFAULT_MARKUP_CENTS) : DEFAULT_MARKUP_CENTS,
    labelFormat: labelFormat(row?.label_format),
    boxPresets: parseBoxPresets(row?.box_presets),
    fromSaved: saved,
    from: cleanAddress({
      name: saved.name,
      company: pick(saved.company, store?.dba || store?.name),
      street1: pick(saved.street1, store?.address),
      street2: saved.street2,
      city: pick(saved.city, store?.city),
      state: pick(saved.state, store?.state),
      zip: pick(saved.zip, store?.zip),
      phone: pick(saved.phone, store?.phone),
    }),
  }
}

// ── EasyPost → the label row (the ONE way) ─────────────────────────────────

export type SyncRow = {
  id: string
  tenant_id: string
  status: string
  easypost_shipment_id: string
  label_format: string
  label_storage_path: string | null
}
export const SYNC_COLUMNS = 'id, tenant_id, status, easypost_shipment_id, label_format, label_storage_path'

/** Keep Sol's own copy of the label file, so a reprint never depends on EasyPost's link. */
async function storeLabelFile(admin: Admin, key: string, row: SyncRow, s: EpShipment): Promise<void> {
  const fmt = labelFormat(row.label_format)
  let pl = s.postage_label
  let url = fmt === 'ZPL' ? pl?.label_zpl_url : pl?.label_pdf_url
  if (!url) {
    try {
      pl = (await convertLabel(key, s.id, fmt)).postage_label
      url = fmt === 'ZPL' ? pl?.label_zpl_url : pl?.label_pdf_url
    } catch {
      /* the original file below */
    }
  }
  url = url || pl?.label_url || null
  if (!url) return
  let path: string | null = null
  try {
    const { bytes, contentType } = await fetchLabelFile(url)
    const ext = fmt === 'ZPL' ? 'zpl' : contentType.includes('png') ? 'png' : 'pdf'
    const p = `${row.tenant_id}/${row.id}.${ext}`
    const type = fmt === 'ZPL' ? 'text/plain' : ext === 'png' ? 'image/png' : 'application/pdf'
    const { error } = await admin.storage.from(LABEL_BUCKET).upload(p, Buffer.from(bytes), { contentType: type, upsert: true })
    if (!error) path = p
    else console.error('[shipping] label upload', error.message)
  } catch (e) {
    console.error('[shipping] label download', e instanceof Error ? e.message : e)
  }
  const { error } = await admin.rpc('shipping_label_set_file', {
    p_tenant: row.tenant_id, p_id: row.id, p_path: path as string, p_source_url: url,
  })
  if (error) console.error('[shipping] set file', error.message)
}

/**
 * Write what EasyPost says about the shipment onto the label. The buy, the
 * void, the refresh and the webhook all end here, so a late or repeated event
 * can never leave the label disagreeing with EasyPost.
 */
export async function applyShipment(admin: Admin, key: string, row: SyncRow, s: EpShipment): Promise<LabelStatus> {
  const status = statusFromShipment(row.status, s)
  const bought = !!s.postage_label
  const cost = s.selected_rate?.rate != null ? moneyToCents(s.selected_rate.rate) : null
  const { data, error } = await admin.rpc('shipping_label_apply', {
    p_tenant: row.tenant_id,
    p_id: row.id,
    p_status: status,
    p_bought: bought,
    p_cost: (cost == null ? null : cost / 100) as number,
    p_carrier: (s.selected_rate?.carrier ?? null) as string,
    p_service: (s.selected_rate?.service ?? null) as string,
    p_rate_id: (s.selected_rate?.id ?? null) as string,
    p_tracking_code: (s.tracking_code ?? null) as string,
    p_tracker_id: (s.tracker?.id ?? null) as string,
    p_tracking_status: (s.tracker?.status ?? null) as string,
    p_tracking_detail: (s.tracker?.status_detail ?? null) as string,
    p_est_delivery: (s.tracker?.est_delivery_date ?? null) as string,
    p_refund_status: (s.refund_status ?? null) as string,
  })
  if (error) throw new Error(error.message)
  if (bought && !row.label_storage_path) await storeLabelFile(admin, key, row, s)
  return (data as LabelStatus) ?? status
}

export async function refreshLabel(admin: Admin, key: string, row: SyncRow): Promise<LabelStatus> {
  return applyShipment(admin, key, row, await getShipment(key, row.easypost_shipment_id))
}

function mapEp(e: unknown, fallback: LabelError): Fail {
  if (e instanceof EasyPostError) {
    console.warn('[shipping] EasyPost', e.status, e.code, e.message)
    if (e.status === 401 || e.status === 403) return { ok: false, error: 'not_configured' }
    if (e.code && /ADDRESS/i.test(e.code)) return { ok: false, error: 'invalid_to', detail: e.message.slice(0, 300) }
    return { ok: false, error: fallback }
  }
  console.warn('[shipping]', e instanceof Error ? e.message : e)
  return { ok: false, error: fallback }
}

function verifyFailure(v: { success: boolean; errors?: { message?: string }[] } | undefined): string | null {
  if (!v || v.success) return null
  return ((v.errors || []).map((e) => e.message).filter(Boolean).join('; ') || 'Address could not be verified').slice(0, 300)
}

function toEp(a: LabelAddress): EpAddressInput {
  return {
    name: a.name || null, company: a.company || null, street1: a.street1, street2: a.street2 || null,
    city: a.city, state: a.state, zip: a.zip, country: 'US', phone: a.phone || null, email: a.email || null,
  }
}

// ── Rates → buy → void ─────────────────────────────────────────────────────

export async function getRates(
  c: ShippingCtx,
  input: { customerId: string; from: unknown; to: unknown; weightOz: unknown; length?: unknown; width?: unknown; height?: unknown },
): Promise<{ ok: true; labelId: string; rates: RateView[]; messages: string[] } | Fail> {
  const key = easyPostKey()
  if (!key) return { ok: false, error: 'not_configured' }
  const { data: cust, error: ce } = await c.admin
    .from('customers').select('id').eq('id', input.customerId).eq('tenant_id', c.tenantId).is('deleted_at', null).maybeSingle()
  if (ce) return { ok: false, error: 'failed' }
  if (!cust) return { ok: false, error: 'customer_required' }

  const from = cleanAddress(input.from as Partial<LabelAddress>)
  const to = cleanAddress(input.to as Partial<LabelAddress>)
  if (!addressComplete(from)) return { ok: false, error: 'invalid_from' }
  if (!addressComplete(to)) return { ok: false, error: 'invalid_to' }
  const parcel = cleanParcel(input)
  if (!parcel) return { ok: false, error: 'invalid_parcel' }

  const settings = await loadLabelSettings(c.admin, c.tenantId)
  const id = randomUUID()
  let shipment: EpShipment
  try {
    const [toAddr, fromAddr] = await Promise.all([createVerifiedAddress(key, toEp(to)), createVerifiedAddress(key, toEp(from))])
    const toBad = verifyFailure(toAddr.verifications?.delivery)
    if (toBad) return { ok: false, error: 'invalid_to', detail: toBad }
    const fromBad = verifyFailure(fromAddr.verifications?.delivery)
    if (fromBad) return { ok: false, error: 'invalid_from', detail: fromBad }
    shipment = await createShipment(key, {
      toAddressId: toAddr.id, fromAddressId: fromAddr.id, parcel, labelFormat: settings.labelFormat, reference: shipmentReference(id),
    })
  } catch (e) {
    return mapEp(e, 'carrier_error')
  }

  const rates = rateViews(shipment.rates)
  const messages = (shipment.messages || []).map((m) => [m.carrier, m.message].filter(Boolean).join(': ')).filter(Boolean).slice(0, 5)
  if (rates.length === 0) return { ok: false, error: 'no_rates' }

  const { error } = await c.admin.from('shipping_labels').insert({
    id,
    tenant_id: c.tenantId,
    customer_id: input.customerId,
    created_by: c.userId,
    from_name: from.name || null, from_company: from.company || null, from_street1: from.street1,
    from_street2: from.street2 || null, from_city: from.city, from_state: from.state, from_zip: from.zip,
    from_phone: from.phone || null,
    to_name: to.name || null, to_company: to.company || null, to_street1: to.street1,
    to_street2: to.street2 || null, to_city: to.city, to_state: to.state, to_zip: to.zip,
    to_phone: to.phone || null, to_email: to.email || null,
    weight_oz: parcel.weight,
    length_in: parcel.length ?? null, width_in: parcel.width ?? null, height_in: parcel.height ?? null,
    rates: rates.map((r) => ({ id: r.id, carrier: r.carrier, service: r.service, cost_cents: r.costCents, days: r.deliveryDays })),
    label_format: settings.labelFormat,
    easypost_shipment_id: shipment.id,
    easypost_mode: keyMode(key),
  })
  if (error) {
    console.error('[shipping] insert', error.message)
    return { ok: false, error: 'save_failed' }
  }
  return { ok: true, labelId: id, rates, messages }
}

/**
 * Buy the chosen rate. The price comes from EasyPost's own shipment — the
 * browser only names a rate id. The row is CLAIMED first (one buy); a
 * shipment that already has a label (an earlier try that crashed) is
 * recorded, never bought twice.
 */
export async function buyLabel(
  c: ShippingCtx,
  labelId: string,
  rateId: string,
  markupCents: number,
): Promise<{ ok: true; trackingCode: string } | Fail> {
  const key = easyPostKey()
  if (!key) return { ok: false, error: 'not_configured' }
  const { data: claimed, error: ce } = await c.admin.rpc('shipping_label_claim', {
    p_tenant: c.tenantId, p_id: labelId, p_markup: markupCents / 100,
  })
  if (ce) return { ok: false, error: 'failed' }
  const row = ((claimed ?? []) as SyncRow[])[0]
  if (!row) {
    const { data: exists } = await c.admin.from('shipping_labels').select('id').eq('id', labelId).eq('tenant_id', c.tenantId).maybeSingle()
    return { ok: false, error: exists ? 'already_buying' : 'not_found' }
  }
  const release = async () => {
    const { error } = await c.admin.rpc('shipping_label_release', { p_tenant: c.tenantId, p_id: row.id })
    if (error) console.error('[shipping] release', error.message)
  }

  let bought: EpShipment
  try {
    const current = await getShipment(key, row.easypost_shipment_id)
    if (current.postage_label) {
      bought = current
    } else {
      if (!(current.rates || []).some((r) => r.id === rateId)) {
        await release()
        return { ok: false, error: 'rate_not_found' }
      }
      bought = await buyShipment(key, row.easypost_shipment_id, rateId)
    }
  } catch (e) {
    await release()
    return mapEp(e, 'buy_failed')
  }

  try {
    await applyShipment(c.admin, key, row, bought)
  } catch (e) {
    console.error('[shipping] bought, not saved', row.id, e instanceof Error ? e.message : e)
    return { ok: false, error: 'bought_not_saved', detail: bought.tracking_code || bought.id }
  }
  return { ok: true, trackingCode: bought.tracking_code || '' }
}

/** Ask EasyPost to refund an unused label. The customer's money is a sale return. */
export async function voidLabel(c: ShippingCtx, labelId: string): Promise<{ ok: true; status: LabelStatus } | Fail> {
  const key = easyPostKey()
  if (!key) return { ok: false, error: 'not_configured' }
  const { data, error } = await c.admin
    .from('shipping_labels').select(`${SYNC_COLUMNS}, refund_status`).eq('id', labelId).eq('tenant_id', c.tenantId).maybeSingle()
  if (error) return { ok: false, error: 'failed' }
  const row = data as (SyncRow & { refund_status: string | null }) | null
  if (!row) return { ok: false, error: 'not_found' }
  if (!(row.status === 'purchased' && !row.refund_status)) return { ok: false, error: 'void_not_allowed' }
  try {
    const s = await refundShipment(key, row.easypost_shipment_id)
    return { ok: true, status: await applyShipment(c.admin, key, row, s) }
  } catch (e) {
    return mapEp(e, 'void_failed')
  }
}

/** Tracking refresh: re-reads EasyPost (the webhook does it too). */
export async function refreshLabelById(c: ShippingCtx, labelId: string): Promise<{ ok: true; status: LabelStatus } | Fail> {
  const key = easyPostKey()
  if (!key) return { ok: false, error: 'not_configured' }
  const { data, error } = await c.admin.from('shipping_labels').select(SYNC_COLUMNS).eq('id', labelId).eq('tenant_id', c.tenantId).maybeSingle()
  if (error) return { ok: false, error: 'failed' }
  if (!data) return { ok: false, error: 'not_found' }
  try {
    return { ok: true, status: await refreshLabel(c.admin, key, data as SyncRow) }
  } catch (e) {
    return mapEp(e, 'failed')
  }
}

/** A 5-minute link to Sol's copy of the label (or EasyPost's own when the copy failed). */
export async function labelFileUrl(c: ShippingCtx, labelId: string): Promise<{ ok: true; url: string; format: LabelFormat } | Fail> {
  const { data: row, error } = await c.admin
    .from('shipping_labels').select('label_storage_path, label_source_url, label_format, status')
    .eq('id', labelId).eq('tenant_id', c.tenantId).maybeSingle()
  if (error) return { ok: false, error: 'failed' }
  if (!row || !isBought(row.status)) return { ok: false, error: 'not_found' }
  if (row.label_storage_path) {
    const { data } = await c.admin.storage.from(LABEL_BUCKET).createSignedUrl(row.label_storage_path, 300)
    if (data?.signedUrl) return { ok: true, url: data.signedUrl, format: labelFormat(row.label_format) }
  }
  if (row.label_source_url) return { ok: true, url: row.label_source_url, format: labelFormat(row.label_format) }
  return { ok: false, error: 'not_found' }
}

// ── The list ───────────────────────────────────────────────────────────────

export type LabelRow = {
  id: string
  createdAt: string
  customerId: string
  customerName: string
  toName: string
  toPlace: string
  carrier: string | null
  service: string | null
  trackingCode: string | null
  status: LabelStatus
  trackingDetail: string | null
  costCents: number | null
  markupCents: number | null
  totalCents: number | null
  refundStatus: string | null
  hasFile: boolean
  mode: 'test' | 'production'
  /** The live sale it is on (null = not rung up). */
  saleId: string | null
  saleNumber: string | null
}

/** The store's labels, newest first (rated-only rows left out). Throws on a failed read. */
export async function listLabels(admin: Admin, tenantId: string, filter: { status?: string | null } = {}): Promise<LabelRow[]> {
  let q = admin
    .from('shipping_labels')
    .select('id, created_at, customer_id, to_name, to_company, to_city, to_state, carrier, service, tracking_code, status, tracking_status_detail, label_cost, markup, total_charged, refund_status, label_storage_path, label_source_url, easypost_mode, customers(first_name, last_name)')
    .eq('tenant_id', tenantId)
    .not('status', 'in', '(rated,purchasing)')
    .order('created_at', { ascending: false })
    .limit(300)
  if (filter.status) q = q.eq('status', filter.status)
  const { data, error } = await q
  if (error) throw new Error(error.message)
  const rows = data ?? []
  const ids = rows.map((r) => r.id)
  const onSale = new Map<string, { saleId: string; saleNumber: string | null }>()
  if (ids.length) {
    const { data: lines, error: le } = await admin
      .from('sale_items')
      .select('shipping_label_id, sale_id, sales!inner(sale_number, status, voided_at)')
      .eq('tenant_id', tenantId)
      .in('shipping_label_id', ids)
      .is('deleted_at', null)
    if (le) throw new Error(le.message)
    for (const l of lines ?? []) {
      const s = l.sales as unknown as { sale_number: string | null; status: string; voided_at: string | null }
      if (!l.shipping_label_id || s.status === 'voided' || s.voided_at) continue
      onSale.set(l.shipping_label_id, { saleId: l.sale_id, saleNumber: s.sale_number })
    }
  }
  return rows.map((r) => {
    const cust = r.customers as unknown as { first_name: string | null; last_name: string | null } | null
    const sale = onSale.get(r.id)
    return {
      id: r.id,
      createdAt: r.created_at,
      customerId: r.customer_id,
      customerName: [cust?.first_name, cust?.last_name].filter(Boolean).join(' '),
      toName: r.to_name || r.to_company || '',
      toPlace: [r.to_city, r.to_state].filter(Boolean).join(', '),
      carrier: r.carrier,
      service: r.service,
      trackingCode: r.tracking_code,
      status: r.status as LabelStatus,
      trackingDetail: r.tracking_status_detail,
      costCents: moneyToCents(r.label_cost),
      markupCents: moneyToCents(r.markup),
      totalCents: moneyToCents(r.total_charged),
      refundStatus: r.refund_status,
      hasFile: !!(r.label_storage_path || r.label_source_url),
      mode: r.easypost_mode as 'test' | 'production',
      saleId: sale?.saleId ?? null,
      saleNumber: sale?.saleNumber ?? null,
    }
  })
}
