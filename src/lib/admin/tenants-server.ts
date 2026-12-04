import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import type { AdminTenantRow } from './tenant-list'
import type { Database } from '@/types/database'

/**
 * Admin → Tenants: the list and one store's page (Eddy, 2026-12-04, modeled
 * on Luna Azul's Agencies). Platform data across every shop — called ONLY
 * after requireSuperAdmin(), with the service role.
 */

type Admin = ReturnType<typeof createAdminClient>
type TenantRowDb = Database['public']['Tables']['tenants']['Row']

export type StoreTypeOption = { id: string; name: string }

async function plansByTenant(admin: Admin, ids: string[]) {
  const out = new Map<string, { plan: string | null; status: string | null; sub: Database['public']['Tables']['tenant_subscriptions']['Row'] | null }>()
  if (!ids.length) return out
  const [{ data: subs, error: sErr }, { data: plans, error: pErr }] = await Promise.all([
    admin.from('tenant_subscriptions').select('*').in('tenant_id', ids),
    admin.from('subscription_plans').select('id, name'),
  ])
  if (sErr || pErr) throw new Error(`admin tenants: subscriptions not read (${sErr?.message ?? pErr?.message})`)
  const planName = new Map((plans ?? []).map((p) => [p.id, p.name]))
  for (const s of subs ?? []) out.set(s.tenant_id, { plan: planName.get(s.plan_id) ?? null, status: s.status, sub: s })
  return out
}

export async function loadStoreTypeOptions(admin: Admin = createAdminClient()): Promise<StoreTypeOption[]> {
  const { data, error } = await admin.from('store_types').select('id, name').is('deleted_at', null).order('name')
  if (error) throw new Error(`admin tenants: store types not read (${error.message})`)
  return data ?? []
}

export type DeletedTenant = { id: string; name: string; deletedAt: string; reason: string | null; tenantType: AdminTenantRow['tenant_type'] }

/**
 * Every tenant not deleted, newest first, with its plan and subscription
 * status; and the soft-deleted ones (patches/0200) for the Deleted view.
 */
export async function loadAdminTenantList(): Promise<{ rows: AdminTenantRow[]; storeTypes: StoreTypeOption[]; deleted: DeletedTenant[] }> {
  const admin = createAdminClient()
  const [{ data, error }, { data: gone, error: goneErr }] = await Promise.all([
    admin
      .from('tenants')
      .select('id, name, dba, email, city, state, tenant_type, parent_tenant_id, is_active, created_at, has_pawn, has_repair, has_retail, has_firearms, store_type_id')
      .is('deleted_at', null)
      .order('created_at', { ascending: false }),
    admin
      .from('tenants')
      .select('id, name, dba, tenant_type, deleted_at, deleted_reason')
      .not('deleted_at', 'is', null)
      .order('deleted_at', { ascending: false }),
  ])
  if (error || goneErr) throw new Error(`admin tenants: not read (${error?.message ?? goneErr?.message})`)
  const [plans, storeTypes] = await Promise.all([plansByTenant(admin, (data ?? []).map((t) => t.id)), loadStoreTypeOptions(admin)])
  return {
    rows: (data ?? []).map((t) => ({
      ...t,
      plan: plans.get(t.id)?.plan ?? null,
      subscriptionStatus: plans.get(t.id)?.status ?? null,
    })),
    storeTypes,
    deleted: (gone ?? []).map((g) => ({
      id: g.id,
      name: g.dba?.trim() || g.name,
      deletedAt: g.deleted_at as string,
      reason: g.deleted_reason,
      tenantType: g.tenant_type,
    })),
  }
}

export type AdminTenantMember = {
  userId: string
  name: string
  email: string | null
  username: string | null
  role: string
  isActive: boolean
  since: string
}

