import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import NewCustomerForm from './form'
import { requireStaff } from '@/lib/supabase/guards'
import { sisterStores } from '@/lib/customers/sister-store-server'

export default async function NewCustomerPage({ searchParams }: { searchParams: Promise<{ phone?: string }> }) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')

  const { data: tenant } = await ctx.supabase
    .from('tenants')
    .select('has_pawn')
    .eq('id', ctx.tenantId)
    .maybeSingle()

  // Sister stores sharing customers (rule 51) — the lookup shows only then.
  await requireStaff(ctx.tenantId)
  const sisters = await sisterStores(ctx.tenantId)

  // ?phone= from the phone system's caller pop (patches/0324): digits, + and spaces only.
  const { phone } = await searchParams
  const initialPhone = typeof phone === 'string' && /^[0-9+() .-]{7,20}$/.test(phone) ? phone : ''

  return <NewCustomerForm hasPawn={tenant?.has_pawn ?? false} hasSisterStores={sisters.length > 0} initialPhone={initialPhone} />
}
