import { redirect } from 'next/navigation'
import type { ReactNode } from 'react'
import { getCtx } from '@/lib/supabase/ctx'
import { I18nProvider } from '@/lib/i18n/context'
import { isLanguage } from '@/lib/i18n/config'
import { createAdminClient } from '@/lib/supabase/admin'
import { PortalChrome } from '@/components/portal/PortalChrome'
import { portalLoginPath } from '@/lib/portal/access'
import { loadPortalAccess, portalShopById, portalShopForRequest } from '@/lib/portal/access-server'

/**
 * Customer portal route group. tenantRole='client' only.
 *
 * Defense-in-depth gating — proxy already redirects non-client tenantRole
 * away. We additionally resolve the customer's row via auth_user_id (added
 * in patches/0009-customer-portal.sql) so the chrome can render their name
 * and the active tenant.
 */
export default async function PortalLayout({
  children,
}: {
  children: ReactNode
}) {
  const ctx = await getCtx()
  if (!ctx) redirect('/portal/login')
  if (ctx.tenantRole !== 'client') redirect('/no-tenant')

  const admin = createAdminClient()

  // customers.auth_user_id ships in 0009 — cast eq() so TS doesn't flag it
  // before db:types regenerates.
  type PortalCustomer = {
    id: string
    tenant_id: string
    first_name: string | null
    last_name: string | null
    language: string | null
  }
  const customerLookup = await admin
    .from('customers')
    .select('id, tenant_id, first_name, last_name, language')
    .eq('auth_user_id', ctx.userId)
    .is('deleted_at', null)
    .maybeSingle()
  const customer = (customerLookup.data ?? null) as PortalCustomer | null

  if (!customer) redirect('/no-tenant')

  const { data: tenant } = await admin
    .from('tenants')
    .select('id, name, dba')
    .eq('id', customer.tenant_id)
    .maybeSingle()

  if (!tenant) redirect('/no-tenant')

  // On a shop's own portal address (patches/0273) only THAT shop's customer
  // sees a portal: anyone else goes back to its sign-in.
  const onHost = await portalShopForRequest(null)
  if (onHost.onOwnHost && onHost.shop?.tenantId !== tenant.id) redirect('/portal/login?error=other_shop')

  // The shop's logo (rule 41) and, where its plan has the portal link, its
  // own sign-in page to land on after signing out.
  const [shop, access] = await Promise.all([
    portalShopById(tenant.id),
    loadPortalAccess(tenant.id).catch(() => null),
  ])
  const loginPath = shop && access?.link ? portalLoginPath(shop.slug) : '/portal/login'

  const { data: profile } = await ctx.supabase
    .from('profiles')
    .select('language, full_name')
    .eq('id', ctx.userId)
    .maybeSingle()

  const initialLang = isLanguage(profile?.language)
    ? profile.language
    : isLanguage(customer.language)
    ? customer.language
    : 'en'

  const customerName =
    customer.first_name || customer.last_name
      ? [customer.first_name, customer.last_name].filter(Boolean).join(' ')
      : profile?.full_name ?? null

  return (
    <I18nProvider initialLang={initialLang}>
      <div className="flex min-h-screen flex-col bg-background">
        <PortalChrome
          tenantName={tenant.dba ?? tenant.name}
          customerName={customerName}
          logoUrl={shop?.logoUrl ?? null}
          loginPath={loginPath}
        />
        <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-6 pb-24 sm:pb-6">
          {children}
        </main>
      </div>
    </I18nProvider>
  )
}
