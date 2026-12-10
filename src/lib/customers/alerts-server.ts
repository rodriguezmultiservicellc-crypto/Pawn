/**
 * Customer alerts on the server (patches/0222). Both tables have RLS on and
 * NO policy: everything here uses the service role, so every caller checks
 * the person first (requireStaff / requirePermission) — rule 10.
 */

import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { chainFlagsForCustomer, type ChainFlagView } from '@/lib/customers/chain-flags-server'
import {
  ALERT_KINDS,
  ALERT_OVERRIDE_MINUTES,
  blockingFor,
  isBlocked,
  overrideCovers,
  type AlertKind,
  type Blocking,
  type CustomerAlert,
} from '@/lib/customers/alerts'

export type CustomerAlertState = {
  /** The store's own alerts, then the chain warnings (chain set). */
  alerts: CustomerAlert[]
  banned: boolean
  bannedReason: string | null
  /** Chain warnings (patches/0224): null for a standalone store. */
  chain: { chainId: string; approved: ChainFlagView[]; filedHere: ChainFlagView[] } | null
}

/** A customer's standing alerts + ban. A failed read throws — never "no alerts". */
export async function loadCustomerAlerts(tenantId: string, customerId: string): Promise<CustomerAlertState> {
  const admin = createAdminClient()
  const [{ data: rows, error }, { data: cust, error: cErr }] = await Promise.all([
    admin
      .from('customer_alerts')
      .select('id, body, blocks, applies_to, created_at, created_by')
      .eq('tenant_id', tenantId)
      .eq('customer_id', customerId)
      .is('removed_at', null)
      .order('created_at', { ascending: false }),
    admin
      .from('customers')
      .select('is_banned, banned_reason')
      .eq('tenant_id', tenantId)
      .eq('id', customerId)
      .maybeSingle(),
  ])
  if (error || cErr) throw new Error(`customer_alerts_read: ${(error ?? cErr)!.message}`)
  const chain = await chainFlagsForCustomer(tenantId, customerId)
  const ids = [...new Set((rows ?? []).map((r) => r.created_by).filter((v): v is string => !!v))]
  const { data: people } = ids.length
    ? await admin.from('profiles').select('id, full_name, username, email').in('id', ids)
    : { data: [] }
  const name = new Map((people ?? []).map((p) => [p.id, p.full_name || p.username || p.email || null]))
  return {
    alerts: [
      ...(rows ?? []).map((r) => ({
        id: r.id,
        body: r.body,
        blocks: r.blocks,
        applies_to: r.applies_to ?? [],
        created_at: r.created_at,
        created_by_name: r.created_by ? (name.get(r.created_by) ?? null) : null,
      })),
      ...chain.approved.map((f) => ({
        id: f.id,
        body: f.reason,
        blocks: true,
        applies_to: [...ALERT_KINDS],
        created_at: f.created_at,
        created_by_name: f.flagged_by_name,
        chain: { store: f.source_store },
      })),
    ],
    banned: cust?.is_banned === true,
    bannedReason: cust?.banned_reason ?? null,
    chain: chain.chainId ? { chainId: chain.chainId, approved: chain.approved, filedHere: chain.filedHere } : null,
  }
}

export async function blockingNow(tenantId: string, customerId: string, kind: AlertKind): Promise<Blocking> {
  const s = await loadCustomerAlerts(tenantId, customerId)
  return blockingFor(s.alerts, s.banned, kind)
}

export type AlertGate = { ok: true; overrideId: string | null } | { ok: false; error: 'customer_alert_blocked' }

/**
 * Every server action that writes a pawn, buy, layaway, sale or repair ticket
 * for a customer calls this AFTER its permission check and BEFORE it writes.
 * Blocked = refused unless an override (customer_alert_overrides) asked by
 * THIS person, for this customer and this kind of transaction, still covers
 * what blocks now (overrideCovers: unused, 30 minutes). The picker's popup
 * writes it; no form carries it. After the transaction is written, call
 * `markOverrideUsed` with its id.
 */
export async function customerAlertGate(args: {
  tenantId: string
  customerId: string | null | undefined
  kind: AlertKind
  userId: string
}): Promise<AlertGate> {
  if (!args.customerId) return { ok: true, overrideId: null }
  const now = await blockingNow(args.tenantId, args.customerId, args.kind)
  if (!isBlocked(now)) return { ok: true, overrideId: null }
  const since = new Date(Date.now() - ALERT_OVERRIDE_MINUTES * 60_000).toISOString()
  const { data, error } = await createAdminClient()
    .from('customer_alert_overrides')
    .select('id, kind, alert_ids, banned, used_at, created_at')
    .eq('tenant_id', args.tenantId)
    .eq('customer_id', args.customerId)
    .eq('kind', args.kind)
    .eq('requested_by', args.userId)
    .is('used_at', null)
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(5)
  if (error) throw new Error(`customer_alert_override_read: ${error.message}`)
  const o = (data ?? []).find((r) => overrideCovers({ ...r, alert_ids: r.alert_ids ?? [] }, now, args.kind))
  return o ? { ok: true, overrideId: o.id } : { ok: false, error: 'customer_alert_blocked' }
}

/** Stamp an override with the transaction it let through (once). */
export async function markOverrideUsed(tenantId: string, overrideId: string | null, recordId: string): Promise<void> {
  if (!overrideId) return
  const { error } = await createAdminClient()
    .from('customer_alert_overrides')
    .update({ used_at: new Date().toISOString(), record_id: recordId })
    .eq('id', overrideId)
    .eq('tenant_id', tenantId)
    .is('used_at', null)
  if (error) console.error('[customer-alerts] mark used', error.message)
}
