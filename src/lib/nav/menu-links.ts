import type { Dictionary } from '@/lib/i18n/en'

/**
 * The staff side menu, as a list a store can be configured against
 * (patches/0178; Eddy, 2026-12-02: "a page for every store in the admin
 * where I check what links show in the menu").
 *
 * `tenants.menu_hidden_links` holds the keys the platform operator UNTICKED
 * for a store on Admin > Tenants > Menu. A key is the link's path exactly as
 * src/components/layout/Sidebar.tsx writes its `href` (a group that is only
 * a heading uses its '#…' href). Hidden, not shown, is what is stored: a
 * link added to the program later shows everywhere until someone unticks it.
 *
 * This is DISPLAY ONLY. It is not a permission — the module switches
 * (has_pawn, has_repair, has_retail, has_firearms, has_clienteling), the roles and RLS stay
 * the gates, and a hidden page still opens from its address.
 *
 * A link added to the Sidebar must be added here too: menu-links.test.ts
 * reads the Sidebar's source and fails when the two lists differ.
 */

export type MenuGroupId = 'messaging' | 'inventory' | 'pos' | 'pawns' | 'repair' | 'ffl' | 'clienteling' | 'accounting' | 'tools'

/** The module a link belongs to; with that module off the store never sees it anyway. */
export type MenuModule = 'pawn' | 'repair' | 'retail' | 'firearms' | 'clienteling' | 'voice' | 'shipping' | 'pawn_or_retail'

export type MenuLink = {
  /** The Sidebar item's href. */
  key: string
  /** Its label in the dictionary's `nav` block. */
  label: keyof Dictionary['nav']
  /** The group it sits under (Inventory, POS, Pawns…). */
  group?: MenuGroupId
  /** The group's own row: unticking it hides everything under it. */
  isGroup?: true
  module?: MenuModule
}

/** The row that stands for each group. Unticking it hides the whole group. */
export const MENU_GROUP_KEY: Record<MenuGroupId, string> = {
  messaging: '#messaging',
  inventory: '/inventory',
  pos: '#pos',
  pawns: '#pawns',
  repair: '#repair',
  ffl: '#ffl',
  clienteling: '#clienteling',
  accounting: '#accounting',
  tools: '#system-tools',
}

/** Sidebar links that are about the PERSON, not the store, so no store hides them. */
export const MENU_LINKS_NOT_PER_STORE: ReadonlyArray<string> = ['/all-stores']

