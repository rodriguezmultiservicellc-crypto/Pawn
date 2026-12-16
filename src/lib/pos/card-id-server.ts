import 'server-only'

import { createAdminClient } from '@/lib/supabase/admin'
import { loadTenantRules } from '@/lib/jurisdictions/load'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import { logAudit } from '@/lib/audit'
import {
  CARD_ID_CUSTOMER_COLUMNS,
  CARD_ID_OVERRIDE_MINUTES,
  cardIdEvidence,
  cardIdMissing,
  cardIdNeed,
  cardIdRefusalCode,
  limitsOf,
  overrideCovers,
  toCents,
  type CardIdCustomer,
  type CardIdKind,
  type CardIdLimits,
} from './card-id'

/**
 * Card payments over the store's ID limit (patches/0284). EVERY counter path
 * that takes a card — the reader, the card machine, a card payment type, the
 * card part of a split — calls `cardIdGate` AFTER its permission check and
 * BEFORE it charges or records the card, and `recordCardIdCheck` once the
 * payment (or the reader request) is written. The table has RLS on and NO
 * policy: everything here runs with the service role after the caller's check.
 */

export type CardIdPass =
  | { how: 'id_on_file'; kind: CardIdKind; cents: number; limits: CardIdLimits; customer: CardIdCustomer; idScanPaths: string[] }
  | { how: 'override'; kind: CardIdKind; cents: number; overrideId: string }

export type CardIdGate = { ok: true; pass: CardIdPass | null } | { ok: false; error: string }

/** The store's two limits. A failed read THROWS — never "no limit" (rule 53). */
export async function loadCardIdLimits(tenantId: string): Promise<CardIdLimits> {
  const { data, error } = await createAdminClient()
    .from('settings')
    .select('card_id_min_amount, card_details_min_amount')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (error) throw new Error(`card_id_limits_read: ${error.message}`)
  return limitsOf(data)
}

async function loadCustomer(tenantId: string, customerId: string): Promise<CardIdCustomer | null> {
  const { data, error } = await createAdminClient()
    .from('customers')
    .select(CARD_ID_CUSTOMER_COLUMNS)
    .eq('tenant_id', tenantId)
    .eq('id', customerId)
    .is('deleted_at', null)
    .maybeSingle<CardIdCustomer>()
  if (error) throw new Error(`card_id_customer_read: ${error.message}`)
  return data ?? null
}

async function idScanPaths(tenantId: string, customerId: string): Promise<string[]> {
  const { data, error } = await createAdminClient()
    .from('customer_documents')
    .select('storage_path')
    .eq('tenant_id', tenantId)
    .eq('customer_id', customerId)
    .eq('kind', 'id_scan')
    .is('deleted_at', null)
    .is('purged_at', null)
    .order('created_at', { ascending: false })
    .limit(4)
  if (error) throw new Error(`card_id_docs_read: ${error.message}`)
  return (data ?? []).map((d) => d.storage_path)
}

async function shopToday(tenantId: string): Promise<string> {
  return todayInTimezone((await loadTenantRules(createAdminClient(), tenantId)).timezone)
}

/**
 * May this card amount be taken? Under the limit (or no limit) = yes, nothing
 * to keep. Over it: the customer's ID on file and current (and phone +
 * address over the second limit), or an unused override this person asked
 * for. Otherwise the refusal code for <CardIdNotice>.
 */
export async function cardIdGate(args: {
  tenantId: string
  userId: string
  kind: CardIdKind
  customerId: string | null | undefined
  cardAmount: number | string
}): Promise<CardIdGate> {
  const cents = toCents(args.cardAmount)
  if (!Number.isFinite(cents) || cents <= 0) return { ok: true, pass: null }
  const limits = await loadCardIdLimits(args.tenantId)
  const need = cardIdNeed(cents, limits)
  if (need === 'none') return { ok: true, pass: null }

  const customerId = args.customerId || null
  const customer = customerId ? await loadCustomer(args.tenantId, customerId) : null
  const missing = cardIdMissing(need, customer, await shopToday(args.tenantId))
  if (missing.length === 0 && customer) {
    return {
      ok: true,
      pass: { how: 'id_on_file', kind: args.kind, cents, limits, customer, idScanPaths: await idScanPaths(args.tenantId, customer.id) },
    }
  }

  const since = new Date(Date.now() - CARD_ID_OVERRIDE_MINUTES * 60_000).toISOString()
  const { data, error } = await createAdminClient()
    .from('card_id_checks')
    .select('id, kind, customer_id, card_amount, used_at, created_at')
    .eq('tenant_id', args.tenantId)
    .eq('how', 'override')
    .eq('checked_by', args.userId)
    .is('used_at', null)
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(10)
  if (error) throw new Error(`card_id_override_read: ${error.message}`)
  const now = Date.now()
  const o = (data ?? []).find((r) => overrideCovers(r, { kind: args.kind, customerId: customer ? customerId : null, cents }, now))
  if (o) return { ok: true, pass: { how: 'override', kind: args.kind, cents, overrideId: o.id } }

  return {
    ok: false,
    error: cardIdRefusalCode({ kind: args.kind, cents, customerId: customer ? customerId : null, missing, need }),
  }
}

/**
 * Keep the evidence once the payment (or the reader request) is written.
 * Never throws — the money already moved; a failure is logged and audited so
 * the store knows the evidence is missing.
 */
export async function recordCardIdCheck(args: {
  tenantId: string
  userId: string
  pass: CardIdPass | null
  recordId: string | null
  paymentRef: string | null
}): Promise<void> {
  const p = args.pass
  if (!p) return
  const admin = createAdminClient()
  const at = new Date().toISOString()
  try {
    if (p.how === 'override') {
      const { error } = await admin
        .from('card_id_checks')
        .update({ used_at: at, record_id: args.recordId, payment_ref: args.paymentRef })
        .eq('id', p.overrideId)
        .eq('tenant_id', args.tenantId)
        .is('used_at', null)
      if (error) throw new Error(error.message)
      return
    }
    const { error } = await admin.from('card_id_checks').insert({
      tenant_id: args.tenantId,
      kind: p.kind,
      card_amount: p.cents / 100,
      id_limit: (p.limits.idCents ?? 0) / 100,
      details_limit: p.limits.detailsCents != null ? p.limits.detailsCents / 100 : null,
      how: 'id_on_file',
      customer_id: p.customer.id,
      evidence: cardIdEvidence(p.customer, { idScanPaths: p.idScanPaths }) as never,
      checked_by: args.userId,
      record_id: args.recordId,
      payment_ref: args.paymentRef,
      used_at: at,
    })
    if (error) throw new Error(error.message)
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    console.error('[card-id] evidence not kept', message)
    await logAudit({
      tenantId: args.tenantId,
      userId: args.userId,
      action: 'card_id_evidence_failed',
      tableName: 'card_id_checks',
      recordId: args.recordId ?? args.tenantId,
      changes: { kind: p.kind, card_amount: p.cents / 100, how: p.how, payment_ref: args.paymentRef, error: message.slice(0, 200) },
    })
  }
}
