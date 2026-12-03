import { notFound, redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { loadRegisterSessionView } from '@/lib/pos/registers-server'
import RegisterCloseContent from './content'

const CLOSE_ROLES = new Set(['owner', 'manager', 'chain_admin'])

/**
 * One register session (patches/0189): open = the close screen (count the
 * drawer, Lightspeed-style); closed = what the close recorded, with Print.
 */
export default async function RegisterSessionPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  // Read with the service role below: staff only, first.
  if (!ctx.tenantRole || ctx.tenantRole === 'client') redirect('/dashboard')

  const { data: tenant } = await ctx.supabase.from('tenants').select('timezone').eq('id', ctx.tenantId).maybeSingle()
  const view = await loadRegisterSessionView(ctx.tenantId, id)
  if (!view) notFound()

  return (
    <RegisterCloseContent
      view={view}
      timezone={tenant?.timezone ?? 'America/New_York'}
      canClose={CLOSE_ROLES.has(ctx.tenantRole)}
    />
  )
}
