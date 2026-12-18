import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadCalls } from '@/lib/voice/calls-server'
import CallsContent from './content'

export const dynamic = 'force-dynamic'

/**
 * Messaging > Calls (patches/0317): the calls the store's AI phone answering
 * took, and its RingCentral calls (patches/0324). Either switch
 * (tenants.has_voice_answering / has_phone_system) AND the permission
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
    .select('has_voice_answering, has_phone_system, retell_number')
    .eq('id', ctx.tenantId)
    .maybeSingle()
  if (!tenant || (!tenant.has_voice_answering && !tenant.has_phone_system)) redirect('/dashboard')
  const { v } = await searchParams
  // Only the AI takes messages: a store with RingCentral alone opens on All calls.
  const view = !tenant.has_voice_answering || v === 'all' ? 'all' : 'open'
  const calls = await loadCalls(ctx.tenantId, view)
  return <CallsContent calls={calls} view={view} ai={tenant.has_voice_answering} aiNumber={tenant.retell_number} />
}
