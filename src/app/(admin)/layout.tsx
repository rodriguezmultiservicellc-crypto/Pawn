import { redirect } from 'next/navigation'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { getCtx } from '@/lib/supabase/ctx'
import { I18nProvider } from '@/lib/i18n/context'
import { getDictionary, isLanguage } from '@/lib/i18n/config'
import { StaffTopBarActions } from '@/components/layout/StaffTopBarActions'
import { AdminSidebar } from '@/components/layout/AdminSidebar'

/**
 * Superadmin route group. Proxy already gates /admin/* on
 * globalRole='superadmin', but we double-check here against the user-scoped
 * client (defense in depth — proxy reads cookies, this reads the live row).
 * Navigation is the grouped AdminSidebar; /admin is the dashboard.
 */
export default async function AdminLayout({
  children,
}: {
  children: ReactNode
}) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (ctx.globalRole !== 'superadmin') redirect('/no-tenant')

  // Read the user's preferred language to seed I18nProvider.
  const { data: profile } = await ctx.supabase
    .from('profiles')
    .select('language')
    .eq('id', ctx.userId)
    .maybeSingle()

  const initialLang = isLanguage(profile?.language) ? profile.language : 'en'
  const nav = getDictionary(initialLang).adminNav

  return (
    <I18nProvider initialLang={initialLang}>
      <div className="flex min-h-screen flex-col bg-background">
        <header className="border-b border-border bg-card">
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <Link href="/admin" className="flex items-center gap-2">
              <span className="font-display text-xl font-bold text-navy">
                Sol Jewelry Suite
              </span>
              <span className="rounded-full bg-navy px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-white">
                Admin
              </span>
            </Link>
            <div className="flex items-center gap-3 text-sm">
              <Link
                href="/dashboard"
                className="rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-muted transition-all hover:bg-background hover:text-foreground"
                title={nav.staffTitle}
              >
                {nav.staff}
              </Link>
              <StaffTopBarActions userName={ctx.email ?? ''} />
            </div>
          </div>
        </header>
        <div className="flex min-w-0 flex-1 flex-col md:flex-row">
          <AdminSidebar />
          <main className="min-w-0 flex-1 overflow-x-auto px-4 py-6">
            <div className="mx-auto w-full max-w-6xl">{children}</div>
          </main>
        </div>
      </div>
    </I18nProvider>
  )
}
