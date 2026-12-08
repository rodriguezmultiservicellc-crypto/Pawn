import { redirect } from 'next/navigation'
import { cache, type ReactNode } from 'react'
import type { Metadata } from 'next'
import { getCtx } from '@/lib/supabase/ctx'
import { I18nProvider } from '@/lib/i18n/context'
import { PermissionsProvider } from '@/lib/permissions/context'
import { isLanguage } from '@/lib/i18n/config'
import { STAFF_LAYOUT_ROLES, shopTabTitle } from '@/lib/branding/tab-title-server'
import { UpdateWatcher } from '@/components/layout/UpdateWatcher'

/**
 * Staff pages shown WITHOUT the side menu and top bar — one task on a phone
 * (Eddy, 2026-12-08: Repair quick intake, "no side or top menu"). Same gate
 * as the staff layout: signed in, staff role at the active shop. Each page
 * still checks its own permission and module.
 */
const loadCtx = cache(getCtx)

export async function generateMetadata(): Promise<Metadata> {
  return shopTabTitle(await loadCtx())
}

export default async function BareStaffLayout({ children }: { children: ReactNode }) {
  const ctx = await loadCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantRole || !STAFF_LAYOUT_ROLES.has(ctx.tenantRole)) redirect('/no-tenant')

  const { data: profile } = await ctx.supabase
    .from('profiles')
    .select('language')
    .eq('id', ctx.userId)
    .maybeSingle()
  const initialLang = isLanguage(profile?.language) ? profile.language : 'en'

  return (
    <I18nProvider initialLang={initialLang}>
      <PermissionsProvider keys={[...ctx.permissions]}>
        <main className="min-h-screen bg-background px-4 py-6">
          <UpdateWatcher />
          {children}
        </main>
      </PermissionsProvider>
    </I18nProvider>
  )
}