export type AdminTenantDetail = {
  tenant: TenantRowDb
  plan: string | null
  subscription: Database['public']['Tables']['tenant_subscriptions']['Row'] | null
  storeTypes: StoreTypeOption[]
  jurisdictionName: string | null
  /** The HQ above this branch, or null. */
  hq: { id: string; name: string } | null
  /** Branches under this HQ (chain_hq only). */
  branches: Array<{ id: string; name: string; isActive: boolean }>
  /** Other branches of the same chain (copy setup source). */
  siblings: Array<{ id: string; name: string }>
  members: AdminTenantMember[]
  messages: { sentMonth: number; sentAll: number; failedAll: number; textAll: number; emailAll: number }
  activity: { customers: number; openLoans: number; openRepairs: number; activeLayaways: number; sales30: number }
}

const OPEN_LOAN = ['active', 'extended', 'partial_paid'] as const
const CLOSED_REPAIR = ['picked_up', 'abandoned', 'voided'] as const

/** One store's admin page, or null when there is no such tenant. */
export async function loadAdminTenantDetail(id: string): Promise<AdminTenantDetail | null> {
  const admin = createAdminClient()
  const { data: tenant, error } = await admin.from('tenants').select('*').eq('id', id).maybeSingle()
  if (error) throw new Error(`admin tenant: not read (${error.message})`)
  if (!tenant) return null

  const monthStart = new Date()
  monthStart.setUTCDate(1)
  monthStart.setUTCHours(0, 0, 0, 0)
  const since30 = new Date(Date.now() - 30 * 86_400_000).toISOString()
  const msgs = () => admin.from('message_log').select('id', { count: 'exact', head: true }).eq('tenant_id', id)
  const count = async (q: PromiseLike<{ count: number | null; error: { message: string } | null }>) => {
    const r = await q
    if (r.error) throw new Error(`admin tenant: count failed (${r.error.message})`)
    return r.count ?? 0
  }

  const [plans, storeTypes, jur, hqRow, kids, memberRows, sentMonth, sentAll, failedAll, textAll, emailAll, customers, openLoans, openRepairs, activeLayaways, sales30] =
    await Promise.all([
      plansByTenant(admin, [id]),
      loadStoreTypeOptions(admin),
      tenant.jurisdiction_code
        ? admin.from('jurisdictions').select('name').eq('code', tenant.jurisdiction_code).maybeSingle()
        : Promise.resolve({ data: null }),
      tenant.parent_tenant_id
        ? admin.from('tenants').select('id, name, dba').eq('id', tenant.parent_tenant_id).maybeSingle()
        : Promise.resolve({ data: null }),
      admin
        .from('tenants')
        .select('id, name, dba, is_active')
        .is('deleted_at', null)
        .eq('parent_tenant_id', tenant.tenant_type === 'chain_hq' ? id : (tenant.parent_tenant_id ?? '00000000-0000-0000-0000-000000000000'))
        .order('name'),
      admin.from('user_tenants').select('user_id, role, is_active, created_at').eq('tenant_id', id).order('created_at'),
      count(msgs().in('status', ['sent', 'delivered']).gte('created_at', monthStart.toISOString())),
      count(msgs().in('status', ['sent', 'delivered'])),
      count(msgs().eq('status', 'failed')),
      count(msgs().in('status', ['sent', 'delivered']).in('channel', ['sms', 'whatsapp'])),
      count(msgs().in('status', ['sent', 'delivered']).eq('channel', 'email')),
      count(admin.from('customers').select('id', { count: 'exact', head: true }).eq('tenant_id', id).is('deleted_at', null)),
      count(admin.from('loans').select('id', { count: 'exact', head: true }).eq('tenant_id', id).is('deleted_at', null).in('status', [...OPEN_LOAN])),
      count(
        admin
          .from('repair_tickets')
          .select('id', { count: 'exact', head: true })
          .eq('tenant_id', id)
          .is('deleted_at', null)
          .not('status', 'in', `(${CLOSED_REPAIR.join(',')})`),
      ),
      count(admin.from('layaways').select('id', { count: 'exact', head: true }).eq('tenant_id', id).is('deleted_at', null).eq('status', 'active')),
      count(
        admin
          .from('sales')
          .select('id', { count: 'exact', head: true })
          .eq('tenant_id', id)
          .is('deleted_at', null)
          .eq('status', 'completed')
          .gte('completed_at', since30),
      ),
    ])

  const userIds = (memberRows.data ?? []).map((m) => m.user_id)
  const { data: profiles } = userIds.length
    ? await admin.from('profiles').select('id, full_name, email, username').in('id', userIds)
    : { data: [] }
  const profileById = new Map((profiles ?? []).map((p) => [p.id, p]))
  const name = (r: { name: string; dba: string | null }) => r.dba?.trim() || r.name
  const kidList = (kids.data ?? []).filter((k) => k.id !== id)

  return {
    tenant,
    plan: plans.get(id)?.plan ?? null,
    subscription: plans.get(id)?.sub ?? null,
    storeTypes,
    jurisdictionName: jur.data?.name ?? null,
    hq: hqRow.data ? { id: hqRow.data.id, name: name(hqRow.data) } : null,
    branches: tenant.tenant_type === 'chain_hq' ? kidList.map((k) => ({ id: k.id, name: name(k), isActive: k.is_active })) : [],
    siblings: tenant.tenant_type === 'shop' ? kidList.filter((k) => k.is_active).map((k) => ({ id: k.id, name: name(k) })) : [],
    members: (memberRows.data ?? []).map((m) => {
      const p = profileById.get(m.user_id)
      return {
        userId: m.user_id,
        name: p?.full_name?.trim() || p?.username || p?.email || m.user_id.slice(0, 8),
        email: p?.email ?? null,
        username: p?.username ?? null,
        role: m.role,
        isActive: m.is_active,
        since: m.created_at,
      }
    }),
    messages: { sentMonth, sentAll, failedAll, textAll, emailAll },
    activity: { customers, openLoans, openRepairs, activeLayaways, sales30 },
  }
}

