'use server'

import { revalidatePath } from 'next/cache'
import { logAudit } from '@/lib/audit'
import { mayAssignFollowupTo } from '@/lib/clienteling/followups'
import { clientelingScope as scope, isUuid as uuid, staffIds } from '@/lib/clienteling/followup-writes'
import {
  canMoveStage,
  cleanLostReason,
  cleanOpportunity,
  isOpenStage,
  type LostReasonError,
  type OpportunityError,
} from '@/lib/clienteling/opportunities'
import { actableOpportunity, writeOpenOpportunity, type OppWriteError } from '@/lib/clienteling/opportunity-writes'
import { loadOpportunityLinks, type OpportunityLinks } from '@/lib/clienteling/opportunities-server'

/**
 * Opportunities of the Sales CRM (patches/0247; CLAUDE.md rule 68). Every
 * action: 'clienteling.use' first, then the store's switch, then the record
 * is in this store, then the write (service role: the table has no policy).
 *
 * Every action on an EXISTING opportunity takes `expectedStage` and
 * `expectedOwnerId` — what the page showed — and refuses 'opp_closed', then
 * 'opp_changed', then 'not_allowed' before it writes; the write is a
 * conditional update on both (writeOpenOpportunity).
 */

export type OpportunityActionError = 'off' | 'not_found' | 'not_allowed' | 'not_staff' | 'bad_stage' | OppWriteError
type Result<E extends string = never> = { ok: true } | { ok: false; error: OpportunityActionError | E }

type Expected = { opportunityId: string; expectedStage: string; expectedOwnerId: string | null }

function refresh(customerId: string) {
  revalidatePath('/clienteling')
  revalidatePath('/clienteling/pipeline')
  revalidatePath('/clienteling/team')
  revalidatePath(`/customers/${customerId}`)
  revalidatePath(`/customers/${customerId}/sales-crm`)
}

