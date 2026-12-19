import { redirect } from 'next/navigation'
import Link from 'next/link'
import { cache, type ReactNode } from 'react'
import type { Metadata } from 'next'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { I18nProvider } from '@/lib/i18n/context'
import { PermissionsProvider } from '@/lib/permissions/context'
import { VoidReasonProvider } from '@/lib/voids/context'
import { productNameFor } from '@/lib/branding/product-name'
import { STAFF_LAYOUT_ROLES, shopTabTitle } from '@/lib/branding/tab-title-server'
import { ProductNameSetter } from '@/lib/branding/product-name-client'
import { ShopTimeZoneProvider } from '@/lib/format/shop-time-context'
import { isLanguage } from '@/lib/i18n/config'
import {
  TenantSwitcher,
  type SwitcherTenant,
} from '@/components/layout/TenantSwitcher'
import { Sidebar } from '@/components/layout/Sidebar'
import { StaffTopBarActions } from '@/components/layout/StaffTopBarActions'
import { SessionWatcher } from '@/components/layout/SessionWatcher'
import { loadPinState } from '@/lib/auth/staff-logins-server'
import { GlobalSearch } from '@/components/layout/GlobalSearch'
import {
  AnnouncementBanner,
  AnnouncementBell,
  AnnouncementsProvider,
} from '@/components/announcements/StaffAnnouncements'
import { loadStaffAnnouncements } from '@/lib/announcements/server'
import { loadPortfolioScope } from '@/lib/portfolio/server'
import { PORTFOLIO_MIN_STORES } from '@/lib/portfolio/scope'
import { loadStoreMenu } from '@/lib/nav/store-menu-server'
import { roleMenuHidden } from '@/lib/permissions/server'
import { BENCH_LINKS, hasBench, workshopModeOf } from '@/lib/repair/sendout'
import { UpdateWatcher } from '@/components/layout/UpdateWatcher'
import { hasUnseenWhatsNew } from '@/lib/help/whats-new'
import { loadStoreWhatsNew } from '@/lib/help/whats-new-server'
import { countUnreadTexts } from '@/lib/inbox/server'
import { countOpenCalls } from '@/lib/voice/calls-server'
import { unreadAnswers } from '@/lib/help/tickets-server'
import { TicketAnswerBanner } from '@/components/help/TicketAnswerBanner'
import { WebsiteWishesBanner } from '@/components/clienteling/WebsiteWishesBanner'
import { countWaitingWishes, loadNewHearts } from '@/lib/clienteling/website-wishes-server'
import { NewHeartsBanner } from '@/components/clienteling/NewHeartsBanner'
import { ReportProblemButton } from '@/components/help/ReportProblemButton'
import { TimeClockButton } from '@/components/team/TimeClockButton'
import { AssistantChat } from '@/components/assistant/AssistantChat'
import { PhoneSoftphone } from '@/components/phone/PhoneSoftphone'


/** One getCtx per request, shared by the tab title and the layout. */
const loadCtx = cache(getCtx)

export async function generateMetadata(): Promise<Metadata> {
  return shopTabTitle(await loadCtx())
}

/**
 * Staff route group. Defense-in-depth role check (proxy already gated).
 * Wraps in I18nProvider seeded from profiles.language. Renders a sidebar
 * gated by the active tenant's module flags, and a top bar with the
 * tenant switcher.
 */