export type ModuleKey = 'has_pawn' | 'has_repair' | 'has_retail' | 'has_firearms'

/**
 * What still lives in a module the admin wants to turn OFF. A module with
 * open business stays on (rule 19's spirit: switching a module off never
 * hides an obligation) — the counts are the reason shown. Throws when a
 * count cannot be read (rule 53: never treat a failed read as "nothing").
 */
export async function moduleOffBlockers(tenantId: string, off: ReadonlyArray<ModuleKey>): Promise<Partial<Record<ModuleKey, number>>> {
  const admin = createAdminClient()
  const out: Partial<Record<ModuleKey, number>> = {}
  const run = async (key: ModuleKey, q: PromiseLike<{ count: number | null; error: { message: string } | null }>) => {
    const r = await q
    if (r.error) throw new Error(`module check ${key}: ${r.error.message}`)
    if ((r.count ?? 0) > 0) out[key] = r.count ?? 0
  }
  const jobs: Promise<void>[] = []
  if (off.includes('has_pawn')) {
    jobs.push(run('has_pawn', admin.from('loans').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).is('deleted_at', null).in('status', [...OPEN_LOAN])))
  }
  if (off.includes('has_repair')) {
    jobs.push(
      run(
        'has_repair',
        admin
          .from('repair_tickets')
          .select('id', { count: 'exact', head: true })
          .eq('tenant_id', tenantId)
          .is('deleted_at', null)
          .not('status', 'in', `(${CLOSED_REPAIR.join(',')})`),
      ),
    )
  }
  if (off.includes('has_retail')) {
    jobs.push(run('has_retail', admin.from('layaways').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).is('deleted_at', null).eq('status', 'active')))
  }
  if (off.includes('has_firearms')) {
    jobs.push(
      run(
        'has_firearms',
        admin.from('ffl_book').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).is('disposed_on', null).is('voided_at', null),
      ),
    )
  }
  await Promise.all(jobs)
  return out
}
