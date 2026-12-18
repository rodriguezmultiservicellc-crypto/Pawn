import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { canOpenSettings } from '@/lib/permissions/catalog'
import { clientelingOn } from '@/lib/clienteling/server'
import { loadSnippets } from '@/lib/clienteling/contact-server'
import { loadRulesView } from '@/lib/clienteling/auto-followups-server'
import ClientelingSettingsContent from './content'
import { loadAppointmentReminders } from '@/lib/clienteling/appointments-server'

/**
 * /settings/clienteling — Settings → Sales CRM: the store's ready-made
 * messages and the automatic follow-ups (patches/0251). Both Sales CRM
 * permissions, like the Sales team page, and the store's switch — checked
 * before anything is read.
 */
export default async function ClientelingSettingsPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.can('clienteling.use') || !ctx.can('clienteling.manage')) redirect('/dashboard')
  if (!(await clientelingOn(ctx.tenantId))) redirect('/dashboard')

  const [snippets, rules, reminders] = await Promise.all([
    loadSnippets(ctx.tenantId, { activeOnly: false }),
    loadRulesView(ctx.tenantId),
    loadAppointmentReminders(ctx.tenantId),
  ])
  // Someone with the Sales CRM keys and no settings key came from the Sales team page.
  return <ClientelingSettingsContent snippets={snippets} rules={rules} appointmentReminders={reminders} backTo={canOpenSettings(ctx.can) ? 'settings' : 'team'} />
}
