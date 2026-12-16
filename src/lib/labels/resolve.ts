/**
 * Resolve a scanned code to a record in the active tenant. Server-only;
 * callers gate with requireStaff() first. Pure parsing lives in scan.ts.
 *
 * RFID (patches/0261): every hex code of 8–64 characters is looked up in the
 * tag table FIRST (service role — the caller has already checked the person):
 * a linked tag answers as its piece / pledged item (viaTag). Otherwise today's
 * parsing. A tag ID nobody can place answers 'none' with why (tag).
 */

import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { parseScan, tagIdOf } from './scan'
import { resolveTags } from '@/lib/rfid/server'
import type { RetireReason } from '@/lib/rfid/tags'

type Db = SupabaseClient<Database>

export type ResolvedScan =
  | {
      kind: 'inventory'
      id: string
      sku: string
      description: string
      status: Database['public']['Enums']['inventory_status']
      list_price: number | null
      category: Database['public']['Enums']['inventory_category']
      href: string
      /** Read through its RFID tag. */
      viaTag?: boolean
    }
  | { kind: 'collateral'; loanId: string; ticketNumber: string; position: number; href: string; viaTag?: boolean }
  | { kind: 'repair'; ticketId: string; ticketNumber: string; href: string }
  | { kind: 'pawn'; loanId: string; ticketNumber: string; href: string }
  /** The pickup QR of a ready-for-pickup email, or a WO- number (src/lib/store/pickup-code.ts). */
  | { kind: 'online_order'; orderId: string; orderNumber: string; href: string }
  | {
      kind: 'none'
      code: string
      /** A tag ID: not linked here ('unknown'), or no longer naming its piece. */
      tag?: { status: 'unknown' | 'retired' | 'lost'; reason: RetireReason | null }
    }

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (m) => `\\${m}`)
}

