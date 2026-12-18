import { notFound, redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { loadCampaign, loadCampaignContext, loadRecipients, quoteCampaign } from '@/lib/campaigns/server'
import { loadTemplates } from '@/lib/campaigns/templates-server'
import { loadHold } from '@/lib/campaigns/twilio-guard-server'
import CampaignContent from './content'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** One campaign: a draft is written, given its list and started here; a started one is followed here. */
export default async function CampaignPage(props: { params: Promise<{ id: string }> }) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  await requirePermission(ctx.tenantId, 'customers.text_campaigns')
  const { id } = await props.params
  if (!UUID.test(id)) notFound()
  const campaign = await loadCampaign(ctx.tenantId, id)
  if (campaign === null) notFound()
  if (campaign === 'error') throw new Error('campaign could not be read')

  const draft = campaign.status === 'draft'
  const [context, quote, recipients, ownTemplates, hold] = await Promise.all([
    loadCampaignContext(ctx.tenantId, id),
    quoteCampaign(ctx.tenantId, id),
    // A draft shows its list once built (Eddy, 2026-12-18: see who will get it before sending).
    draft && !campaign.audience_built_at ? Promise.resolve([]) : loadRecipients(ctx.tenantId, id),
    draft ? loadTemplates(ctx.tenantId) : Promise.resolve(null),
    draft ? Promise.resolve(null) : loadHold(),
  ])
  return (
    <CampaignContent
      campaign={campaign}
      context={context}
      quote={quote}
      recipients={recipients}
      canBuyCredit={ctx.can('customers.text_credit')}
      ownTemplates={ownTemplates}
      heldBySol={hold !== null}
    />
  )
}
