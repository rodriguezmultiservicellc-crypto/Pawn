/**
 * FFL gun log (patches/0153-0154) — server reads. The four ffl_* tables have
 * RLS on with NO policy: they are read here with the admin client, only
 * after fflContext() checked the role and the shop's switch.
 */

import 'server-only'
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requireRoleInTenant } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { FFL_CORRECT_ROLES, FFL_ROLES } from './firearm'

export const FFL_DOCUMENTS_BUCKET = 'ffl-documents'

/** Staff of a shop with firearms turned on (tenants.has_firearms). */
export async function fflContext() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const tenantId = ctx.tenantId
  const { userId } = await requireRoleInTenant(tenantId, FFL_ROLES)
  const { data: t } = await createAdminClient()
    .from('tenants')
    .select('has_firearms, ffl_number, ffl_license_type, ffl_expires_on')
    .eq('id', tenantId)
    .maybeSingle()
  if (!t?.has_firearms) redirect('/dashboard')
  const role = ctx.tenantRole ?? ''
  return {
    tenantId,
    userId,
    role,
    canCorrect: (FFL_CORRECT_ROLES as readonly string[]).includes(role),
    isOwner: role === 'owner' || role === 'chain_admin',
    license: { number: t.ffl_number, type: t.ffl_license_type, expiresOn: t.ffl_expires_on },
  }
}

export type BookLine = {
  id: string
  line: number
  manufacturer: string | null
  importer: string | null
  model: string | null
  serial: string | null
  type: string | null
  caliber: string | null
  acquiredOn: string
  acqKind: string
  acqName: string
  acqAddress: string | null
  acqFfl: string | null
  acqLoanId: string | null
  acqTransferId: string | null
  inventoryItemId: string | null
  disposedOn: string | null
  dispKind: string | null
  dispName: string | null
  dispAddress: string | null
  dispFfl: string | null
  form4473: string | null
  nics: string | null
  dispSaleId: string | null
  dispTransferId: string | null
  voidedAt: string | null
  voidReason: string | null
  corrections: number
}

const BOOK_COLS =
  'id, line_number, manufacturer, importer, model, serial_number, firearm_type, caliber, acquired_on, acq_kind, acq_name, acq_address, acq_ffl_number, acq_loan_id, acq_transfer_id, inventory_item_id, disposed_on, disp_kind, disp_name, disp_address, disp_ffl_number, form_4473_number, nics_transaction_number, disp_sale_id, disp_transfer_id, voided_at, void_reason'

/**
 * The book, newest line first. `open` = still in the shop's possession.
 * `q` matches serial, manufacturer, model or either party's name. Pages
 * past the API's 1,000-row default.
 */
export async function loadBook(tenantId: string, opts: { open?: boolean; q?: string } = {}): Promise<BookLine[]> {
  const admin = createAdminClient()
  const rows: Array<Record<string, unknown>> = []
  const q = (opts.q ?? '').trim().replace(/[%_,()]/g, ' ').trim()
  for (let from = 0; ; from += 1000) {
    let query = admin.from('ffl_book').select(BOOK_COLS).eq('tenant_id', tenantId)
    if (opts.open) query = query.is('disposed_on', null).is('voided_at', null)
    if (q) {
      const like = `%${q}%`
      query = query.or(
        `serial_number.ilike.${like},manufacturer.ilike.${like},model.ilike.${like},acq_name.ilike.${like},disp_name.ilike.${like}`,
      )
    }
    const { data, error } = await query.order('line_number', { ascending: false }).range(from, from + 999)
    if (error) throw new Error(error.message)
    rows.push(...(data ?? []))
    if (!data || data.length < 1000) break
  }
  const ids = rows.map((r) => r.id as string)
  const counts = new Map<string, number>()
  for (let i = 0; i < ids.length; i += 300) {
    const { data } = await admin.from('ffl_book_corrections').select('book_id').in('book_id', ids.slice(i, i + 300))
    for (const c of data ?? []) counts.set(c.book_id, (counts.get(c.book_id) ?? 0) + 1)
  }
  return rows.map((r) => ({
    id: r.id as string,
    line: r.line_number as number,
    manufacturer: r.manufacturer as string | null,
    importer: r.importer as string | null,
    model: r.model as string | null,
    serial: r.serial_number as string | null,
    type: r.firearm_type as string | null,
    caliber: r.caliber as string | null,
    acquiredOn: r.acquired_on as string,
    acqKind: r.acq_kind as string,
    acqName: r.acq_name as string,
    acqAddress: r.acq_address as string | null,
    acqFfl: r.acq_ffl_number as string | null,
    acqLoanId: r.acq_loan_id as string | null,
    acqTransferId: r.acq_transfer_id as string | null,
    inventoryItemId: r.inventory_item_id as string | null,
    disposedOn: r.disposed_on as string | null,
    dispKind: r.disp_kind as string | null,
    dispName: r.disp_name as string | null,
    dispAddress: r.disp_address as string | null,
    dispFfl: r.disp_ffl_number as string | null,
    form4473: r.form_4473_number as string | null,
    nics: r.nics_transaction_number as string | null,
    dispSaleId: r.disp_sale_id as string | null,
    dispTransferId: r.disp_transfer_id as string | null,
    voidedAt: r.voided_at as string | null,
    voidReason: r.void_reason as string | null,
    corrections: counts.get(r.id as string) ?? 0,
  }))
}

