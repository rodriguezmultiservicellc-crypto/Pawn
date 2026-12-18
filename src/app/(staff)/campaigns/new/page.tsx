import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { loadCampaignContext } from '@/lib/campaigns/server'
import { loadTemplates } from '@/lib/campaigns/templates-server'
import NewCampaignContent from './content'

export const dynamic = 'force-dynamic'

/**
 * Messaging > Campaigns > New: the words first; the list and sending on the
 * campaign's own page. `?template=<id>` starts from a template (patches/0316;
 * the id is only looked up in the store's own list and Sol's starters).
 */
export default async function NewCampaignPage(props: { searchParams: Promise<{ template?: string }> }) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  await requirePermission(ctx.tenantId, 'customers.text_campaigns')
  const [c, own, sp] = await Promise.all([loadCampaignContext(ctx.tenantId, null), loadTemplates(ctx.tenantId), props.searchParams])
  const templateId = typeof sp.template === 'string' ? sp.template.slice(0, 80) : null
  return <NewCampaignContent storeName={c.storeName} rate={c.rate} ownTemplates={own} templateId={templateId} />
}
