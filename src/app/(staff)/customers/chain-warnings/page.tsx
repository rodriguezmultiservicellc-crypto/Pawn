// Chain warnings (patches/0224) — the chain owner's queue: approve or reject
// what a store filed, take back an approved warning, decide review requests.
// The chain's chain_admin (their role at this store) or the superadmin.
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { chainOf, FLAG_COLS, viewFlags, type FlagRow } from '@/lib/customers/chain-flags-server'
import ChainWarningsReview, { type ReviewFlag, type ReviewRequest } from './content'

export default async function ChainWarningsPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const chainId = await chainOf(ctx.tenantId)
  if (!chainId || !(ctx.globalRole === 'superadmin' || ctx.tenantRole === 'chain_admin')) redirect('/customers')

  const admin = createAdminClient()
  const { data: rows, error } = await admin
    .from('chain_customer_flags')
    .select(FLAG_COLS)
    .eq('chain_id', chainId)
    .in('status', ['pending', 'approved'])
    .order('created_at', { ascending: false })
    .limit(500)
  if (error) throw new Error(`chain_flags_read: ${error.message}`)
  const flagRows = (rows ?? []) as FlagRow[]
  const views = new Map((await viewFlags(flagRows, ctx.tenantId, null)).map((v) => [v.id, v]))
  const flags: ReviewFlag[] = flagRows.map((r) => ({
    ...views.get(r.id)!,
    id_number: r.id_number,
    phone: r.phone,
    email: r.email,
  }))

  const { data: reqs, error: rErr } = await admin
    .from('chain_customer_flag_reviews')
    .select('id, flag_id, requesting_tenant_id, notes, created_at')
    .eq('status', 'pending')
    .in('flag_id', flags.length ? flags.map((f) => f.id) : ['00000000-0000-0000-0000-000000000000'])
    .order('created_at', { ascending: true })
  if (rErr) throw new Error(`chain_flag_reviews_read: ${rErr.message}`)
  const storeIds = [...new Set((reqs ?? []).map((r) => r.requesting_tenant_id))]
  const { data: stores } = storeIds.length
    ? await admin.from('tenants').select('id, name, dba').in('id', storeIds)
    : { data: [] }
  const storeName = new Map((stores ?? []).map((s) => [s.id, s.dba || s.name]))
  const requests: ReviewRequest[] = (reqs ?? []).map((r) => ({
    id: r.id,
    flag_id: r.flag_id,
    store: storeName.get(r.requesting_tenant_id) ?? '—',
    notes: r.notes,
    created_at: r.created_at,
  }))

  return <ChainWarningsReview flags={flags} requests={requests} />
}
