import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadCalls } from '@/lib/voice/calls-server'
import CallsContent from './content'

export const dynamic = 'force-dynamic'

/**
 * Messaging > Calls (patches/0317): the calls the store's AI phone answering
 * took. The store's switch (tenants.has_voice_answering) AND the permission
 * 'customers.phone_calls'. phone_calls has no policy: service role after the
 * check, filtered to the store (calls-server.ts).
 */
export default async function CallsPage({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.can('customers.phone_calls')) redirect('/dashboard')
  const { data: tenant } = await createAdminClient()
    .from('tenants')
    .select('has_voice_answering, retell_number')
    .eq('id', ctx.tenantId)
    .maybeSingle()
  if (!tenant?.has_voice_answering) redirect('/dashboard')
  const { v } = await searchParams
  const view = v === 'all' ? 'all' : 'open'
  const calls = await loadCalls(ctx.tenantId, view)
  return <CallsContent calls={calls} view={view} aiNumber={tenant.retell_number} />
}