/** The DEFAULT menu order: defaultMenuLayout() (menu-layout.ts) is built from it. */
export const MENU_LINKS: ReadonlyArray<MenuLink> = [
  { key: '/dashboard', label: 'dashboard' },
  { key: '/customers', label: 'customers' },
  // Messaging (Eddy, 2026-12-17: "rename to Messaging"): the text inbox
  // (two-way texting, patches/0296) and text campaigns (patches/0310).
  { key: '#messaging', label: 'messaging', group: 'messaging', isGroup: true },
  { key: '/messages', label: 'textInbox', group: 'messaging' },
  { key: '/messages/whatsapp', label: 'whatsapp', group: 'messaging' },
  { key: '/calls', label: 'phoneCalls', group: 'messaging', module: 'voice' },
  { key: '/campaigns', label: 'textCampaigns', group: 'messaging' },

  // Sales CRM (patches/0241, 0243, 0247): only where the store has it switched on.
  { key: '#clienteling', label: 'salesCrm', group: 'clienteling', isGroup: true, module: 'clienteling' },
  { key: '/clienteling', label: 'myDay', group: 'clienteling', module: 'clienteling' },
  { key: '/clienteling/calendar', label: 'crmCalendar', group: 'clienteling', module: 'clienteling' },
  { key: '/clienteling/pipeline', label: 'crmPipeline', group: 'clienteling', module: 'clienteling' },
  { key: '/clienteling/website-wishes', label: 'crmWebsiteWishes', group: 'clienteling', module: 'clienteling' },
  { key: '/clienteling/team', label: 'crmTeam', group: 'clienteling', module: 'clienteling' },

  { key: '/inventory', label: 'inventory', group: 'inventory', isGroup: true },
  { key: '/inventory/new', label: 'newItem', group: 'inventory' },
  { key: '/inventory/receiving', label: 'receiving', group: 'inventory' },
  { key: '/inventory/supplier-catalog', label: 'supplierCatalog', group: 'inventory' },
  { key: '/inventory/counts', label: 'counts', group: 'inventory' },
  { key: '/inventory/floor-plan', label: 'floorPlan', group: 'inventory' },
  { key: '/inventory/memo', label: 'memoStock', group: 'inventory' },
  { key: '/consignors', label: 'consignors', group: 'inventory' },
  { key: '/inventory/transfers', label: 'transfers', group: 'inventory' },

  // Registers open / close + today's activity (Eddy, 2026-12-04: its own link).
  { key: '/sessions', label: 'sessions', module: 'pawn_or_retail' },

  { key: '#pos', label: 'pos', group: 'pos', isGroup: true, module: 'retail' },
  { key: '/pos/sales/new', label: 'newSale', group: 'pos', module: 'retail' },
  { key: '/pos/layaways', label: 'layawayList', group: 'pos', module: 'retail' },
  { key: '/pos/sales', label: 'saleHistory', group: 'pos', module: 'retail' },
  { key: '/pos/online-orders', label: 'onlineOrders', group: 'pos', module: 'retail' },
  { key: '/pos/live', label: 'liveSale', group: 'pos', module: 'retail' },
  // Shipping labels through EasyPost (patches/0339).
  { key: '/pos/labels', label: 'shippingLabels', group: 'pos', module: 'shipping' },

  { key: '#pawns', label: 'pawns', group: 'pawns', isGroup: true, module: 'pawn' },
  { key: '/pawn/new', label: 'newPawn', group: 'pawns', module: 'pawn' },
  { key: '/pawn', label: 'pawns', group: 'pawns', module: 'pawn' },
  { key: '/buy/new', label: 'buyOutright', group: 'pawns', module: 'pawn' },
  { key: '/buy', label: 'buys', group: 'pawns', module: 'pawn' },
  { key: '/reports/police-report', label: 'compliance', group: 'pawns', module: 'pawn' },

  { key: '#repair', label: 'repair', group: 'repair', isGroup: true, module: 'repair' },
  { key: '/repair/new', label: 'newRepair', group: 'repair', module: 'repair' },
  { key: '/repair/quick', label: 'quickIntake', group: 'repair', module: 'repair' },
  { key: '/repair', label: 'repairs', group: 'repair', module: 'repair' },
  { key: '/repair/my-jobs', label: 'myJobs', group: 'repair', module: 'repair' },
  { key: '/repair/bench-stock', label: 'benchStock', group: 'repair', module: 'repair' },
  { key: '/repair/quotes', label: 'quotes', group: 'repair', module: 'repair' },
  { key: '/repair/workshops', label: 'workshops', group: 'repair', module: 'repair' },

  { key: '#ffl', label: 'ffl', group: 'ffl', isGroup: true, module: 'firearms' },
  { key: '/ffl', label: 'gunLog', group: 'ffl', module: 'firearms' },
  { key: '/ffl/transfers/in', label: 'transferIn', group: 'ffl', module: 'firearms' },
  { key: '/ffl/transfers/out', label: 'transferOut', group: 'ffl', module: 'firearms' },

  // Accounting (Eddy, 2026-12-19, like Luna Azul): what the store owes; invoicing / receivables later.
  { key: '#accounting', label: 'accounting', group: 'accounting', isGroup: true },
  { key: '/accounting/payables', label: 'payables', group: 'accounting' },
  // What partner stores owe for repair work done for them (patches/0334).
  { key: '/accounting/receivables', label: 'receivables', group: 'accounting', module: 'repair' },

  { key: '#system-tools', label: 'systemTools', group: 'tools', isGroup: true },
  { key: '/buy/sell', label: 'sellMetal', group: 'tools', module: 'pawn_or_retail' },
  { key: '/inventory/spot-prices', label: 'spotPrices', group: 'tools' },
  { key: '/appraisals', label: 'appraisals', group: 'tools' },
  { key: '/tools', label: 'tools', group: 'tools' },
  { key: '/tools/game', label: 'game', group: 'tools' },
  { key: '/tools/solitaire', label: 'solitaire', group: 'tools' },
  { key: '/collections', label: 'collections', group: 'tools' },
  { key: '/reports/1099', label: 'form1099', group: 'tools' },
  { key: '/reports/stripe', label: 'stripeMoney', group: 'tools' },
  { key: '/audit', label: 'audit', group: 'tools' },

  { key: '/inventory/listings/ebay', label: 'ebayListings', module: 'retail' },
  { key: '/reports', label: 'reports' },
  { key: '/government-forms', label: 'governmentForms' },
  { key: '/timeclock', label: 'timeClock' },
  { key: '/team', label: 'team' },
  { key: '/billing', label: 'billing' },
  { key: '/settings', label: 'settings' },
  // What's new + Report a problem (patches/0229).
  { key: '/help', label: 'help' },
  // Short videos managed on Admin > How-to videos (patches/0233).
  { key: '/help/videos', label: 'howToVideos' },
]

/**
 * What may be saved as a store's hidden links: known keys only, each once,
 * in the menu's order. Anything else (a typo, an old link, junk from a
 * crafted request) is dropped.
 */
export function cleanHiddenLinks(input: unknown): string[] {
  if (!Array.isArray(input)) return []
  const asked = new Set(input.filter((x): x is string => typeof x === 'string'))
  return MENU_LINKS.filter((l) => asked.has(l.key)).map((l) => l.key)
}

/** Is this Sidebar row hidden for the store: its own link, or its whole group. */
export function isMenuLinkHidden(
  hidden: ReadonlySet<string>,
  item: { href: string; group?: MenuGroupId },
): boolean {
  if (hidden.size === 0) return false
  if (hidden.has(item.href)) return true
  return !!item.group && hidden.has(MENU_GROUP_KEY[item.group])
}

/** Does the store have the module this link needs (a link with none always does). */
export function menuLinkModuleOn(
  link: MenuLink,
  modules: { has_pawn: boolean; has_repair: boolean; has_retail: boolean; has_firearms: boolean; has_clienteling?: boolean; has_voice_answering?: boolean; has_phone_system?: boolean; has_shipping_labels?: boolean },
): boolean {
  switch (link.module) {
    case 'pawn':
      return modules.has_pawn
    case 'repair':
      return modules.has_repair
    case 'retail':
      return modules.has_retail
    case 'firearms':
      return modules.has_firearms
    case 'clienteling':
      return modules.has_clienteling === true
    case 'voice':
      // The Calls list: AI-answered calls (0317) or the store's RingCentral calls (0324).
      return modules.has_voice_answering === true || modules.has_phone_system === true
    case 'shipping':
      // Shipping labels (tenants.has_shipping_labels, patches/0339): rung up at the POS register.
      return modules.has_retail && modules.has_shipping_labels === true
    case 'pawn_or_retail':
      return modules.has_pawn || modules.has_retail
    default:
      return true
  }
}
