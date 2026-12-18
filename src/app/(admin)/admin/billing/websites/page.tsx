import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { allRows } from '@/lib/reports/all-rows'
import {
  buildWebsitesAdmin,
  type AdminChannelRow,
  type AdminItemRow,
  type AdminSiteRow,
  type AdminSubRow,
  type AdminTenantRow,
  type WebsitesAdminView,
} from '@/lib/saas/addon-admin'
import { styleCatalogHealth, styleCatalogUrl } from '@/lib/storefront/style-catalog-server'
import { maxUsersOf, planUsersByStore, type MembershipRow } from '@/lib/saas/plan-users'
import { locationsByStore, maxLocationsOf, type StoreRow } from '@/lib/saas/plan-locations'
import WebsitesBillingContent, { type CatalogRow, type StoreOption } from './content'

export const dynamic = 'force-dynamic'

/**
 * /admin/billing/websites — the Websites add-on (patches/0257): Sol's monthly
 * price of a website and of each catalog style (yearly = 12 ×, made on
 * Stripe), the style catalog from Tocoloro (Refresh now), and every store with
 * websites (what it pays, comp, suspended sites). Superadmin only; platform
 * tables read with the service role after the check, every list paged past
 * the API's 1,000 rows. A failed read shows an error, never an empty screen
 * (rule 53).
 */
export default async function AdminWebsitesBillingPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (ctx.globalRole !== 'superadmin') redirect('/no-tenant')

  const admin = createAdminClient()
  const health = await styleCatalogHealth()
  const configured = styleCatalogUrl() !== null
  let loaded: { view: WebsitesAdminView; catalog: CatalogRow | null; stores: StoreOption[] } | null = null
  try {
    const [prices, styles, catalog, sites, subs, items, tenants, channels, memberships, superadmins, parents, lowest, inboxOn, waOn, voiceOn] = await Promise.all([
      admin
        .from('billing_addon_prices')
        .select('code, amount_monthly, stripe_product_id, stripe_price_monthly_id, stripe_price_yearly_id, updated_at'),
      admin.from('storefront_styles').select('slug, name_en, premium_hint, removed_at, sort'),
      admin
        .from('storefront_style_catalog')
        .select('version, fetched_at, checked_at, source_url, last_error, last_error_at')
        .eq('id', 1)
        .maybeSingle(),
      allRows<AdminSiteRow>('websites_sites', (from, to) =>
        admin
          .from('storefront_sites')
          .select('tenant_id, style, billing_suspended_at, approval')
          .is('deleted_at', null)
          .order('id')
          .range(from, to),
      ),
      allRows<AdminSubRow>('websites_subs', (from, to) =>
        admin
          .from('tenant_subscriptions')
          .select('tenant_id, status, billing_cycle, stripe_subscription_id, plan:subscription_plans(features, feature_limits)')
          .order('tenant_id')
          .range(from, to),
      ),
      allRows<AdminItemRow>('websites_items', (from, to) =>
        admin
          .from('tenant_addon_items')
          .select('tenant_id, code, quantity, stripe_price_id')
          .order('tenant_id')
          .order('code')
          .range(from, to),
      ),
      allRows<AdminTenantRow>('websites_tenants', (from, to) =>
        admin
          .from('tenants')
          .select('id, name, dba, website_billing_comp, website_billing_comp_reason, website_billing_comp_at')
          .is('deleted_at', null)
          .order('id')
          .range(from, to),
      ),
      // Sales channels (patches/0275): billed per connected channel.
      allRows<AdminChannelRow>('websites_channels', (from, to) =>
        admin.from('sales_channels').select('tenant_id, status').order('id').range(from, to),
      ),
      // Plan users (rule 76): every membership, Sol's superadmins, each store's chain HQ.
      allRows<MembershipRow>('websites_members', (from, to) =>
        admin.from('user_tenants').select('tenant_id, user_id, role, is_active, quick_intake_only').order('id').range(from, to),
      ),
      admin.from('profiles').select('id').eq('role', 'superadmin'),
      // Each store's chain HQ, type and status: users and locations (rule 76) count on the HQ.
      allRows<StoreRow>('websites_parents', (from, to) =>
        admin
          .from('tenants')
          .select('id, parent_tenant_id, tenant_type, is_active, deleted_at')
          .is('deleted_at', null)
          .order('id')
          .range(from, to),
      ),
      // No subscription = the lowest active plan (the plan gates' fallback).
      admin.from('subscription_plans').select('feature_limits').eq('is_active', true).order('sort_order').limit(1).maybeSingle(),
      // Two-way texting (rule 80): the Text inbox on, or WhatsApp connected.
      allRows<{ tenant_id: string }>('websites_inbox', (from, to) =>
        admin.from('settings').select('tenant_id').eq('text_inbox_enabled', true).order('tenant_id').range(from, to),
      ),
      allRows<{ tenant_id: string }>('websites_whatsapp', (from, to) =>
        admin.from('whatsapp_connections').select('tenant_id').eq('status', 'connected').order('tenant_id').range(from, to),
      ),
      // AI phone answering (patches/0317): the store's switch.
      allRows<{ id: string }>('websites_voice', (from, to) =>
        admin.from('tenants').select('id').eq('has_voice_answering', true).is('deleted_at', null).order('id').range(from, to),
      ),
    ])
    const failed = prices.error ?? styles.error ?? catalog.error ?? superadmins.error ?? lowest.error
    if (failed) throw new Error(failed.message)

    const subLimits = new Map(subs.map((x) => [x.tenant_id, (x.plan as { feature_limits?: unknown } | null | undefined)?.feature_limits]))
    const planUsers = planUsersByStore({
      memberships,
      superadmins: new Set((superadmins.data ?? []).map((r) => r.id)),
      parentOf: new Map(parents.map((p) => [p.id, p.parent_tenant_id])),
      included: (store) => maxUsersOf(subLimits.has(store) ? subLimits.get(store) : lowest.data?.feature_limits),
      comp: new Set(tenants.filter((x) => x.website_billing_comp).map((x) => x.id)),
    })
    const compStores = new Set(tenants.filter((x) => x.website_billing_comp).map((x) => x.id))
    const planLocations = locationsByStore({
      stores: parents,
      included: (store) => maxLocationsOf(subLimits.has(store) ? subLimits.get(store) : lowest.data?.feature_limits),
      comp: compStores,
    })
    const view = buildWebsitesAdmin({
      prices: prices.data ?? [],
      styles: styles.data ?? [],
      sites,
      tenants,
      subs,
      items,
      channels,
      planUsers,
      planLocations,
      twoWay: new Set([...inboxOn, ...waOn].map((r) => r.tenant_id)),
      voice: new Set(voiceOn.map((r) => r.id)),
    })
    const stores = tenants
      .map((t) => ({ id: t.id, name: t.dba?.trim() || t.name, comp: t.website_billing_comp }))
      .sort((a, b) => a.name.localeCompare(b.name))
    loaded = { view, catalog: catalog.data ?? null, stores }
  } catch (e) {
    console.error('[admin.websites] read', e instanceof Error ? e.message : e)
  }
  return (
    <WebsitesBillingContent
      view={loaded?.view ?? null}
      catalog={loaded?.catalog ?? null}
      health={health}
      configured={configured}
      stores={loaded?.stores ?? []}
    />
  )
}
