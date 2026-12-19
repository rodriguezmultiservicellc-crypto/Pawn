'use client'

import { useMemo, useState, useSyncExternalStore } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  House,
  Users,
  ChatsCircle,
  Tray,
  Megaphone,
  Package,
  Coins,
  Scales,
  Timer,
  Stack,
  Wrench,
  Sparkle,
  CashRegister,
  ShoppingCart,
  ChartBar,
  Shield,
  UsersThree,
  Gear,
  ClockCounterClockwise,
  ArrowsLeftRight,
  Certificate,
  CaretDoubleLeft,
  CaretDoubleRight,
  CaretDown,
  Storefront,
  CreditCard,
  Calculator,
  Toolbox,
  GameController,
  Cards,
  DeviceMobile,
  CurrencyDollar,
  HandCoins,
  ClipboardText,
  Receipt,
  Bank,
  Wallet,
  ListBullets,
  ListChecks,
  MapTrifold,
  Globe,
  Broadcast,
  ShieldCheck,
  BookOpen,
  ArrowSquareIn,
  ArrowSquareOut,
  Plus,
  Truck,
  BookOpenText,
  Lifebuoy,
  VideoCamera,
  Handshake,
  SunHorizon,
  Kanban,
  CalendarBlank,
  Clock,
  Heart,
  WhatsappLogo,
  PhoneCall,
} from '@phosphor-icons/react'
import type { Icon } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import type { TenantRole, TenantType } from '@/types/database-aliases'
import { canOpenSettings, mayQuickIntake, type PermissionKey } from '@/lib/permissions/catalog'
import { isMenuLinkHidden } from '@/lib/nav/menu-links'
import { menuLabel, menuRows, resolveMenuLayout } from '@/lib/nav/menu-layout'
import { menuStyleVars, resolveMenuStyle } from '@/lib/nav/menu-style'
import { productNameFor } from '@/lib/branding/product-name'

/**
 * Staff sidebar. Module entries (Pawn / Repair / POS) render only when the
 * active tenant has the matching module enabled. Server-side proxy + RLS
 * are the actual gates — the sidebar just hides what the user can't reach.
 *
 * Collapse behavior:
 *   - User-toggled via the caret button at the top; choice persists in
 *     localStorage under `pawn.sidebar.collapsed`.
 *   - Phone-size viewport (≤800px) always shows the icon rail. The caret
 *     opens the full menu OVER the page (not beside it, which would push
 *     the page past the screen); a tap outside or a link closes it. The
 *     saved preference is the desktop one and is not touched on a phone.
 *   - Both values are read with useSyncExternalStore: the server snapshot
 *     (expanded, desktop) matches the server HTML, so there is no
 *     hydration mismatch; React switches to the real values right after.
 *
 * Group open / close:
 *   - Inventory, POS, Pawns, Repair and System tools each fold their
 *     sub-items away. Every group row (Sales CRM, Inventory, POS, Pawns,
 *     Repair, FFL, System tools) is a heading that toggles on a click
 *     anywhere in the row; Inventory's list is its "View inventory" row.
 *   - Closed groups persist in localStorage under
 *     `pawn.sidebar.groups.closed`. All groups start open.
 *   - A closed group that holds the current page lights its own row, so
 *     the user still sees where they are.
 *   - The icon rail (collapsed sidebar) ignores this and shows every icon:
 *     it has no heading row to reopen a group from.
 */

type Modules = {
  has_pawn: boolean
  has_repair: boolean
  has_retail: boolean
  /** Firearms / FFL (tenants.has_firearms): the FFL group. */
  has_firearms: boolean
  /** Sales CRM (tenants.has_clienteling): the Sales CRM group. Not given = off. */
  has_clienteling?: boolean
  /** AI phone answering (tenants.has_voice_answering, patches/0317): the Calls link. Not given = off. */
  has_voice_answering?: boolean
  /** RingCentral phone system (tenants.has_phone_system, patches/0324): the Calls link too. Not given = off. */
  has_phone_system?: boolean
  /** Shipping labels (tenants.has_shipping_labels, patches/0339): the Shipping labels link. Not given = off. */
  has_shipping_labels?: boolean
}

type Tenant = {
  tenant_type: TenantType | null
  parent_tenant_id: string | null
}

// Billing is an owner power, not a permission (catalog.ts): it stays on the role.
const BILLING_ROLES = new Set<TenantRole>(['owner', 'chain_admin'])

const MOBILE_QUERY = '(max-width: 800px)'
const STORAGE_KEY = 'pawn.sidebar.collapsed'

const COLLAPSED_EVENT = 'pawn:sidebar-collapsed'

