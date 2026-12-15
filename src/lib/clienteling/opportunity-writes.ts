import 'server-only'
import type { Database } from '@/types/database'
import { logAudit } from '@/lib/audit'
import { isOpenStage, opportunityRefusal } from './opportunities'
import { isUuid, staffIds, type ClientelingScope } from './followup-writes'

/**
 * How an opportunity is checked and written (patches/0247; CLAUDE.md rule
 * 68) — the mirror of followup-writes.ts. Every action reads the row, asks
 * the pure `opportunityRefusal`, and writes with a CONDITIONAL update on the
 * stage and owner it just read (which are the ones the page showed), so two
 * people acting at once never overwrite each other and a stale page never
 * acts. `updated_by` is set on every write: the database's events trigger
 * and its closing stamp read it.
 */

type Who = Pick<ClientelingScope, 'tenantId' | 'userId' | 'canManage' | 'admin'>

/** What the page the person pressed the button on showed. */
export type OppExpected = { stage: string; ownerId: string | null }

/** An OPEN opportunity of this store, still as the page showed it, that the person may act on — or why not. */
export async function actableOpportunity(s: Who, opportunityId: string, expected: OppExpected) {
  if (!isUuid(opportunityId)) return { ok: false as const, error: 'not_found' as const }
  if (typeof expected?.stage !== 'string' || (expected.ownerId !== null && !isUuid(expected.ownerId))) {
    return { ok: false as const, error: 'failed' as const }
  }
  const { data: o, error } = await s.admin
    .from('customer_opportunities')
    .select('id, customer_id, stage, owner_id, title')
    .eq('id', opportunityId)
    .eq('tenant_id', s.tenantId)
    .maybeSingle()
  if (error) return { ok: false as const, error: 'failed' as const }
  if (!o) return { ok: false as const, error: 'not_found' as const }
  let activeStaff: Set<string>
  try {
    activeStaff = await staffIds(s.tenantId)
  } catch {
    return { ok: false as const, error: 'failed' as const }
  }
  const refused = opportunityRefusal({
    stage: o.stage,
    ownerId: o.owner_id,
    expectedStage: expected.stage,
    expectedOwnerId: expected.ownerId,
    userId: s.userId,
    canManage: s.canManage,
    activeStaff,
  })
  if (refused) return { ok: false as const, error: refused }
  return { ok: true as const, o, activeStaff }
}

export type OppWriteError = 'failed' | 'opp_closed' | 'opp_changed' | 'bad_link' | 'not_staff'

type Patch = Database['public']['Tables']['customer_opportunities']['Update']

/**
 * The one way an open opportunity is changed. `o` is the row
 * `actableOpportunity` just read. A conditional update that lands on no row
 * answers 'opp_closed' or 'opp_changed', never ok. Audited.
 */
export async function writeOpenOpportunity(
  s: Pick<ClientelingScope, 'tenantId' | 'userId' | 'admin'>,
  o: { id: string; stage: string; owner_id: string | null },
  patch: Patch,
): Promise<{ ok: true } | { ok: false; error: OppWriteError }> {
  let q = s.admin
    .from('customer_opportunities')
    .update({ ...patch, updated_by: s.userId })
    .eq('id', o.id)
    .eq('tenant_id', s.tenantId)
    .eq('stage', o.stage)
  q = o.owner_id === null ? q.is('owner_id', null) : q.eq('owner_id', o.owner_id)
  const { data, error } = await q.select('id')
  if (error) {
    // The guard trigger's refusals (patches/0247).
    if (error.message.includes('customer_opportunity_wrong_link')) return { ok: false, error: 'bad_link' }
    if (error.message.includes('customer_opportunity_owner_not_staff')) return { ok: false, error: 'not_staff' }
    if (error.message.includes('customer_opportunity_closed')) return { ok: false, error: 'opp_closed' }
    console.error('[clienteling] write opportunity', error.message)
    return { ok: false, error: 'failed' }
  }
  if (!data || data.length === 0) {
    const { data: now, error: nowErr } = await s.admin
      .from('customer_opportunities')
      .select('stage')
      .eq('id', o.id)
      .eq('tenant_id', s.tenantId)
      .maybeSingle()
    if (nowErr) return { ok: false, error: 'failed' }
    return { ok: false, error: now && isOpenStage(now.stage) ? 'opp_changed' : 'opp_closed' }
  }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'update',
    tableName: 'customer_opportunities',
    recordId: o.id,
    changes: { from_stage: o.stage, from_owner: o.owner_id, ...patch },
  })
  return { ok: true }
}
