import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import type { LandingCategory, ShopForPages } from '@/lib/landing-pages/model'
import LandingPagesContent, { type LandingRow } from './content'

export const dynamic = 'force-dynamic'

/** /admin/landing-pages — every public link Sol Jewelry Suite hands out (patches/0173). Superadmin only. */
export default async function AdminLandingPagesPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (ctx.globalRole !== 'superadmin') redirect('/no-tenant')

  const admin = createAdminClient()
  const [{ data: rows }, { data: shops }] = await Promise.all([
    admin
      .from('landing_pages')
      .select('id, tenant_id, label, url, category, description, is_active, sort_order')
      .order('sort_order')
      .order('label'),
    admin
      .from('tenants')
      .select(
        'id, name, dba, public_slug, public_landing_enabled, public_catalog_enabled, has_retail, is_active, custom_domain, custom_domain_verified_at',
      )
      .is('deleted_at', null)
      .order('name'),
  ])

  return (
    <LandingPagesContent
      rows={(rows ?? []).map((r) => ({ ...r, category: r.category as LandingCategory })) as LandingRow[]}
      shops={(shops ?? []) as ShopForPages[]}
    />
  )
}