function readIsMobile(): boolean {
  return window.matchMedia(MOBILE_QUERY).matches
}

function subscribeIsMobile(onChange: () => void): () => void {
  const mql = window.matchMedia(MOBILE_QUERY)
  mql.addEventListener('change', onChange)
  return () => mql.removeEventListener('change', onChange)
}

function serverFalse(): boolean {
  return false
}

// Same ids as MenuGroupId (lib/nav/menu-links): a store's hidden links are keyed by them.
type GroupId = 'messaging' | 'inventory' | 'pos' | 'pawns' | 'repair' | 'ffl' | 'clienteling' | 'accounting' | 'tools'

const GROUPS_KEY = 'pawn.sidebar.groups.closed'
const GROUPS_EVENT = 'pawn:sidebar-groups'

// The closed groups as one comma-joined string: a primitive snapshot, so
// useSyncExternalStore compares it by value. The server snapshot is ''
// (all open), which keeps hydration identical to the server HTML; React
// switches to the stored value right after.
function readClosedGroups(): string {
  try {
    return localStorage.getItem(GROUPS_KEY) ?? ''
  } catch {
    return ''
  }
}

function serverClosedGroups(): string {
  return ''
}

function subscribeClosedGroups(onChange: () => void): () => void {
  window.addEventListener('storage', onChange)
  window.addEventListener(GROUPS_EVENT, onChange)
  return () => {
    window.removeEventListener('storage', onChange)
    window.removeEventListener(GROUPS_EVENT, onChange)
  }
}

