import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { socialErrorOf, type SocialError } from '@/lib/social/channels'
import { loadPlatformSocial } from '@/lib/social/platform-server'
import AdminSocialContent from './content'

export const dynamic = 'force-dynamic'

/**
 * /admin/social — Sol's OWN Instagram: its accounts and its posts (photos +
 * a caption, now or scheduled; patches/0337, rule 91). Superadmin only. No
 * store and no inventory: a store posts its pieces from its own screens.
 */
export default async function AdminSocialPage({ searchParams }: { searchParams: Promise<{ error?: string; connected?: string }> }) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (ctx.globalRole !== 'superadmin') redirect('/no-tenant')
  const sp = await searchParams
  const error: SocialError | null = sp.error ? socialErrorOf(sp.error) : null
  const connected = sp.connected === 'pick' || sp.connected === 'reconnected' || sp.connected === 'connected' ? sp.connected : null
  return <AdminSocialContent view={await loadPlatformSocial()} error={error} connected={connected} />
}
