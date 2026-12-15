import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { canOpenSettings } from '@/lib/permissions/catalog'
import { clientelingOn } from '@/lib/clienteling/server'
import { loadSnippets } from '@/lib/clienteling/contact-server'
import ClientelingSettingsContent from './content'

/**
 * /settings/clienteling — Settings → Sales CRM: the store's ready-made
 * messages. Both Sales CRM permissions, like the Sales team page, and the
 * store's switch — checked before anything is read; the automatic
 * follow-ups join this page in phase 6.
 */
export default async function ClientelingSettingsPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.can('clienteling.use') || !ctx.can('clienteling.manage')) redirect('/dashboard')
  if (!(await clientelingOn(ctx.tenantId))) redirect('/dashboard')

  const snippets = await loadSnippets(ctx.tenantId, { activeOnly: false })
  // Someone with the Sales CRM keys and no settings key came from the Sales team page.
  return <ClientelingSettingsContent snippets={snippets} backTo={canOpenSettings(ctx.can) ? 'settings' : 'team'} />
}