function readUserPreference(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

function subscribeUserPreference(onChange: () => void): () => void {
  window.addEventListener('storage', onChange)
  window.addEventListener(COLLAPSED_EVENT, onChange)
  return () => {
    window.removeEventListener('storage', onChange)
    window.removeEventListener(COLLAPSED_EVENT, onChange)
  }
}

export function Sidebar({
  modules,
  tenantRole,
  permissions,
  tenant,
  consignmentEnabled = false,
  allStores = false,
  hiddenLinks,
  menuLayout,
  preview = false,
  dots,
  menuStyle,
}: {
  modules: Modules
  /** Only for owner powers that are not permissions (Billing). */
  tenantRole: TenantRole | null
  /** What the person can do at this shop (patches/0191): which links show.
   *  Admin > Menu's preview passes a role's defaults. */
  permissions: ReadonlyArray<PermissionKey>
  tenant?: Tenant
  /** settings.consignment_enabled — hides the Consignors entry when off. */
  consignmentEnabled?: boolean
  /** The person runs 2+ stores (loadPortfolioScope) — shows "All stores". */
  allStores?: boolean
  /** Links unticked for this store (or its store type) on Admin > Tenants >
   *  Menu. Display only, never a permission. */
  hiddenLinks?: ReadonlyArray<string>
  /** The store's (or its store type's) menu layout as stored, patches/0179.
   *  Null / missing = the program's default menu. */
  menuLayout?: unknown
  /** Admin > Menu's live preview: not pinned to the window, links do not
   *  navigate, and folding / collapsing never touches the person's own
   *  saved sidebar. */
  preview?: boolean
  /** Links that show a dot: something new there (Help & updates: a What's
   *  new entry not seen, or an answer to a problem report not opened). */
  dots?: ReadonlyArray<string>
  /** The store's (or its type's) menu colors + font as stored (patches/0231).
   *  Null / missing = the default theme. Resolved and checked here. */
  menuStyle?: unknown
}) {
  const { t, lang } = useI18n()
  const dotted = new Set(preview ? [] : (dots ?? []))
  const styleVars = useMemo(() => menuStyleVars(resolveMenuStyle(menuStyle)), [menuStyle])
  const layout = useMemo(() => resolveMenuLayout(menuLayout), [menuLayout])
  const realPathname = usePathname()
  // Nothing on the admin page is a staff page: nothing lights up in preview.
  const pathname = preview ? '' : realPathname
  const realIsMobile = useSyncExternalStore(subscribeIsMobile, readIsMobile, serverFalse)
  const isMobile = preview ? false : realIsMobile
  const realCollapsed = useSyncExternalStore(
    subscribeUserPreference,
    readUserPreference,
    serverFalse,
  )
  const [previewCollapsed, setPreviewCollapsed] = useState(false)
  const preferCollapsed = preview ? previewCollapsed : realCollapsed
  // On a phone the full menu is a sheet over the page, open until a link is
  // followed (the path changes) or the page behind it is tapped.
  const [sheetOpenAt, setSheetOpenAt] = useState<string | null>(null)
  const sheetOpen = isMobile && sheetOpenAt === pathname
  const collapsed = isMobile ? !sheetOpen : preferCollapsed

  const toggle = () => {
    if (preview) {
      setPreviewCollapsed((v) => !v)
      return
    }
    if (isMobile) {
      setSheetOpenAt(sheetOpen ? null : pathname)
      return
    }
    try {
      localStorage.setItem(STORAGE_KEY, preferCollapsed ? '0' : '1')
    } catch {}
    window.dispatchEvent(new Event(COLLAPSED_EVENT))
  }

  const realClosedGroups = useSyncExternalStore(
    subscribeClosedGroups,
    readClosedGroups,
    serverClosedGroups,
  )
  const [previewClosedGroups, setPreviewClosedGroups] = useState('')
  const closedGroups = new Set(
    (preview ? previewClosedGroups : realClosedGroups).split(',').filter(Boolean),
  )

  const toggleGroup = (group: GroupId) => {
    const next = new Set(closedGroups)
    if (next.has(group)) next.delete(group)
    else next.add(group)
    if (preview) {
      setPreviewClosedGroups([...next].join(','))
      return
    }
    try {
      localStorage.setItem(GROUPS_KEY, [...next].join(','))
    } catch {}
    window.dispatchEvent(new Event(GROUPS_EVENT))
  }

  const can = (key: PermissionKey) => permissions.includes(key)
  const canSeeAudit = can('reports.audit')
  // Collections (brief Phase 4.3): whoever can take a payment can see who owes.
  const canSeeCollections = can('pawn.collections')
  const canSeeSettings = canOpenSettings(can)
  const canSeeBilling = !!tenantRole && BILLING_ROLES.has(tenantRole)
  // Stock counts and vault audits (patches/0075).
  const canSeeCounts = can('inventory.count')
  // Who works the bench (repair timer).
  const canSeeMyJobs = can('repair.bench')
  // Who issues bench materials to the technicians (patches/0136).
  const canSeeBenchStock = can('repair.manage')
  // Who receives stock from vendors (patches/0140).
  const canSeeReceiving = can('inventory.receiving')
  const canSeeTransfers =
    tenant?.tenant_type === 'shop' && !!tenant.parent_tenant_id

  type NavItem = {
    kind: 'item'
    href: string
    label: string
    icon: Icon
    disabled?: boolean
    visible?: boolean
    /** Highlight for every path under this prefix, when href is a deep link. */
    activePrefix?: string
    /** Sub-item of the entry above it: indented, 16px icon. */
    child?: boolean
    /** Group label over its children: not a link, never active, hidden
     *  when the sidebar is collapsed (the children's icons remain). */
    heading?: boolean
    /** The open / close group this row belongs to. The row without
     *  `child` is the group's own row and carries the caret. */
    group?: GroupId
    /** The group's own page repeated as its first sub-item ("View
     *  inventory"). While the group is open it lights up instead of the
     *  group row. The icon rail shows it: the heading has no icon there. */
    listRow?: boolean
  }
  type NavSection = {
    /** Visual divider between groups. Renders as a hairline (collapsed)
     *  or a hairline + uppercase muted label (expanded). */
    kind: 'section'
  }

  /** What a link IS: label, icon, who sees it. WHERE it sits (order,
   *  group, dividers) and a store's own label come from the store's menu
   *  layout (lib/nav/menu-layout, patches/0179). */
  type ItemDef = { href: string; label: string; icon: Icon; visible?: boolean; heading?: boolean }

  // A link added here must be added to MENU_LINKS (lib/nav/menu-links.ts)
  // too — its test reads this list and fails when they differ. The order
  // here does not matter; the default order is MENU_LINKS'.
  const defs: ItemDef[] = [
    { href: '/dashboard', label: t.nav.dashboard, icon: House },
    { href: '/customers', label: t.nav.customers, icon: Users },
    // Messaging (Eddy, 2026-12-17): the text inbox (two-way texting, patches/0296) and
    // text campaigns (patches/0310). The heading shows while either is there.
    { href: '#messaging', label: t.nav.messaging, icon: ChatsCircle, visible: can('customers.text_inbox') || can('customers.whatsapp') || can('customers.text_campaigns') || ((modules.has_voice_answering === true || modules.has_phone_system === true) && can('customers.phone_calls')), heading: true },
    { href: '/messages', label: t.nav.textInbox, icon: Tray, visible: can('customers.text_inbox') },
    // Opens the inbox on its WhatsApp tab (Eddy, 2026-12-18).
    { href: '/messages/whatsapp', label: t.nav.whatsapp, icon: WhatsappLogo, visible: can('customers.whatsapp') },
    // Calls the AI answered (patches/0317): the store's switch AND the permission.
    { href: '/calls', label: t.nav.phoneCalls, icon: PhoneCall, visible: (modules.has_voice_answering === true || modules.has_phone_system === true) && can('customers.phone_calls') },
    { href: '/campaigns', label: t.nav.textCampaigns, icon: Megaphone, visible: can('customers.text_campaigns') },
    // Sales CRM (patches/0241, 0243, 0247): the heading, My day and the Pipeline for everyone who
    // uses it ('clienteling.use'); the team page needs 'clienteling.manage' ON
    // TOP of it, as the page itself does. Without 'clienteling.use' the whole
    // group is gone.
    { href: '#clienteling', label: t.nav.salesCrm, icon: Handshake, visible: modules.has_clienteling === true && can('clienteling.use'), heading: true },
    { href: '/clienteling', label: t.nav.myDay, icon: SunHorizon, visible: modules.has_clienteling === true && can('clienteling.use') },
    { href: '/clienteling/calendar', label: t.nav.crmCalendar, icon: CalendarBlank, visible: modules.has_clienteling === true && can('clienteling.use') },
    { href: '/clienteling/pipeline', label: t.nav.crmPipeline, icon: Kanban, visible: modules.has_clienteling === true && can('clienteling.use') },
    { href: '/clienteling/website-wishes', label: t.nav.crmWebsiteWishes, icon: Heart, visible: modules.has_clienteling === true && can('clienteling.use') },
    { href: '/clienteling/team', label: t.nav.crmTeam, icon: UsersThree, visible: modules.has_clienteling === true && can('clienteling.use') && can('clienteling.manage') },
    // Inventory — a heading that opens / closes its group, not a link (Eddy,
    // 2026-12-04); "View inventory" under it is the link to the list. Its
    // key stays '/inventory' so saved menus and unticked links still match.
    { href: '/inventory', label: t.nav.inventory, icon: Package, heading: true },
    { href: '/inventory/new', label: t.nav.newItem, icon: Plus },
    { href: '/inventory/receiving', label: t.nav.receiving, icon: Truck, visible: canSeeReceiving },
    // A supplier's catalog (Quality Gold…), never store inventory (patches/0217).
    { href: '/inventory/supplier-catalog', label: t.nav.supplierCatalog, icon: BookOpenText, visible: can('inventory.supplier_catalog') },
    { href: '/inventory/counts', label: t.nav.counts, icon: ListChecks, visible: canSeeCounts },
    // The store's drawing: cases and trays (patches/0304). Every staff member looks.
    { href: '/inventory/floor-plan', label: t.nav.floorPlan, icon: MapTrifold },
    // A vendor's pieces on memo (patches/0325): on the floor, the vendor's until sold.
    { href: '/inventory/memo', label: t.nav.memoStock, icon: Handshake, visible: can('inventory.memo') },
    // Consigned goods ARE inventory, the shop just doesn't own them.
    { href: '/consignors', label: t.nav.consignors, icon: HandCoins, visible: consignmentEnabled },
    { href: '/inventory/transfers', label: t.nav.transfers, icon: ArrowsLeftRight, visible: canSeeTransfers },
    // Sessions: the registers (open / close) and today's sales, layaways and
    // pawns (Eddy, 2026-12-04 — it was the POS page). A pawn-only shop has a
    // pawn drawer too.
    { href: '/sessions', label: t.nav.sessions, icon: CashRegister, visible: modules.has_retail || modules.has_pawn },
    // POS — a heading over the sale pages. The longest matching root wins,
    // so /pos/sales/123 lights Sale history.
    { href: '#pos', label: t.nav.pos, icon: ShoppingCart, visible: modules.has_retail, heading: true },
    { href: '/pos/sales/new', label: t.nav.newSale, icon: Plus, visible: modules.has_retail },
    { href: '/pos/layaways', label: t.nav.layawayList, icon: Wallet, visible: modules.has_retail },
    { href: '/pos/sales', label: t.nav.saleHistory, icon: Receipt, visible: modules.has_retail },
    // Orders paid on the shop's website (patches/0078).
    { href: '/pos/online-orders', label: t.nav.onlineOrders, icon: Globe, visible: modules.has_retail && can('pos.sell') },
    // Live sale (TikTok live, patches/0152): hold by username, pay by link.
    { href: '/pos/live', label: t.nav.liveSale, icon: Broadcast, visible: modules.has_retail && can('pos.sell') },
    // Shipping labels through EasyPost (patches/0339): buy, print, ring up.
    { href: '/pos/labels', label: t.nav.shippingLabels, icon: Package, visible: modules.has_retail && modules.has_shipping_labels === true && can('pos.shipping_labels') },
    // Pawns — a heading (not a link) over the pawn counter's pages.
    { href: '#pawns', label: t.nav.pawns, icon: Coins, visible: modules.has_pawn, heading: true },
    { href: '/pawn/new', label: t.nav.newPawn, icon: Plus, visible: modules.has_pawn },
    { href: '/pawn', label: t.nav.pawns, icon: Coins, visible: modules.has_pawn },
    { href: '/buy/new', label: t.nav.buyOutright, icon: HandCoins, visible: modules.has_pawn },
    // Every buy, newest first; a buy's own page (/buy/<id>) lights it up.
    { href: '/buy', label: t.nav.buys, icon: ClipboardText, visible: modules.has_pawn },
    // The police report: every pawn and buy (compliance_log).
    { href: '/reports/police-report', label: t.nav.compliance, icon: Shield, visible: modules.has_pawn },
    // Repair — a heading over the bench's pages.
    { href: '#repair', label: t.nav.repair, icon: Wrench, visible: modules.has_repair, heading: true },
    { href: '/repair/new', label: t.nav.newRepair, icon: Plus, visible: modules.has_repair },
    // Phone: envelope number + photos, finished on the computer (patches/0209).
    { href: '/repair/quick', label: t.nav.quickIntake, icon: DeviceMobile, visible: modules.has_repair && mayQuickIntake(can) },
    { href: '/repair', label: t.nav.repairs, icon: Wrench, visible: modules.has_repair },
    // The technician's bench: their jobs + Start / Stop timer.
    { href: '/repair/my-jobs', label: t.nav.myJobs, icon: Timer, visible: modules.has_repair && canSeeMyJobs },
    // Wire, solder, gold stock… issued to the technicians by weight.
    { href: '/repair/bench-stock', label: t.nav.benchStock, icon: Stack, visible: modules.has_repair && canSeeBenchStock },
    { href: '/repair/quotes', label: t.nav.quotes, icon: Sparkle, visible: modules.has_repair },
    // Outside workshops: what is out, the workshops, the store's bench mode (patches/0331).
    { href: '/repair/workshops', label: t.nav.workshops, icon: Truck, visible: modules.has_repair && can('repair.send_out') },
    // FFL (patches/0153): the gun log and transfers between licensees.
    { href: '#ffl', label: t.nav.ffl, icon: ShieldCheck, visible: modules.has_firearms && can('pawn.firearms'), heading: true },
    { href: '/ffl', label: t.nav.gunLog, icon: BookOpen, visible: modules.has_firearms && can('pawn.firearms') },
    { href: '/ffl/transfers/in', label: t.nav.transferIn, icon: ArrowSquareIn, visible: modules.has_firearms && can('pawn.firearms') },
    { href: '/ffl/transfers/out', label: t.nav.transferOut, icon: ArrowSquareOut, visible: modules.has_firearms && can('pawn.firearms') },
    // Accounting — what the store owes (deliveries, memo bills, workshops).
    { href: '#accounting', label: t.nav.accounting, icon: Bank, heading: true },
    { href: '/accounting/payables', label: t.nav.payables, icon: Wallet, visible: canSeeReceiving },
    // What partner stores owe for repair work done for them (patches/0334).
    { href: '/accounting/receivables', label: t.nav.receivables, icon: HandCoins, visible: modules.has_repair && can('repair.partner_charges') },
    // System tools — a heading. Each link follows its own permission; with
    // none left the heading goes too.
    { href: '#system-tools', label: t.nav.systemTools, icon: Toolbox, heading: true },
    // Sell metal — rung up as a sale, so a retail-only shop gets it too.
    { href: '/buy/sell', label: t.nav.sellMetal, icon: Coins, visible: (modules.has_pawn || modules.has_retail) && can('buys.sell_metal') },
    // The page itself needs pawn or retail (it redirects otherwise).
    { href: '/inventory/spot-prices', label: t.nav.spotPrices, icon: Scales, visible: (modules.has_pawn || modules.has_retail) && can('tools.spot_prices') },
    { href: '/appraisals', label: t.nav.appraisals, icon: Certificate, visible: can('appraisals.use') },
    { href: '/tools', label: t.nav.tools, icon: Calculator, visible: can('tools.calculators') },
    { href: '/tools/game', label: t.nav.game, icon: GameController, visible: can('tools.game') },
    { href: '/tools/solitaire', label: t.nav.solitaire, icon: Cards, visible: can('tools.solitaire') },
    { href: '/collections', label: t.nav.collections, icon: CurrencyDollar, visible: canSeeCollections },
    // Year-end totals (managers by default).
    { href: '/reports/1099', label: t.nav.form1099, icon: Receipt, visible: can('reports.tax_1099') },
    // The shop's Stripe deposits + transactions (owner by default).
    { href: '/reports/stripe', label: t.nav.stripeMoney, icon: CreditCard, visible: can('reports.stripe') },
    { href: '/audit', label: t.nav.audit, icon: ClockCounterClockwise, visible: canSeeAudit },
    { href: '/inventory/listings/ebay', label: t.nav.ebayListings, icon: Storefront, visible: modules.has_retail },
    { href: '/reports', label: t.nav.reports, icon: ChartBar },
    // Agency forms from the business profile (patches/0110): owner only,
    // the profile holds the EIN and bank.
    { href: '/government-forms', label: t.nav.governmentForms, icon: Bank, visible: canSeeBilling },
    // Clock in / out with the counter PIN; hours (patches/0330).
    { href: '/timeclock', label: t.nav.timeClock, icon: Clock, visible: can('team.timeclock') || can('team.timeclock_manage') },
    { href: '/team', label: t.nav.team, icon: UsersThree, visible: can('team.view') },
    { href: '/billing', label: t.nav.billing, icon: CreditCard, visible: canSeeBilling },
    { href: '/settings', label: t.nav.settings, icon: Gear, visible: canSeeSettings },
    // What's new + Report a problem (patches/0229): every staff member.
    { href: '/help', label: t.nav.help, icon: Lifebuoy },
    // How-to videos (patches/0233): every staff member.
    { href: '/help/videos', label: t.nav.howToVideos, icon: VideoCamera },
  ]
  const defByHref = new Map(defs.map((d) => [d.href, d]))

  // The menu as this store lays it out. "All stores" is about the PERSON,
  // not the store, so it is always first; "View inventory" always opens the
  // Inventory group.
  const allItems: Array<NavItem | NavSection> = [
    { kind: 'item', href: '/all-stores', label: t.nav.allStores, icon: Storefront, visible: allStores },
  ]
  for (const row of menuRows(layout)) {
    if (row.kind === 'divider') {
      allItems.push({ kind: 'section' })
      continue
    }
    const d = defByHref.get(row.key)
    if (!d) continue
    allItems.push({
      kind: 'item',
      href: d.href,
      label: menuLabel(layout, row.key, lang) ?? d.label,
      icon: d.icon,
      visible: d.visible,
      heading: d.heading,
      group: row.group,
      child: row.child,
    })
    if (row.isGroup && row.key === '/inventory') {
      allItems.push({
        kind: 'item',
        href: '/inventory',
        group: 'inventory',
        label: t.nav.viewInventory,
        icon: ListBullets,
        child: true,
        listRow: true,
      })
    }
  }

  // What this STORE shows: the links unticked for it (or its store type)
  // are gone, a whole group with its own row. A heading (Pawns, Repair…)
  // with nothing left under it goes too.
  const hidden = new Set(hiddenLinks ?? [])
  const shownByStore = allItems.filter(
    (it) => it.kind === 'section' || !isMenuLinkHidden(hidden, it),
  )
  const groupsLeft = new Set(
    shownByStore
      .filter((it): it is NavItem => it.kind === 'item' && !!it.child && it.visible !== false)
      .map((it) => it.group),
  )
  const items = shownByStore.filter(
    (it) => it.kind === 'section' || !it.heading || groupsLeft.has(it.group),
  )

  // The longest visible root that contains the current path.
  const bestActiveRoot = items.reduce<string | null>((best, it) => {
    if (it.kind !== 'item' || it.visible === false || it.heading) return best
    const root = it.activePrefix ?? it.href
    const hit = pathname === root || pathname.startsWith(root + '/')
    return hit && (!best || root.length > best.length) ? root : best
  }, null)

  const visibleItems = items.filter(
    (it): it is NavItem => it.kind === 'item' && it.visible !== false,
  )
  // The group holding the current page: its row lights up while closed.
  const activeGroup =
    visibleItems.find(
      (it) => !it.heading && (it.activePrefix ?? it.href) === bestActiveRoot,
    )?.group ?? null
  // Only a group with something under it gets a caret.
  const groupsWithChildren = new Set(
    visibleItems.filter((it) => it.child && it.group).map((it) => it.group),
  )
  const groupsWithListRow = new Set(
    visibleItems.filter((it) => it.listRow && it.group).map((it) => it.group),
  )
  // A dotted link inside a group: the group's row shows the dot too, so a
  // closed group (Sales CRM → Website wishes) never hides it.
  const dottedGroups = new Set(
    visibleItems.filter((it) => it.child && it.group && dotted.has(it.href)).map((it) => it.group),
  )
  const groupDot = (group?: GroupId) =>
    group && isClosed(group) && dottedGroups.has(group) ? (
      <span aria-hidden className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-[var(--mn-active)] ring-2 ring-[var(--mn-bg)]" />
    ) : null
  // The icon rail shows every icon, so nothing counts as closed there.
  const isClosed = (group?: GroupId) =>
    !collapsed && !!group && closedGroups.has(group)

  const widthClass = collapsed ? 'w-16' : 'w-52'
  const itemPadX = collapsed ? 'px-0 justify-center' : 'px-3'
  // The page you are on: a 2px bar in the highlight color on the left edge,
  // label + icon in the highlight color, no fill (Eddy, 2026-12-10).
  const rowTone = (lit: boolean) =>
    lit
      ? 'relative text-[var(--mn-active)] before:absolute before:inset-y-0 before:left-0 before:w-[2px] before:bg-[var(--mn-active)] before:content-[""]'
      : 'text-[var(--mn-muted)] hover:bg-[var(--mn-hover)] hover:text-[var(--mn-text)]'
  const groupCaret = (open: boolean) => (
    <CaretDown
      size={14}
      weight="bold"
      className={`shrink-0 transition-transform ${open ? '' : '-rotate-90'}`}
    />
  )

  const iconOf = (it: NavItem) => {
    const I = it.icon
    return <I size={it.child ? 16 : 18} weight="regular" />
  }

  return (
    // The menu and the page scroll on their own (Eddy, 2026-11-26): the menu
    // is pinned to the window's height and scrolls inside itself; reaching its
    // end never scrolls the page (overscroll-contain).
    <>
    {sheetOpen ? (
      <>
        {/* Keeps the rail's room in the row while the sheet covers it. */}
        <div className="w-16 shrink-0" aria-hidden />
        <button
          type="button"
          onClick={() => setSheetOpenAt(null)}
          aria-label={t.common.collapseSidebar}
          className="fixed inset-0 z-40 bg-navy/40"
        />
      </>
    ) : null}
    <nav
      className={`${preview ? 'relative h-[70vh] rounded-xl' : sheetOpen ? 'fixed left-0 top-0 z-50 h-dvh shadow-lg' : 'sticky top-0 h-dvh'} flex ${widthClass} shrink-0 flex-col gap-0.5 self-start overflow-y-auto overscroll-contain bg-[var(--mn-bg)] [font-family:var(--mn-font)] [&>*]:shrink-0 px-2 py-4 transition-[width] duration-150 [scrollbar-color:var(--mn-scroll)_transparent] [scrollbar-width:thin]`}
      aria-label="Primary"
      style={styleVars as React.CSSProperties}
      // In preview a click never leaves the admin page.
      onClickCapture={
        preview
          ? (e) => {
              if ((e.target as HTMLElement).closest('a')) e.preventDefault()
            }
          : undefined
      }
    >
      {/* The app's name sits at the top of the menu (Eddy, 2026-12-11; it was
          in the header). The icon rail has no room for it: only the button. */}
      <div className={`mb-2 flex items-center gap-1 ${collapsed ? 'justify-center' : 'pl-3'}`}>
        {collapsed ? null : (
          <Link
            href="/dashboard"
            className="min-w-0 flex-1 rounded-md font-display text-lg font-bold leading-tight text-[var(--mn-text)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mn-ring)]"
          >
            {productNameFor(modules)}
          </Link>
        )}
        <button
          type="button"
          onClick={toggle}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[var(--mn-muted)] hover:bg-[var(--mn-hover)] hover:text-[var(--mn-text)] focus:outline-none focus:ring-2 focus:ring-[var(--mn-ring)]"
          title={collapsed ? t.common.expandSidebar : t.common.collapseSidebar}
          aria-label={collapsed ? t.common.expandSidebar : t.common.collapseSidebar}
          aria-expanded={!collapsed}
        >
          {collapsed ? (
            <CaretDoubleRight size={16} weight="bold" />
          ) : (
            <CaretDoubleLeft size={16} weight="bold" />
          )}
        </button>
      </div>

      {items
        .filter(
          (it) =>
            it.kind === 'section' ||
            (it.visible !== false &&
              !(it.child && isClosed(it.group))),
        )
        // Drop a section divider whose group is empty (all items filtered
        // out by visibility) or that lands at the end of the list. Two
        // passes:
        //   - reduce: never push a section if the previous accepted entry
        //     is also a section (collapses adjacent dividers from a
        //     fully-hidden group).
        //   - then drop a trailing section if the list ends with one.
        .reduce<Array<NavItem | NavSection>>((acc, it) => {
          if (it.kind === 'section') {
            const last = acc[acc.length - 1]
            if (!last || last.kind === 'section') return acc
          }
          acc.push(it)
          return acc
        }, [])
        .filter((it, idx, arr) => !(it.kind === 'section' && idx === arr.length - 1))
        .map((it, idx) => {
          if (it.kind === 'section') {
            return (
              <div
                key={`sep-${idx}`}
                role="separator"
                className="my-2 border-t border-[var(--mn-line)]"
              />
            )
          }
          if (it.heading) {
            if (collapsed) return null
            const group = it.group
            const open = !isClosed(group)
            const lit = !open && activeGroup === group
            return (
              <button
                key={it.href}
                type="button"
                onClick={() => group && toggleGroup(group)}
                aria-expanded={open}
                title={it.label}
                className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mn-ring)] ${rowTone(lit)}`}
              >
                <span className={`relative ${lit ? 'text-[var(--mn-active)]' : 'text-[var(--mn-muted)]'}`}>
                  {iconOf(it)}
                  {groupDot(group)}
                </span>
                {/* Wraps instead of truncating: "Herramientas del sistema"
                    does not fit on one line at this width. */}
                <span className="min-w-0 flex-1 leading-tight">{it.label}</span>
                {groupCaret(open)}
              </button>
            )
          }
          const activeRoot = it.activePrefix ?? it.href
          // A group's own row (Inventory, POS) carries the caret.
          const caretGroup =
            !collapsed && !it.child && it.group && groupsWithChildren.has(it.group)
              ? it.group
              : null
          const groupOpen = !isClosed(it.group)
          // Only the most specific match lights up: /inventory/counts is
          // Counts, not Inventory as well — unless Inventory is closed and
          // Counts is hidden, then Inventory stands in for it.
          // An open group with a "View …" row lets that row light up
          // for the group's own page instead of the group row.
          const isActive =
            (activeRoot === bestActiveRoot &&
              !(caretGroup && groupOpen && groupsWithListRow.has(caretGroup))) ||
            (!!caretGroup && !groupOpen && activeGroup === caretGroup)
          if (it.disabled) {
            return (
              <span
                key={it.href}
                className={`flex cursor-not-allowed items-center gap-2 rounded-lg ${itemPadX} py-2 text-sm text-[var(--mn-faint)]`}
                aria-disabled
                title={collapsed ? it.label : `${it.label} — coming soon`}
              >
                <span className="text-[var(--mn-faint)]">{iconOf(it)}</span>
                {collapsed ? null : <span className="truncate">{it.label}</span>}
              </span>
            )
          }
          if (caretGroup) {
            const caretLabel = (
              groupOpen ? t.common.collapseGroup : t.common.expandGroup
            ).replace('{group}', it.label)
            return (
              <div
                key={it.href}
                className={`flex items-center rounded-lg text-sm font-medium transition-colors ${rowTone(isActive)}`}
              >
                <Link
                  href={it.href}
                  className="flex min-w-0 flex-1 items-center gap-2 rounded-lg py-2 pl-3"
                >
                  <span className={`relative ${isActive ? 'text-[var(--mn-active)]' : 'text-[var(--mn-muted)]'}`}>
                    {iconOf(it)}
                    {groupDot(caretGroup)}
                  </span>
                  <span className="truncate">{it.label}</span>
                </Link>
                <button
                  type="button"
                  onClick={() => toggleGroup(caretGroup)}
                  aria-expanded={groupOpen}
                  aria-label={caretLabel}
                  title={caretLabel}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-[var(--mn-lit)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mn-ring)]"
                >
                  {groupCaret(groupOpen)}
                </button>
              </div>
            )
          }
          return (
            <Link
              key={it.listRow ? `${it.href}#list` : it.href}
              href={it.href}
              className={`flex items-center gap-2 rounded-lg ${it.child && !collapsed ? 'pl-8 pr-3 py-1.5' : `${itemPadX} py-2`} text-sm font-medium transition-colors ${rowTone(isActive)}`}
              title={collapsed ? it.label : undefined}
              aria-label={collapsed ? it.label : undefined}
            >
              <span className={`relative ${isActive ? 'text-[var(--mn-active)]' : 'text-[var(--mn-muted)]'}`}>
                {iconOf(it)}
                {dotted.has(it.href) ? (
                  <span aria-hidden className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-[var(--mn-active)] ring-2 ring-[var(--mn-bg)]" />
                ) : null}
              </span>
              {collapsed ? null : <span className="truncate">{it.label}</span>}
              {dotted.has(it.href) && !collapsed ? <span className="sr-only">{t.help.newBadge}</span> : null}
            </Link>
          )
        })}
    </nav>
    </>
  )
}
