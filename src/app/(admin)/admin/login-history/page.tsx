import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { catalogSearchLiteral } from '@/lib/tenant-resolver'
import { dayStartInTimezone } from '@/lib/jurisdictions/rules'
import LoginHistoryContent, { type LoginRow } from './content'

export const dynamic = 'force-dynamic'

const PAGE_SIZE = 50
const MAX_PEOPLE = 300
const DATE = /^\d{4}-\d{2}-\d{2}$/
const UUID = /^[0-9a-f-]{36}$/i

/** YYYY-MM-DD of the day after. */
function nextDay(d: string): string {
  const [y, m, day] = d.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, day + 1)).toISOString().slice(0, 10)
}

type SP = { q?: string; store?: string; from?: string; to?: string; page?: string }

/**
 * /admin/login-history — every sign-in on Sol Jewelry Suite (patches/0232), newest
 * first, 50 a page. Superadmin only; login_events has RLS on with no policy,
 * read with the service role after the check. Filters arrive in the address
 * so a view can be shared and survives a reload.
 */
export default async function AdminLoginHistoryPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (ctx.globalRole !== 'superadmin') redirect('/no-tenant')
  const sp = await searchParams
  const admin = createAdminClient()

  const page = Math.max(1, parseInt(sp.page ?? '1', 10) || 1)
  const q = (sp.q ?? '').trim().slice(0, 80)
  const store = sp.store && UUID.test(sp.store) ? sp.store : ''
  const from = sp.from && DATE.test(sp.from) ? sp.from : ''
  const to = sp.to && DATE.test(sp.to) ? sp.to : ''

  // Who the filters narrow to (null = everyone). At most MAX_PEOPLE ids go in
  // one request (the address has a length limit).
  let only: Set<string> | null = null
  // Safe inside an .or() string (rule 53): commas and brackets become spaces.
  const safe = catalogSearchLiteral(q)
  if (safe) {
    const like = `%${safe}%`
    const { data } = await admin
      .from('profiles')
      .select('id')
      .or(`full_name.ilike.${like},email.ilike.${like},username.ilike.${like}`)
      .limit(500)
    only = new Set((data ?? []).map((p) => p.id))
  }
  if (store) {
    const { data } = await admin.from('user_tenants').select('user_id').eq('tenant_id', store).limit(2000)
    const atStore = new Set((data ?? []).map((m) => m.user_id))
    only = only ? new Set([...only].filter((id) => atStore.has(id))) : atStore
  }

  const zone = store
    ? ((await admin.from('tenants').select('timezone').eq('id', store).maybeSingle()).data?.timezone ?? 'America/New_York')
    : 'America/New_York'

  let rows: LoginRow[] = []
  let total = 0
  if (!only || only.size > 0) {
    let query = admin
      .from('login_events')
      .select('id, user_id, created_at, ip, user_agent, ended_at, ended_reason', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1)
    if (only) query = query.in('user_id', [...only].slice(0, MAX_PEOPLE))
    // Whole days on the chosen store's clock (Eastern when none is chosen).
    if (from) query = query.gte('created_at', dayStartInTimezone(from, zone))
    if (to) query = query.lt('created_at', dayStartInTimezone(nextDay(to), zone))
    const { data, count, error } = await query
    if (error) throw new Error(`login history: ${error.message}`)
    total = count ?? 0

    const ids = [...new Set((data ?? []).map((e) => e.user_id))]
    const [{ data: people }, { data: memberships }] = await Promise.all([
      ids.length
        ? admin.from('profiles').select('id, full_name, email, username, role').in('id', ids)
        : Promise.resolve({ data: [] as Array<{ id: string; full_name: string | null; email: string | null; username: string | null; role: string | null }> }),
      ids.length
        ? admin.from('user_tenants').select('user_id, tenant_id, is_active').in('user_id', ids)
        : Promise.resolve({ data: [] as Array<{ user_id: string; tenant_id: string; is_active: boolean }> }),
    ])
    const tenantIds = [...new Set((memberships ?? []).map((m) => m.tenant_id))]
    const { data: tenants } = tenantIds.length
      ? await admin.from('tenants').select('id, name, dba').in('id', tenantIds)
      : { data: [] as Array<{ id: string; name: string; dba: string | null }> }
    const tenantName = new Map((tenants ?? []).map((t) => [t.id, t.dba?.trim() || t.name]))
    const person = new Map((people ?? []).map((p) => [p.id, p]))

    rows = (data ?? []).map((e) => {
      const p = person.get(e.user_id)
      return {
        id: e.id,
        when: e.created_at,
        name: p?.full_name?.trim() || p?.username || p?.email || '—',
        login: p?.username ? `@${p.username}` : (p?.email ?? null),
        superadmin: p?.role === 'superadmin',
        stores: (memberships ?? [])
          .filter((m) => m.user_id === e.user_id && m.is_active)
          .map((m) => tenantName.get(m.tenant_id) ?? '—'),
        userAgent: e.user_agent,
        ip: e.ip,
        endedAt: e.ended_at,
        endedReason: e.ended_reason,
      }
    })
  }

  const { data: storeList } = await admin
    .from('tenants')
    .select('id, name, dba')
    .is('deleted_at', null)
    .neq('tenant_type', 'chain_hq')
    .order('name')

  return (
    <LoginHistoryContent
      rows={rows}
      total={total}
      page={page}
      pageSize={PAGE_SIZE}
      filters={{ q, store, from, to }}
      stores={(storeList ?? []).map((s) => ({ id: s.id, name: s.dba?.trim() || s.name }))}
    />
  )
}