export async function addOpportunityAction(input: {
  customerId: string
  title: string
  kind: string
  source: string
  estimated_value: string
  expected_on: string
  ownerId: string | null
}): Promise<Result<OpportunityError>> {
  const s = await scope()
  if (!s.ok) return s
  if (!uuid(input.customerId)) return { ok: false, error: 'not_found' }
  const clean = cleanOpportunity(input)
  if (!clean.ok) return clean
  const owner = input.ownerId
  if (owner !== null && !uuid(owner)) return { ok: false, error: 'not_staff' }

  const { data: customer, error: cErr } = await s.admin
    .from('customers')
    .select('id, salesperson_id')
    .eq('id', input.customerId)
    .eq('tenant_id', s.tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (cErr) return { ok: false, error: 'failed' }
  if (!customer) return { ok: false, error: 'not_found' }
  // The same rule as a follow-up: yourself, nobody, the customer's salesperson — anyone for a manager.
  if (!mayAssignFollowupTo({ to: owner, userId: s.userId, customerSalesperson: customer.salesperson_id, canManage: s.canManage })) {
    return { ok: false, error: 'not_allowed' }
  }
  if (owner !== null && owner !== s.userId) {
    try {
      if (!(await staffIds(s.tenantId)).has(owner)) return { ok: false, error: 'not_staff' }
    } catch {
      return { ok: false, error: 'failed' }
    }
  }

  const { data, error } = await s.admin
    .from('customer_opportunities')
    .insert({
      tenant_id: s.tenantId,
      customer_id: customer.id,
      ...clean.value,
      owner_id: owner,
      created_by: s.userId,
      updated_by: s.userId,
    })
    .select('id')
    .single()
  if (error || !data) {
    if (error?.message.includes('customer_opportunity_owner_not_staff')) return { ok: false, error: 'not_staff' }
    // The customer was deleted (or merged away) since it was read.
    if (error?.message.includes('customer_opportunity_wrong_store')) return { ok: false, error: 'not_found' }
    console.error('[clienteling] add opportunity', error?.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'create',
    tableName: 'customer_opportunities',
    recordId: data.id,
    changes: { customer_id: customer.id, ...clean.value, owner_id: owner },
  })
  refresh(customer.id)
  return { ok: true }
}

/** What it is, its value and its day — while it is open. */
export async function updateOpportunityAction(
  input: Expected & { title: string; kind: string; source: string; estimated_value: string; expected_on: string },
): Promise<Result<OpportunityError>> {
  const s = await scope()
  if (!s.ok) return s
  const clean = cleanOpportunity(input)
  if (!clean.ok) return clean
  const a = await actableOpportunity(s, input.opportunityId, { stage: input.expectedStage, ownerId: input.expectedOwnerId })
  if (!a.ok) return a
  const w = await writeOpenOpportunity(s, a.o, clean.value)
  if (!w.ok) return w
  refresh(a.o.customer_id)
  return { ok: true }
}

/** To another OPEN stage. `quoteId` is kept only when it moves to Quote given. */
export async function moveOpportunityAction(input: Expected & { to: string; quoteId: string | null }): Promise<Result> {
  const s = await scope()
  if (!s.ok) return s
  if (!isOpenStage(input.to)) return { ok: false, error: 'bad_stage' }
  if (input.quoteId !== null && !uuid(input.quoteId)) return { ok: false, error: 'bad_link' }
  const a = await actableOpportunity(s, input.opportunityId, { stage: input.expectedStage, ownerId: input.expectedOwnerId })
  if (!a.ok) return a
  if (!canMoveStage(a.o.stage, input.to)) return { ok: false, error: 'bad_stage' }
  const w = await writeOpenOpportunity(s, a.o, {
    stage: input.to,
    ...(input.to === 'quoted' && input.quoteId ? { custom_quote_id: input.quoteId } : {}),
  })
  if (!w.ok) return w
  refresh(a.o.customer_id)
  return { ok: true }
}

/** Won. The link (a sale, a layaway or a custom quote of this customer) is optional; the database checks it. */
export async function winOpportunityAction(
  input: Expected & { link: { kind: 'sale' | 'layaway' | 'quote'; id: string } | null },
): Promise<Result> {
  const s = await scope()
  if (!s.ok) return s
  const link = input.link
  if (link !== null && (!uuid(link.id) || !['sale', 'layaway', 'quote'].includes(link.kind))) return { ok: false, error: 'bad_link' }
  const a = await actableOpportunity(s, input.opportunityId, { stage: input.expectedStage, ownerId: input.expectedOwnerId })
  if (!a.ok) return a
  const w = await writeOpenOpportunity(s, a.o, {
    stage: 'won',
    ...(link?.kind === 'sale' ? { won_sale_id: link.id } : {}),
    ...(link?.kind === 'layaway' ? { won_layaway_id: link.id } : {}),
    ...(link?.kind === 'quote' ? { custom_quote_id: link.id } : {}),
  })
  if (!w.ok) return w
  refresh(a.o.customer_id)
  return { ok: true }
}

/** Lost, with the reason. */
export async function loseOpportunityAction(input: Expected & { reason: string }): Promise<Result<LostReasonError>> {
  const s = await scope()
  if (!s.ok) return s
  const reason = cleanLostReason(input.reason)
  if (!reason.ok) return reason
  const a = await actableOpportunity(s, input.opportunityId, { stage: input.expectedStage, ownerId: input.expectedOwnerId })
  if (!a.ok) return a
  const w = await writeOpenOpportunity(s, a.o, { stage: 'lost', lost_reason: reason.value })
  if (!w.ok) return w
  refresh(a.o.customer_id)
  return { ok: true }
}

/**
 * Give an opportunity to a person (or to nobody). Taking one for yourself
 * needs only that you may act on it; giving it to someone else needs
 * 'clienteling.manage'.
 */
export async function assignOpportunityAction(input: Expected & { toUserId: string | null }): Promise<Result> {
  const s = await scope()
  if (!s.ok) return s
  const to = input.toUserId
  if (to !== null && !uuid(to)) return { ok: false, error: 'not_staff' }
  const a = await actableOpportunity(s, input.opportunityId, { stage: input.expectedStage, ownerId: input.expectedOwnerId })
  if (!a.ok) return a
  if (to !== s.userId && !s.canManage) return { ok: false, error: 'not_allowed' }
  if (to !== null && to !== s.userId && !a.activeStaff.has(to)) return { ok: false, error: 'not_staff' }
  if (to === a.o.owner_id) return { ok: true }
  const w = await writeOpenOpportunity(s, a.o, { owner_id: to })
  if (!w.ok) return w
  refresh(a.o.customer_id)
  return { ok: true }
}

/** The customer's latest sales, layaways and custom quotes, for the Won / Quote given forms. Reads only. */
export async function loadOpportunityLinksAction(input: {
  customerId: string
}): Promise<{ ok: true; links: OpportunityLinks } | { ok: false; error: 'off' | 'not_found' | 'failed' }> {
  const s = await scope()
  if (!s.ok) return s
  if (!uuid(input.customerId)) return { ok: false, error: 'not_found' }
  try {
    const [customer, tenant] = await Promise.all([
      s.admin.from('customers').select('id').eq('id', input.customerId).eq('tenant_id', s.tenantId).is('deleted_at', null).maybeSingle(),
      s.admin.from('tenants').select('has_repair, has_retail').eq('id', s.tenantId).maybeSingle(),
    ])
    if (customer.error || tenant.error || !tenant.data) return { ok: false, error: 'failed' }
    if (!customer.data) return { ok: false, error: 'not_found' }
    const links = await loadOpportunityLinks({
      supabase: s.supabase,
      tenantId: s.tenantId,
      customerId: customer.data.id,
      modules: { repair: tenant.data.has_repair === true, retail: tenant.data.has_retail === true },
    })
    return { ok: true, links }
  } catch (e) {
    console.error('[clienteling] opportunity links', e instanceof Error ? e.message : e)
    return { ok: false, error: 'failed' }
  }
}
