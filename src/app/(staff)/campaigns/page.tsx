import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { listCampaigns, registrationReady } from '@/lib/campaigns/server'
import { toCents } from '@/lib/campaigns/model'
import CampaignsListContent from './content'

export const dynamic = 'force-dynamic'

/** Messaging > Campaigns (patches/0310, rule 83). Permission 'customers.text_campaigns'. */
export default async function CampaignsPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  await requirePermission(ctx.tenantId, 'customers.text_campaigns')
  const [campaigns, ready, bal] = await Promise.all([
    listCampaigns(ctx.tenantId),
    registrationReady(ctx.tenantId),
    createAdminClient().rpc('text_credit_balance', { p_tenant: ctx.tenantId }),
  ])
  return (
    <CampaignsListContent
      campaigns={campaigns}
      registrationReady={ready}
      balanceCents={bal.error ? null : toCents(bal.data as unknown as string)}
      canBuyCredit={ctx.can('customers.text_credit')}
    />
  )
}
