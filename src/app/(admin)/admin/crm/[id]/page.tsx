import { notFound, redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadCrmOwners } from '@/lib/crm/server'
import { loadLeadLetters, loadLetterContext, loadLetterTemplates, varsBothLanguages } from '@/lib/crm/letters-server'
import { missingAddress } from '@/lib/crm/letters'
import CrmLeadContent, { type CrmActivityRow, type CrmLeadDetail, type CrmTaskRow } from './content'

export const dynamic = 'force-dynamic'

/** /admin/crm/[id] — one prospect: stage, timeline, tasks, details (patches/0171). */
export default async function AdminCrmLeadPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (ctx.globalRole !== 'superadmin') redirect('/no-tenant')
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()

  const admin = createAdminClient()
  const [{ data: lead }, { data: acts }, { data: tasks }, owners] = await Promise.all([
    admin.from('crm_leads').select('*, sunbiz:sunbiz_leads(doc_number, file_date)').eq('id', id).is('deleted_at', null).maybeSingle(),
    admin
      .from('crm_activities')
      .select('id, kind, direction, outcome, subject, body, occurred_at, duration_min, amount, from_stage, to_stage, created_by, deleted_at')
      .eq('lead_id', id)
      .is('deleted_at', null)
      .order('occurred_at', { ascending: false })
      .limit(1000),
    admin
      .from('crm_tasks')
      .select('id, title, due_at, assigned_to, done_at')
      .eq('lead_id', id)
      .is('deleted_at', null)
      .order('due_at')
      .limit(500),
    loadCrmOwners(),
  ])
  if (!lead) notFound()

  // Letters (patches/0294). A failed read shows the page without the card's data, never a crash.
  const letters = await Promise.all([loadLeadLetters(id, admin), loadLetterTemplates(admin), loadLetterContext(ctx.userId, admin)])
    .then(([rows, templates, letterCtx]) => ({ rows, templates, vars: varsBothLanguages(lead, letterCtx) }))
    .catch((e: unknown) => {
      console.error('[admin.crm] letters read', e instanceof Error ? e.message : e)
      return null
    })

  const detail: CrmLeadDetail = {
    ...lead,
    estimated_value: lead.estimated_value == null ? null : Number(lead.estimated_value),
    won_amount: lead.won_amount == null ? null : Number(lead.won_amount),
    sunbiz: lead.sunbiz ? { doc_number: lead.sunbiz.doc_number, file_date: lead.sunbiz.file_date } : null,
  }
  return (
    <CrmLeadContent
      lead={detail}
      activities={(acts ?? []).map((a) => ({ ...a, amount: a.amount == null ? null : Number(a.amount) })) as CrmActivityRow[]}
      tasks={(tasks ?? []) as CrmTaskRow[]}
      owners={owners}
      letters={letters ? { ...letters, missing: missingAddress(lead) } : null}
    />
  )
}
