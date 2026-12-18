import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { storeNameOf } from '@/lib/campaigns/server'
import { loadCreditSettings } from '@/lib/campaigns/credit-server'
import { loadTemplates } from '@/lib/campaigns/templates-server'
import TemplatesContent from './content'

export const dynamic = 'force-dynamic'

/** Messaging > Campaigns > Templates (patches/0316): the store's own templates and Sol's starters. */
export default async function CampaignTemplatesPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  await requirePermission(ctx.tenantId, 'customers.text_campaigns')
  const [own, storeName, credit] = await Promise.all([loadTemplates(ctx.tenantId), storeNameOf(ctx.tenantId), loadCreditSettings()])
  return <TemplatesContent own={own} storeName={storeName} rate={credit?.ratePerPart ?? null} />
}
