import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { loadCampaignContext } from '@/lib/campaigns/server'
import NewCampaignContent from './content'

export const dynamic = 'force-dynamic'

/** Messaging > Campaigns > New: the words first; the list and sending on the campaign's own page. */
export default async function NewCampaignPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  await requirePermission(ctx.tenantId, 'customers.text_campaigns')
  const c = await loadCampaignContext(ctx.tenantId, null)
  return <NewCampaignContent storeName={c.storeName} rate={c.rate} />
}
