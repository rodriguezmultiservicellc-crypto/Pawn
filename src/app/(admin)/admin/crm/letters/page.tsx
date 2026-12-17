import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { loadLetterTemplates } from '@/lib/crm/letters-server'
import LetterTemplatesContent from './content'

export const dynamic = 'force-dynamic'

/** /admin/crm/letters — the reusable letters for prospects (patches/0294). Superadmin only. */
export default async function AdminCrmLetterTemplatesPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (ctx.globalRole !== 'superadmin') redirect('/no-tenant')
  return <LetterTemplatesContent templates={await loadLetterTemplates()} />
}
