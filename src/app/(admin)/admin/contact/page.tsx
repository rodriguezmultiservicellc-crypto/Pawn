import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { getPlatformContact } from '@/lib/platform/contact-server'
import { loadPlatformLogo } from '@/lib/platform/logo-server'
import { getPlatformSetting } from '@/lib/platform/settings-server'
import ContactContent from './content'

export const dynamic = 'force-dynamic'

/** /admin/contact — Sol Jewelry Suite's own contact details (patches/0173). Superadmin only. */
export default async function AdminContactPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (ctx.globalRole !== 'superadmin') redirect('/no-tenant')
  const [contact, logo, api] = await Promise.all([getPlatformContact(), loadPlatformLogo(), getPlatformSetting('contact_api')])
  const k = api.value as { hash?: unknown; hint?: unknown; created_at?: unknown } | null
  const websiteKey =
    typeof k?.hash === 'string' && k.hash !== ''
      ? { hint: typeof k.hint === 'string' ? k.hint : '', createdAt: typeof k.created_at === 'string' ? k.created_at : null }
      : null
  return <ContactContent initial={contact} logo={logo} websiteKey={websiteKey} />
}