export async function resolveScan(supabase: Db, tenantId: string, raw: string): Promise<ResolvedScan> {
  const parsed = parseScan(raw)
  const code = raw.trim()
  if (parsed.kind === 'empty') return { kind: 'none', code }

  // A tag first (any 8–64 hex code, digits-only ones included).
  const tagId = tagIdOf(raw)
  let tagMiss: { status: 'unknown' | 'retired' | 'lost'; reason: RetireReason | null } | undefined
  if (tagId) {
    const [hit] = await resolveTags(tenantId, [tagId])
    if (hit && hit.status === 'active') {
      if (hit.inventoryItemId) {
        const viaTag = await inventoryById(supabase, tenantId, hit.inventoryItemId)
        if (viaTag) return { ...viaTag, viaTag: true }
      } else if (hit.collateralItemId && hit.loanId) {
        const c = await collateralById(supabase, tenantId, hit.collateralItemId)
        if (c) return { ...c, viaTag: true }
      }
    } else if (hit) {
      tagMiss = { status: hit.status === 'active' ? 'unknown' : hit.status, reason: hit.retireReason }
    }
  }
  const none = (): ResolvedScan =>
    parsed.kind === 'rfid' ? { kind: 'none', code, tag: tagMiss ?? { status: 'unknown', reason: null } } : { kind: 'none', code }

  if (parsed.kind === 'collateral') {
    const { data: loan } = await supabase
      .from('loans')
      .select('id, ticket_number')
      .eq('tenant_id', tenantId)
      .eq('ticket_number', parsed.ticketNumber)
      .is('deleted_at', null)
      .maybeSingle()
    if (!loan) return { kind: 'none', code }
    const { data: item } = await supabase
      .from('loan_collateral_items')
      .select('id')
      .eq('tenant_id', tenantId)
      .eq('loan_id', loan.id)
      .eq('position', parsed.position - 1)
      .is('deleted_at', null)
      .maybeSingle()
    if (!item) return { kind: 'none', code }
    return {
      kind: 'collateral',
      loanId: loan.id,
      ticketNumber: parsed.ticketNumber,
      position: parsed.position,
      href: `/pawn/${loan.id}`,
    }
  }

  if (parsed.kind === 'online_order') {
    // This shop's order only (tenant filter + RLS): a code from another shop finds nothing.
    let sel = supabase.from('online_orders').select('id, order_number').eq('tenant_id', tenantId)
    sel = parsed.orderId ? sel.eq('id', parsed.orderId) : sel.eq('order_number', parsed.orderNumber ?? '')
    const { data: o } = await sel.limit(1).maybeSingle()
    if (!o) return { kind: 'none', code }
    return { kind: 'online_order', orderId: o.id, orderNumber: o.order_number, href: `/pos/online-orders/${o.id}` }
  }

  if (parsed.kind === 'repair') {
    const { data: t } = await supabase
      .from('repair_tickets')
      .select('id, ticket_number')
      .eq('tenant_id', tenantId)
      .eq('ticket_number', parsed.ticketNumber)
      .is('deleted_at', null)
      .maybeSingle()
    if (!t) return { kind: 'none', code }
    return { kind: 'repair', ticketId: t.id, ticketNumber: parsed.ticketNumber, href: `/repair/${t.id}` }
  }

  if (parsed.kind === 'pawn') {
    // PT-15664 is also the envelope of imported ticket 15664 (pawnTicketCode).
    const digits = parsed.ticketNumber.slice(3)
    const { data: loan } = await supabase
      .from('loans')
      .select('id, ticket_number')
      .eq('tenant_id', tenantId)
      .in('ticket_number', [parsed.ticketNumber, digits])
      .is('deleted_at', null)
      .limit(1)
      .maybeSingle()
    if (!loan) return { kind: 'none', code }
    return { kind: 'pawn', loanId: loan.id, ticketNumber: loan.ticket_number ?? parsed.ticketNumber, href: `/pawn/${loan.id}` }
  }

  const cols = 'id, sku, description, status, list_price, category'
  let { data: item } = await supabase
    .from('inventory_items')
    .select(cols)
    .eq('tenant_id', tenantId)
    .ilike('sku', escapeLike(parsed.kind === 'rfid' ? code : parsed.sku))
    .is('deleted_at', null)
    .limit(1)
    .maybeSingle()
  if (!item) {
    // Tags printed by the shop's previous system (e.g. Lightspeed) carry
    // that system's SKU, kept in legacy_code by the importer. Checked BEFORE
    // sku_number: a numeric legacy SKU like 12619 would otherwise open
    // whatever item has sku_number 12619. Several identical pieces share one
    // legacy code, so a sellable one wins.
    ;({ data: item } = await supabase
      .from('inventory_items')
      .select(cols)
      .eq('tenant_id', tenantId)
      .ilike('legacy_code', escapeLike(code))
      .is('deleted_at', null)
      .order('status', { ascending: true })
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle())
  }
  if (!item && parsed.kind === 'inventory' && parsed.skuNumber) {
    ;({ data: item } = await supabase
      .from('inventory_items')
      .select(cols)
      .eq('tenant_id', tenantId)
      .eq('sku_number', parsed.skuNumber)
      .is('deleted_at', null)
      .limit(1)
      .maybeSingle())
  }
  if (!item) return none()
  return {
    kind: 'inventory',
    id: item.id,
    sku: item.sku,
    description: item.description,
    status: item.status,
    list_price: item.list_price == null ? null : Number(item.list_price),
    category: item.category,
    href: `/inventory/${item.id}`,
  }
}

/** A piece of this store by id, shaped as a scan result. */
async function inventoryById(supabase: Db, tenantId: string, id: string): Promise<Extract<ResolvedScan, { kind: 'inventory' }> | null> {
  const { data: item } = await supabase
    .from('inventory_items')
    .select('id, sku, description, status, list_price, category')
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle()
  if (!item) return null
  return {
    kind: 'inventory',
    id: item.id,
    sku: item.sku,
    description: item.description,
    status: item.status,
    list_price: item.list_price == null ? null : Number(item.list_price),
    category: item.category,
    href: `/inventory/${item.id}`,
  }
}

/** A pledged item of this store by id, shaped as a scan result. */
async function collateralById(supabase: Db, tenantId: string, id: string): Promise<Extract<ResolvedScan, { kind: 'collateral' }> | null> {
  const { data: c } = await supabase
    .from('loan_collateral_items')
    .select('id, position, loan_id, loans!inner(ticket_number, deleted_at)')
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle()
  const loan = c?.loans as { ticket_number: string | null; deleted_at: string | null } | null | undefined
  if (!c || !loan || loan.deleted_at) return null
  return {
    kind: 'collateral',
    loanId: c.loan_id,
    ticketNumber: loan.ticket_number ?? '',
    position: c.position + 1,
    href: `/pawn/${c.loan_id}`,
  }
}
