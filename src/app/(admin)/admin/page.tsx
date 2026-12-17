import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { allRows } from '@/lib/reports/all-rows'
import { revenueSummary, type AddonItemLite, type CrmLite, type SubLite } from '@/lib/admin/dashboard'
import { announcementState, type Announcement } from '@/lib/announcements/model'
import { loadAllAnnouncements } from '@/lib/announcements/server'
import { getPlatformContact } from '@/lib/platform/contact-server'
import { getPlatformSetting } from '@/lib/platform/settings-server'
import AdminDashboardContent, { type DashboardData } from './content'

export const dynamic = 'force-dynamic'

/**
 * /admin — the superadmin's dashboard: shops, revenue (paying only, trials
 * apart), the sales pipeline, Sunbiz, platform activity in the last 24 hours
 * and the content screens' state. Read-only; every number links to its
 * screen. Admin client after the superadmin check (platform data).
 */
export default async function AdminDashboardPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (ctx.globalRole !== 'superadmin') redirect('/no-tenant')

  const admin = createAdminClient()
  // Server component, one render per request.
  // eslint-disable-next-line react-hooks/purity
  const nowMs = Date.now()
  const now = new Date(nowMs).toISOString()
  const dayAgo = new Date(nowMs - 86_400_000).toISOString()
  const weekAgo = new Date(nowMs - 7 * 86_400_000).toISOString()

  const head = (table: 'loans' | 'sales' | 'repair_tickets' | 'message_log' | 'audit_log') =>
    admin.from(table).select('id', { count: 'exact', head: true }).gte('created_at', dayAgo)

  const [
    { data: tenants },
    { data: subs },
    { data: plans },
    crm,
    sunbizNew,
    { data: lastFile },
    loans,
    sales,
    repairs,
    messages,
    audits,
    landing,
    announcements,
    contact,
    legal,
    addonItems,
    addonPricesRes,
  ] = await Promise.all([
    admin
      .from('tenants')
      .select('id, name, dba, tenant_type, is_active, has_pawn, has_repair, has_retail, has_firearms, created_at')
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(5000),
    admin.from('tenant_subscriptions').select('tenant_id, plan_id, status, billing_cycle, trial_ends_at, founding_price'),
    admin.from('subscription_plans').select('id, price_monthly_cents, price_yearly_cents, founding_price_monthly_cents, founding_price_yearly_cents'),
    allRows<CrmLite>('crm_leads', (from, to) =>
      admin
        .from('crm_leads')
        .select('stage, estimated_value, next_follow_up_at, won_at, won_amount')
        .is('deleted_at', null)
        .order('id')
        .range(from, to),
    ),
    admin.from('sunbiz_leads').select('id', { count: 'exact', head: true }).gte('created_at', weekAgo),
    admin.from('sunbiz_processed_files').select('processed_at').order('processed_at', { ascending: false }).limit(1).maybeSingle(),
    head('loans'),
    head('sales'),
    head('repair_tickets'),
    head('message_log'),
    head('audit_log'),
    admin.from('landing_pages').select('id', { count: 'exact', head: true }).eq('is_active', true),
    loadAllAnnouncements(),
    getPlatformContact(),
    getPlatformSetting('legal_pages'),
    // Websites add-on (patches/0257): what is on each shop's Stripe subscription.
    allRows<AddonItemLite>('addon_items', (from, to) =>
      admin.from('tenant_addon_items').select('tenant_id, code, quantity').order('tenant_id').order('code').range(from, to),
    ),
    admin.from('billing_addon_prices').select('code, amount_monthly'),
  ])

  // A failed read shows the add-on line as unavailable, never $0 (rule 53).
  if (addonPricesRes.error) console.error('[admin.dashboard] addon prices', addonPricesRes.error.message)
  const addonPrices = addonPricesRes.error ? null : (addonPricesRes.data ?? [])

  const shops = tenants ?? []
  const subsList = (subs ?? []) as SubLite[]
  const subByTenant = new Map(subsList.map((s) => [s.tenant_id, s.status]))
  const active = shops.filter((s) => s.is_active)

  const data: DashboardData = {
    shops: {
      active: active.length,
      inactive: shops.length - active.length,
      new30: shops.filter((s) => Date.parse(s.created_at) >= nowMs - 30 * 86_400_000).length,
      byType: {
        standalone: active.filter((s) => s.tenant_type === 'standalone').length,
        shop: active.filter((s) => s.tenant_type === 'shop').length,
        chain_hq: active.filter((s) => s.tenant_type === 'chain_hq').length,
      },
      modules: {
        pawn: active.filter((s) => s.has_pawn).length,
        repair: active.filter((s) => s.has_repair).length,
        retail: active.filter((s) => s.has_retail).length,
        firearms: active.filter((s) => s.has_firearms).length,
      },
      recent: shops.slice(0, 8).map((s) => ({
        id: s.id,
        name: s.dba?.trim() || s.name,
        created_at: s.created_at,
        is_active: s.is_active,
        status: subByTenant.get(s.id) ?? null,
      })),
    },
    revenue: revenueSummary(subsList, plans ?? [], now, { addonItems, addonPrices }),
    crm,
    sunbiz: { newWeek: sunbizNew.count ?? 0, lastFileAt: lastFile?.processed_at ?? null },
    activity: {
      loans: loans.count ?? 0,
      sales: sales.count ?? 0,
      repairs: repairs.count ?? 0,
      messages: messages.count ?? 0,
      audits: audits.count ?? 0,
    },
    content: {
      liveAnnouncements: (announcements as Announcement[]).filter((a) => announcementState(a, now) === 'live').length,
      activeLandingPages: landing.count ?? 0,
      contactEmail: contact.email,
      legalUpdatedAt: legal.updatedAt,
    },
  }

  return <AdminDashboardContent data={data} />
}
