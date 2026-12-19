import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requireAnyPermission } from '@/lib/supabase/guards'
import { loadSocialQueue } from '@/lib/social/posts-server'
import SocialQueueContent from './content'

export const dynamic = 'force-dynamic'

/**
 * Inventory → Instagram posts (patches/0336): what is waiting for approval,
 * going out, posted and failed, and — for 'inventory.social_manage' — the
 * posting settings. Open to 'inventory.social_post' or 'inventory.social_manage',
 * only while the store has social posting on.
 */
export default async function SocialQueuePage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  await requireAnyPermission(ctx.tenantId, ['inventory.social_post', 'inventory.social_manage'])
  const view = await loadSocialQueue(ctx.tenantId)
  if (!view) redirect('/inventory')
  const isOwner = ctx.tenantRole === 'owner' || ctx.tenantRole === 'chain_admin'
  return <SocialQueueContent view={view} canManage={ctx.can('inventory.social_manage')} isOwner={isOwner} />
}
