import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { getLegalContent } from '@/lib/legal/server'
import LegalPagesContent from './content'

export const dynamic = 'force-dynamic'

/** /admin/legal-pages — edit the public /terms and /privacy text, EN + ES (patches/0173). Superadmin only. */
export default async function AdminLegalPagesPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (ctx.globalRole !== 'superadmin') redirect('/no-tenant')
  const { content, updatedAt } = await getLegalContent()
  return <LegalPagesContent initial={content} updatedAt={updatedAt} />
}