export type BookCorrection = { field: string; oldValue: string | null; newValue: string | null; reason: string; at: string }

export async function loadCorrections(tenantId: string, bookId: string): Promise<BookCorrection[]> {
  const { data } = await createAdminClient()
    .from('ffl_book_corrections')
    .select('field, old_value, new_value, reason, created_at')
    .eq('tenant_id', tenantId)
    .eq('book_id', bookId)
    .order('created_at')
  return (data ?? []).map((c) => ({ field: c.field, oldValue: c.old_value, newValue: c.new_value, reason: c.reason, at: c.created_at }))
}

export type TransferRow = {
  id: string
  number: string
  date: string
  ffl: string
  name: string
  address: string
  carrier: string | null
  tracking: string | null
  hasLicenseCopy: boolean
  guns: Array<{ manufacturer: string | null; model: string | null; serial: string | null }>
}

export async function loadTransfers(tenantId: string, direction: 'in' | 'out'): Promise<TransferRow[]> {
  const admin = createAdminClient()
  const { data } = await admin
    .from('ffl_transfers')
    .select('id, transfer_number, transfer_date, other_ffl_number, other_name, other_address, carrier, tracking_number, license_copy_path')
    .eq('tenant_id', tenantId)
    .eq('direction', direction)
    .order('created_at', { ascending: false })
    .limit(200)
  const ids = (data ?? []).map((t) => t.id)
  const col = direction === 'in' ? 'acq_transfer_id' : 'disp_transfer_id'
  const { data: lines } = ids.length
    ? await admin.from('ffl_book').select(`${col}, manufacturer, model, serial_number`).in(col, ids)
    : { data: [] }
  const byTransfer = new Map<string, TransferRow['guns']>()
  for (const l of (lines ?? []) as Array<Record<string, string | null>>) {
    const key = l[col] as string
    const list = byTransfer.get(key) ?? []
    list.push({ manufacturer: l.manufacturer, model: l.model, serial: l.serial_number })
    byTransfer.set(key, list)
  }
  return (data ?? []).map((t) => ({
    id: t.id,
    number: t.transfer_number,
    date: t.transfer_date,
    ffl: t.other_ffl_number,
    name: t.other_name,
    address: t.other_address,
    carrier: t.carrier,
    tracking: t.tracking_number,
    hasLicenseCopy: !!t.license_copy_path,
    guns: byTransfer.get(t.id) ?? [],
  }))
}

export type StockFirearm = { id: string; sku: string; description: string; serial: string | null }

/** Firearms in stock that can ship out (available, on the book, not reserved). */
export async function loadStockFirearms(tenantId: string): Promise<StockFirearm[]> {
  const admin = createAdminClient()
  const { data: open } = await admin
    .from('ffl_book')
    .select('inventory_item_id')
    .eq('tenant_id', tenantId)
    .is('disposed_on', null)
    .is('voided_at', null)
    .not('inventory_item_id', 'is', null)
  const ids = (open ?? []).map((o) => o.inventory_item_id as string)
  if (ids.length === 0) return []
  const out: StockFirearm[] = []
  for (let i = 0; i < ids.length; i += 300) {
    const { data } = await admin
      .from('inventory_items')
      .select('id, sku, description, serial_number')
      .in('id', ids.slice(i, i + 300))
      .eq('status', 'available')
      .is('reserved_order_id', null)
      .is('deleted_at', null)
    for (const r of data ?? []) out.push({ id: r.id, sku: r.sku, description: r.description, serial: r.serial_number })
  }
  return out.sort((a, b) => a.sku.localeCompare(b.sku))
}

/**
 * A pawn ticket's firearm state for redemption (patches/0158): does it still
 * have a firearm in pawn on the book, and is the pledgor's 4473 + NICS
 * recorded (unused)? Redeeming needs `ready` whenever `hasFirearm`.
 */
export async function loanFirearmCheck(
  tenantId: string,
  loanId: string,
): Promise<{ hasFirearm: boolean; recorded: { form4473: string; nics: string } | null }> {
  const admin = createAdminClient()
  const [{ count }, { data: check }] = await Promise.all([
    admin
      .from('ffl_book')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .eq('acq_loan_id', loanId)
      .is('disposed_on', null)
      .is('voided_at', null)
      .is('inventory_item_id', null),
    admin
      .from('ffl_redemption_checks')
      .select('form_4473_number, nics_transaction_number')
      .eq('tenant_id', tenantId)
      .eq('loan_id', loanId)
      .is('used_at', null)
      .order('checked_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])
  return {
    hasFirearm: (count ?? 0) > 0,
    recorded: check ? { form4473: check.form_4473_number, nics: check.nics_transaction_number } : null,
  }
}

/** True when redeeming this ticket would be refused for a missing 4473 / NICS. */
export async function needsFirearmCheck(tenantId: string, loanId: string): Promise<boolean> {
  const c = await loanFirearmCheck(tenantId, loanId)
  return c.hasFirearm && !c.recorded
}

/** Open book lines of a pawn ticket still in pawn (for Release firearm). */
export async function loadLoanFirearms(tenantId: string, loanId: string) {
  const { data } = await createAdminClient()
    .from('ffl_book')
    .select('id, line_number, manufacturer, model, serial_number, disposed_on, disp_kind, form_4473_number, voided_at')
    .eq('tenant_id', tenantId)
    .eq('acq_loan_id', loanId)
    .order('line_number')
  return data ?? []
}