export default async function StaffLayout({
  children,
}: {
  children: ReactNode
}) {
  const ctx = await loadCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantRole || !STAFF_LAYOUT_ROLES.has(ctx.tenantRole)) {
    redirect('/no-tenant')
  }
  // Locked to Repair quick intake (patches/0226): no staff page but that one,
  // which lives outside this layout. The proxy sends them first; this backs it.
  if (ctx.quickIntakeOnly) redirect('/repair/quick')

  // Accessible tenants for the switcher. RLS filters to direct memberships
  // + chain-admin children. We also need the active tenant's module flags
  // for the sidebar.
  const { data: accessibleTenants } = await ctx.supabase
    .from('tenants')
    .select(
      'id, name, dba, tenant_type, parent_tenant_id, has_pawn, has_repair, has_retail, has_firearms, has_assistant, has_clienteling, has_voice_answering, has_phone_system, has_shipping_labels, menu_hidden_links, menu_layout, menu_style, store_type_id, timezone',
    )
    // A deleted store (patches/0200) never shows in the switcher.
    .is('deleted_at', null)
    .order('name')

  const tenantsList = accessibleTenants ?? []
  const switcherTenants = tenantsList as SwitcherTenant[]

  const activeTenant = ctx.tenantId
    ? tenantsList.find((t) => t.id === ctx.tenantId) ?? null
    : null

  const modules = {
    has_pawn: activeTenant?.has_pawn ?? false,
    has_repair: activeTenant?.has_repair ?? false,
    has_retail: activeTenant?.has_retail ?? false,
    has_firearms: activeTenant?.has_firearms ?? false,
    has_clienteling: activeTenant?.has_clienteling ?? false,
    has_voice_answering: activeTenant?.has_voice_answering ?? false,
    has_phone_system: activeTenant?.has_phone_system ?? false,
    has_shipping_labels: activeTenant?.has_shipping_labels ?? false,
  }

  const sidebarTenant = activeTenant
    ? {
        tenant_type: activeTenant.tenant_type,
        parent_tenant_id: activeTenant.parent_tenant_id,
      }
    : undefined

  const { data: profile } = await ctx.supabase
    .from('profiles')
    .select('language, full_name, username, whats_new_seen')
    .eq('id', ctx.userId)
    .maybeSingle()

  const initialLang = isLanguage(profile?.language) ? profile.language : 'en'

  // Consignment is a per-tenant module gate in `settings`, not a column on
  // `tenants` — it rides on top of inventory rather than being a surface of
  // its own (same reasoning as loyalty, patches/0028).
  // settings is owner-only under RLS (rule 53): read with the service role
  // after the staff-role check above (tenantRole is the role AT ctx.tenantId).
  const { data: tenantSettings } = ctx.tenantId
    ? await createAdminClient()
        .from('settings')
        .select('consignment_enabled, void_reason_required, repair_workshop_mode')
        .eq('tenant_id', ctx.tenantId)
        .maybeSingle()
    : { data: null }

  // Announcements from Sol Jewelry Suite live for this shop (patches/0173). The
  // user is staff at ctx.tenantId (checked above).
  // Help & updates gets a dot: a What's new entry not seen, or an answer to
  // one of the person's problem reports not opened yet (patches/0229).
  const answers = await unreadAnswers(ctx.userId)
  // The code's entries plus any admin update pushed to stores.
  const helpDot = hasUnseenWhatsNew(profile?.whats_new_seen, await loadStoreWhatsNew()) || answers.length > 0

  const [announcements, portfolio, storeMenu, pinState, roleHidden, waitingWishes, newHearts, unreadTexts, openCalls] = await Promise.all([
    ctx.tenantId
      ? loadStaffAnnouncements(ctx.tenantId, ctx.userId)
      : Promise.resolve({ list: [], readIds: [] }),
    // Runs 2+ stores → "All stores" in the sidebar (the person's OWN
    // memberships, never the active-store cookie).
    loadPortfolioScope(ctx.userId),
    // The store's side menu: its store type's while it has one (patches/0180),
    // else its own. Staff at this store (checked above).
    activeTenant
      ? loadStoreMenu(activeTenant)
      : Promise.resolve({ hidden: [] as string[], layout: null, storeType: null, hiddenCards: [] as string[], style: null }),
    // Switch clerk by PIN (patches/0195): on for this shop? a PIN of yours?
    ctx.tenantId ? loadPinState(ctx.tenantId) : Promise.resolve({ enabled: false, withPin: new Set<string>() }),
    // What the person's ROLE hides on top of the store's menu (patches/0203).
    ctx.tenantId ? roleMenuHidden(ctx.userId, ctx.tenantId, ctx.tenantRole) : Promise.resolve([] as string[]),
    // Website wishes waiting for a customer (patches/0277): a banner + a dot
    // on the menu link for anyone with the Sales CRM. Never throws (null).
    ctx.tenantId && activeTenant?.has_clienteling && ctx.can('clienteling.use')
      ? countWaitingWishes(ctx.tenantId)
      : Promise.resolve(0),
    // Customers who saved a piece online since the person last pressed
    // Got it (patches/0281). Never throws (null).
    ctx.tenantId && activeTenant?.has_clienteling && ctx.can('clienteling.use')
      ? loadNewHearts(ctx.tenantId, ctx.userId)
      : Promise.resolve(null),
    // Unread texts from customers (two-way texting, patches/0296): a dot on
    // the Text inbox link. Never throws (0).
    ctx.tenantId && (ctx.can('customers.text_inbox') || ctx.can('customers.whatsapp')) ? countUnreadTexts(ctx.tenantId) : Promise.resolve(0),
    // Messages the AI took on the phone that nobody handled (patches/0317). Never throws (0).
    ctx.tenantId && activeTenant?.has_voice_answering && ctx.can('customers.phone_calls') ? countOpenCalls(ctx.tenantId) : Promise.resolve(0),
  ])
  const wishCount = waitingWishes ?? 0
  const menuDots = [
    ...(helpDot ? ['/help'] : []),
    ...(wishCount > 0 ? ['/clienteling/website-wishes'] : []),
    ...(unreadTexts > 0 ? ['/messages'] : []),
    ...(openCalls > 0 ? ['/calls'] : []),
  ]

  return (
    <I18nProvider initialLang={initialLang}>
      <AnnouncementsProvider list={announcements.list} readIds={announcements.readIds}>
      <PermissionsProvider keys={[...ctx.permissions]}>
      <VoidReasonProvider required={tenantSettings?.void_reason_required ?? true}>
      <ShopTimeZoneProvider timeZone={activeTenant?.timezone ?? 'America/New_York'}>
      <div className="flex min-h-screen bg-background">
        <Sidebar
          modules={modules}
          tenantRole={ctx.tenantRole}
          permissions={[...ctx.permissions]}
          tenant={sidebarTenant}
          consignmentEnabled={tenantSettings?.consignment_enabled === true}
          allStores={portfolio.length >= PORTFOLIO_MIN_STORES}
          hiddenLinks={[
            ...storeMenu.hidden,
            ...roleHidden,
            // A store that sends every repair out has no bench (patches/0331).
            ...(hasBench(workshopModeOf(tenantSettings?.repair_workshop_mode)) ? [] : BENCH_LINKS),
          ]}
          menuLayout={storeMenu.layout}
          menuStyle={storeMenu.style}
          dots={menuDots}
        />
        {/* min-w-0: a wide page (a table) scrolls inside <main>, it never
            pushes the whole shell past the screen on a phone. */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="h-16 border-b border-border bg-card">
            <div className="flex h-full items-center justify-between gap-2 px-3 sm:px-6">
              {/* The app's name is at the top of the side menu (Sidebar). */}
              <div className="flex min-w-0 items-center gap-3">
                <TenantSwitcher
                  tenants={switcherTenants}
                  activeTenantId={ctx.tenantId}
                />
              </div>
              <GlobalSearch />
              <div className="flex shrink-0 items-center gap-2 text-sm sm:gap-4">
                {ctx.globalRole === 'superadmin' ? (
                  <Link
                    href="/admin"
                    className="inline-flex items-center gap-1 rounded-xl border border-border bg-card px-3 py-1.5 text-xs font-semibold text-muted transition-all hover:bg-background hover:text-foreground"
                  >
                    <span className="rounded-full bg-navy px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                      Admin
                    </span>
                    <span className="hidden sm:inline">Console</span>
                  </Link>
                ) : null}
                {/* The RingCentral softphone (patches/0324): the store's switch + the permission. */}
                {ctx.tenantId && activeTenant?.has_phone_system && ctx.can('customers.softphone') ? <PhoneSoftphone /> : null}
                {/* The help assistant (rule 67): the store's switch + the permission. */}
                {ctx.tenantId && activeTenant?.has_assistant && ctx.can('help.assistant') ? (
                  <AssistantChat tenantId={ctx.tenantId} modules={modules} />
                ) : null}
                {/* Time clock (patches/0330): clock in / out with the counter PIN. */}
                {ctx.tenantId && (ctx.can('team.timeclock') || ctx.can('team.timeclock_manage')) ? <TimeClockButton /> : null}
                {/* Screen picture → Report a problem (Help & updates, 0229). */}
                {ctx.can('help.report_problem') ? <ReportProblemButton /> : null}
                <AnnouncementBell />
                <StaffTopBarActions
                  userName={profile?.full_name ?? profile?.username ?? ctx.email ?? ''}
                  login={{
                    username: profile?.username ?? null,
                    hasPin: pinState.withPin.has(ctx.userId),
                    counterPin: pinState.enabled,
                  }}
                />
              </div>
            </div>
          </header>
          <main className="min-w-0 flex-1 overflow-x-auto px-3 py-4 sm:px-6 sm:py-6">
            <UpdateWatcher />
            <SessionWatcher />
            <ProductNameSetter name={productNameFor(modules)} />
            <AnnouncementBanner />
            {/* Sol Jewelry Suite answered one of your problem reports (0229). */}
            <TicketAnswerBanner answers={answers} />
            <WebsiteWishesBanner count={wishCount} />
            <NewHeartsBanner hearts={newHearts} />
            {children}
          </main>
        </div>
      </div>
      </ShopTimeZoneProvider>
      </VoidReasonProvider>
      </PermissionsProvider>
      </AnnouncementsProvider>
    </I18nProvider>
  )
}
