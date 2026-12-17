import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { getPlatformContact } from '@/lib/platform/contact-server'
import { loadPlatformLogo } from '@/lib/platform/logo-server'
import ContactContent from './content'

export const dynamic = 'force-dynamic'

/** /admin/contact — Sol Jewelry Suite's own contact details (patches/0173). Superadmin only. */
export default async function AdminContactPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (ctx.globalRole !== 'superadmin') redirect('/no-tenant')
  const [contact, logo] = await Promise.all([getPlatformContact(), loadPlatformLogo()])
  return <ContactContent initial={contact} logo={logo} />
}
