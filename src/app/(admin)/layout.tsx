import { redirect } from 'next/navigation'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { getCtx } from '@/lib/supabase/ctx'
import { I18nProvider } from '@/lib/i18n/context'
import { getDictionary, isLanguage } from '@/lib/i18n/config'
import { StaffTopBarActions } from '@/components/layout/StaffTopBarActions'

/**
 * Superadmin route group. Proxy already gates /admin/* on
 * globalRole='superadmin', but we double-check here against the user-scoped
 * client (defense in depth — proxy reads cookies, this reads the live row).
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

  return (
    <I18nProvider initialLang={initialLang}>
      <div className="flex min-h-screen flex-col bg-background">
        <header className="border-b border-border bg-card">
          <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
            <Link href="/admin/tenants" className="flex items-center gap-2">
              <span className="font-display text-xl font-bold text-navy">
                Sol Pawn
              </span>
              <span className="rounded-full bg-navy px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-white">
                Admin
              </span>
            </Link>
            <div className="flex items-center gap-4 text-sm">
              <Link
                href="/admin/tenants"
                className="text-text-secondary transition-colors hover:text-blue"
              >
                Tenants
              </Link>
              <Link
                href="/admin/billing"
                className="text-text-secondary transition-colors hover:text-blue"
              >
                Billing
              </Link>
              <Link
                href="/admin/watch-models"
                className="text-text-secondary transition-colors hover:text-blue"
              >
                Watches
              </Link>
              <Link
                href="/admin/jurisdictions"
                className="text-text-secondary transition-colors hover:text-blue"
              >
                {getDictionary(initialLang).jurisdiction.admin.navLabel}
              </Link>
              <Link
                href="/admin/market-data"
                className="text-text-secondary transition-colors hover:text-blue"
              >
                Market data
              </Link>
              <Link
                href="/admin/crm"
                className="text-text-secondary transition-colors hover:text-blue"
              >
                {getDictionary(initialLang).crm.navLabel}
              </Link>
              <Link
                href="/admin/leads"
                className="text-text-secondary transition-colors hover:text-blue"
              >
                {getDictionary(initialLang).sunbizLeads.navLabel}
              </Link>
              <Link
                href="/admin/settings"
                className="text-text-secondary transition-colors hover:text-blue"
              >
                Settings
              </Link>
              <Link
                href="/dashboard"
                className="rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-muted transition-all hover:bg-background hover:text-foreground"
                title="Return to the staff workspace for the active tenant"
              >
                Staff →
              </Link>
              <StaffTopBarActions userName={ctx.email ?? ''} />
            </div>
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
          {children}
        </main>
      </div>
    </I18nProvider>
  )
}
