/**
 * What a person can do at a shop (patches/0191; Eddy, 2026-12-03, modeled on
 * Luna Azul's role tree). Pure — the browser may import it.
 *
 * A PERMISSION is one thing staff can do ("pawn.void_payment"). Each lives
 * in a GROUP (the tree's parent row) and starts ON for the base roles in
 * `defaults` — exactly who could do it before 0191, so nothing changed for
 * any shop until its owner edits a role.
 *
 * `grant` = which base roles may EVER be given it (a role's checkbox, or a
 * person's extra):
 *   'any'      every staff base role. The work is done on tables every staff
 *              member may write (RLS: my_is_staff), the app check is the gate.
 *   'manager'  only roles built on manager: the action writes a setup table
 *              whose RLS lets only owner + manager write (settings,
 *              tax_rates, tenant_loan_rates, layaway_terms, …). A clerk given
 *              it would pass the app check and then be refused by the
 *              database.
 * Owner / chain_admin have every permission. Powers only an owner has (the
 * shop's general settings, logo, integrations, billing, the team) are NOT in
 * this catalog: they stay owner-only checks in code and can't be given.
 *
 * ADDING A PERMISSION: add it here with `since: CATALOG_VERSION + 1`, bump
 * CATALOG_VERSION, add its label in en.ts AND es.ts (t.permissions.keys), and
 * check it with requirePermission / ctx.can. A role saved before keeps
 * everything it had and gets the new one at its default (effective.ts).
 */

export const BASE_ROLES = ['manager', 'pawn_clerk', 'repair_tech', 'appraiser'] as const
export type BaseRole = (typeof BASE_ROLES)[number]

export function isBaseRole(v: unknown): v is BaseRole {
  return typeof v === 'string' && (BASE_ROLES as ReadonlyArray<string>).includes(v)
}

export const CATALOG_VERSION = 35

export const PERMISSION_GROUPS = [
  'pawn',
  'buys',
  'pos',
  'customers',
  // The side menu's Messaging group (Inbox + Campaigns; Eddy, 2026-12-18:
  // campaigns were hard to find under Customers). Display only: the keys keep
  // their names, so nothing saved changes.
  'messaging',
  'clienteling',
  'inventory',
  'repair',
  'appraisals',
  'reports',
  'tools',
  'settings',
  'team',
  'integrations',
  'help',
] as const
export type PermissionGroup = (typeof PERMISSION_GROUPS)[number]

type Grant = 'any' | 'manager'

type Def = {
  group: PermissionGroup
  defaults: ReadonlyArray<BaseRole>
  grant: Grant
  since: number
}

const M: ReadonlyArray<BaseRole> = ['manager']
const MC: ReadonlyArray<BaseRole> = ['manager', 'pawn_clerk']
const MCT: ReadonlyArray<BaseRole> = ['manager', 'pawn_clerk', 'repair_tech']
const MT: ReadonlyArray<BaseRole> = ['manager', 'repair_tech']
const AMC: ReadonlyArray<BaseRole> = ['manager', 'pawn_clerk', 'appraiser']
const ALL: ReadonlyArray<BaseRole> = BASE_ROLES

const any = (group: PermissionGroup, defaults: ReadonlyArray<BaseRole>): Def => ({ group, defaults, grant: 'any', since: 1 })
const setup = (defaults: ReadonlyArray<BaseRole> = M): Def => ({ group: 'settings', defaults, grant: 'manager', since: 1 })

/**
 * The catalog. The comment after each names what it replaced (the role list
 * the code checked before 0191).
 */
export const PERMISSIONS = {
  // ── Pawn ──
  'pawn.tickets': any('pawn', MC), // STAFF_LOAN_ROLES, PAWN_ROLES, DRAFT_ROLES, AI intake, COUNTER_ROLES (pawn)
  'pawn.suggest_loan': any('pawn', AMC), // suggested loan + "pawned before" on New pawn
  'pawn.free_time': any('pawn', M), // FREE_TIME_ROLES (give and void free time)
  'pawn.void_payment': any('pawn', M), // voidPaymentAction
  'pawn.principal_first': any('pawn', M), // PRINCIPAL_FIRST_ROLES
  // Change a pawn ticket's principal the same day (since 21; patches/0278, Eddy
  // 2026-12-16: "managers by default, principal only"): before LeadsOnline
  // has it, under 24 hours, no payment yet. loan_principal_change().
  'pawn.change_principal': { group: 'pawn', defaults: M, grant: 'any', since: 21 },
  'pawn.void_ticket': any('pawn', MC), // voidLoanAction (was STAFF_LOAN_ROLES)
  'pawn.forfeit': any('pawn', MC), // forfeitLoanAction (was STAFF_LOAN_ROLES)
  'pawn.old_spot_prices': any('pawn', M), // STALE_SPOT_CONFIRM_ROLES
  'pawn.police_hold': any('pawn', MC), // POLICE_HOLD_ROLES
  'pawn.police_release': any('pawn', M), // POLICE_RELEASE_ROLES
  'pawn.collections': any('pawn', MC), // collections page
  'pawn.firearms': any('pawn', MC), // FFL_ROLES
  'pawn.firearms_correct': any('pawn', M), // FFL_CORRECT_ROLES
  // ── Buys ──
  'buys.write': any('buys', MC), // buy pages, Purchase on the transaction form, Do Not Buy check
  // Sell metal (System tools): its own box since 4, so a role can buy from
  // customers without selling the shop's metal (Eddy, 2026-12-04).
  'buys.sell_metal': { group: 'buys', defaults: MC, grant: 'any', since: 4 },
  // ── POS ──
  'pos.sell': any('pos', MC), // SALE_STAFF_ROLES, returns, layaways, online / live orders, prints
  'pos.void_sale': any('pos', M), // VOID_ROLES
  'pos.layaway_cancel': any('pos', M), // CANCEL_ROLES
  // Change the cancellation fee on Cancel layaway (refund, store credit or
  // move) — without it the fee is the layaway's terms (Eddy, 2026-12-07).
  'pos.layaway_cancel_fee': { group: 'pos', defaults: M, grant: 'any', since: 5 },
  'pos.return_undo': { group: 'pos', defaults: M, grant: 'any', since: 9 }, // undo a return (patches/0212, Eddy 2026-12-09)
  // Let a counter card payment over the store's ID limit through without the
  // customer's ID (patches/0284, Eddy 2026-12-16: manager PIN override).
  'pos.card_id_override': { group: 'pos', defaults: M, grant: 'any', since: 22 },
  'pos.layaway_void_payment': any('pos', M), // LAYAWAY_VOID_ROLES
  'pos.out_of_stock': any('pos', M), // OUT_OF_STOCK_ADD_ROLES
  'pos.see_cost': any('pos', M), // ITEM_COST_ROLES
  'pos.registers': any('pos', M), // OPEN_CLOSE_ROLES, CLOSE_ROLES
  'pos.confirm_card': any('pos', M), // confirm a card payment by hand (was VOID_ROLES)
  // Shipping labels through EasyPost (patches/0339, Eddy 2026-12-19): buy, print,
  // track and ring up; void an unused label; a markup below the store's default + the settings.
  'pos.shipping_labels': { group: 'pos', defaults: MC, grant: 'any', since: 35 },
  'pos.shipping_labels_void': { group: 'pos', defaults: M, grant: 'any', since: 35 },
  'pos.shipping_labels_markup': { group: 'pos', defaults: M, grant: 'any', since: 35 },
  // ── Customers ──
  'customers.store_credit': any('customers', M), // ADJUST_ROLES (store credit)
  'customers.loyalty': any('customers', M), // ADJUST_ROLES (loyalty points, referral code)
  'customers.documents_delete': any('customers', M), // DOCUMENT_DELETE_ROLES
  'customers.ofac_review': any('customers', M), // REVIEW_ROLES
  'customers.portal': any('customers', M), // PORTAL_MANAGE_ROLES
  'customers.merge': any('customers', M), // CUSTOMER_MERGE_ROLES
  'customers.delete': any('customers', M), // DELETE_ROLES (customers)
  'customers.text_consent': any('customers', MCT), // TEXT_CONSENT_ROLES
  // Staff notes on a layaway / pawn ticket / sale / repair ticket (patches/0206-0207; Eddy,
  // 2026-12-07): write one, and remove one (anyone's).
  'customers.record_notes': { group: 'customers', defaults: MCT, grant: 'any', since: 6 },
  'customers.record_notes_remove': { group: 'customers', defaults: M, grant: 'any', since: 6 },
  // Customer alerts (patches/0222; Eddy, 2026-12-10): add one, remove one, and
  // let a transaction through a blocking alert / the ban.
  'customers.alerts': { group: 'customers', defaults: MCT, grant: 'any', since: 11 },
  'customers.alerts_remove': { group: 'customers', defaults: M, grant: 'any', since: 11 },
  'customers.alert_override': { group: 'customers', defaults: M, grant: 'any', since: 11 },
  // The text inbox (two-way texting, patches/0296; Eddy, 2026-12-17): read
  // customers' texts to the store's number and answer them.
  'customers.text_inbox': { group: 'messaging', defaults: MC, grant: 'any', since: 23 },
  // Text campaigns (patches/0310; Eddy, 2026-12-17): write, send, pause and
  // stop a text to many customers; and buy the store's text credit with a card.
  // WhatsApp (Eddy, 2026-12-18): read and answer customers on WhatsApp in the
  // inbox (its tab and its menu link). Connecting the number stays the owner's.
  'customers.whatsapp': { group: 'messaging', defaults: MC, grant: 'any', since: 26 },
  // AI phone answering (patches/0317; Eddy, 2026-12-18): see the calls the AI
  // answered, their transcripts and messages, and mark them handled.
  'customers.phone_calls': { group: 'messaging', defaults: MC, grant: 'any', since: 27 },
  // RingCentral phone system (patches/0324; Eddy, 2026-12-18): the softphone,
  // click-to-call and the caller pop. The store's calls list stays
  // customers.phone_calls; the setup is the owner's.
  'customers.softphone': { group: 'messaging', defaults: MCT, grant: 'any', since: 28 },
  'customers.text_campaigns': { group: 'messaging', defaults: M, grant: 'any', since: 25 },
  'customers.text_credit': { group: 'messaging', defaults: M, grant: 'any', since: 25 },
  // Chain warnings (patches/0224): warn the other stores of the chain about a
  // customer, and ask for one to be looked at again. Approval is the chain's
  // chain_admin (or the superadmin), not a key.
  'customers.chain_flag': { group: 'customers', defaults: M, grant: 'any', since: 12 },
  // ── Inventory ──
  'inventory.transfer': any('inventory', MC), // TRANSFER_ROLES, transfers STAFF_ROLES
  'inventory.receiving': any('inventory', M), // RECEIVING_ROLES
  'inventory.count': any('inventory', MC), // COUNT_ROLES
  'inventory.count_resolve': any('inventory', M), // COUNT_RESOLVE_ROLES
  'inventory.delete': any('inventory', M), // DELETE_ROLES (inventory)
  'inventory.spot_refresh': any('inventory', M), // spot prices "Refresh now"
  // The shop's pay and sell rates per metal (what a buy pays and Sell metal
  // charges). Any staff member could save them until 2026-12-14.
  'inventory.spot_rates': { group: 'inventory', defaults: M, grant: 'any', since: 17 },
  'inventory.import': any('inventory', M), // IMPORT_ROLES
  'inventory.supplier_catalog': { group: 'inventory', defaults: M, grant: 'any', since: 10 }, // supplier catalog (patches/0217, Eddy 2026-12-09)
  // Link, replace and remove a piece's RFID tag (patches/0261; Eddy, 2026-12-16).
  'inventory.rfid_tags': { group: 'inventory', defaults: MC, grant: 'any', since: 19 },
  // Draw the store's floor plan: cases, trays (patches/0304, Eddy 2026-12-17).
  'inventory.floor_plan': { group: 'inventory', defaults: M, grant: 'any', since: 24 },
  'inventory.consignment': any('inventory', MC), // consignors STAFF_ROLES
  'inventory.consignors_manage': any('inventory', M), // consignors MANAGE_ROLES
  // Memo stock from vendors (patches/0325; Eddy, 2026-12-19): mark, edit, return, buy.
  'inventory.memo': { group: 'inventory', defaults: M, grant: 'any', since: 29 },
  // Social posting (patches/0336): post a piece to the store's Instagram; and
  // approve the queue, cancel, retry and change the posting settings.
  // Connecting the account stays the owner's (a login, not a key).
  'inventory.social_post': { group: 'inventory', defaults: ['manager', 'pawn_clerk'], grant: 'any', since: 34 },
  'inventory.social_manage': { group: 'inventory', defaults: M, grant: 'any', since: 34 },
  // ── Repair ──
  'repair.tickets': any('repair', MCT), // STAFF_REPAIR_ROLES, REPAIR_DRAFT_ROLES, ENVELOPE_ROLES, ASSIGNABLE_ROLES
  // Quick intake from a phone ONLY (/repair/quick: envelope number + photos),
  // without the rest of repair (Eddy, 2026-12-10: a phone kept signed in for
  // it). 'repair.tickets' includes it — see QUICK_INTAKE_KEYS.
  'repair.quick_intake': { group: 'repair', defaults: MCT, grant: 'any', since: 13 },
  'repair.bench': any('repair', MT), // TECH_ROLES, MY_JOBS_ROLES
  'repair.manage': any('repair', M), // MANAGER_ROLES, LEAD_ROLES, BENCH_STOCK_ROLES
  'repair.closed_parts': any('repair', M), // CLOSED_PARTS_ROLES
  // A ticket's Profit / loss - what the job cost the shop (Eddy, 2026-12-11:
  // it showed to everyone who could open the ticket).
  'repair.profit': { group: 'repair', defaults: M, grant: 'any', since: 16 },
  // Send a repair to an outside workshop and receive it back (patches/0331;
  // Eddy, 2026-12-19). Workshop bills are paid under Receiving (inventory.receiving).
  'repair.send_out': { group: 'repair', defaults: ['manager', 'pawn_clerk'], grant: 'any', since: 32 },
  // A workshop store records what partner stores paid for its repair work
  // (Accounting → Receivables, patches/0334). Money owed to the store: managers.
  'repair.partner_charges': { group: 'repair', defaults: ['manager'], grant: 'any', since: 33 },
  // ── Appraisals ──
  'appraisals.use': any('appraisals', ALL), // STAFF_APPRAISAL_ROLES
  // ── Reports ──
  'reports.police': any('reports', M), // VIEW_ROLES police report, POLICE_REPORT_ROLES
  'reports.tips': any('reports', M), // tips report
  'reports.audit': any('reports', M), // AUDIT_ROLES
  'reports.tax_1099': any('reports', M), // 1099 report
  // Stripe deposits + transactions (the shop's bank money): owner only until given.
  'reports.stripe': { group: 'reports', defaults: [], grant: 'any', since: 2 },
  // ── System tools (since 4; Eddy, 2026-12-04: "add permissions for those
  // pages too"). Every staff role had them; a role can now lose them. ──
  'tools.calculators': { group: 'tools', defaults: ALL, grant: 'any', since: 4 }, // /tools bench calculators
  'tools.game': { group: 'tools', defaults: ALL, grant: 'any', since: 4 }, // /tools/game
  'tools.solitaire': { group: 'tools', defaults: ALL, grant: 'any', since: 8 }, // /tools/solitaire (Eddy, 2026-12-08)
  'tools.spot_prices': { group: 'tools', defaults: ALL, grant: 'any', since: 4 }, // /inventory/spot-prices (the page)
  // ── Settings (setup tables: managers only) ──
  'settings.view': setup(), // SETTINGS_ROLES (hub, menu)
  'settings.loan_rates': setup(),
  'settings.sales_tax': setup(), // SALES_TAX_EDIT_ROLES
  'settings.layaway_terms': setup(), // LAYAWAY_TERMS_EDIT_ROLES
  'settings.registers': setup(), // REGISTER_SETUP_ROLES
  'settings.repair_stages': setup(),
  'settings.pawn_categories': setup(),
  'settings.custom_quotes': setup(),
  'settings.ticket_numbers': setup(), // TICKET_NUMBER_ROLES
  'settings.quick_sale': setup(), // QUICK_SALE_EDIT_ROLES
  'settings.tags': setup(), // tags VIEW_ROLES
  'settings.card_reader': setup(), // card reader VIEW_ROLES
  'settings.compliance': setup(), // compliance VIEW_ROLES
  'settings.ebay': setup(),
  'settings.automations': setup(), // automatic messages
  // The shop's payment types: Zelle, Cash App, Venmo, its own (patches/0196).
  'settings.payment_types': { group: 'settings', defaults: M, grant: 'manager', since: 3 },
  // Void / cancel / delete without typing a reason while the shop asks one
  // (settings.void_reason_required, patches/0208; Eddy, 2026-12-08: an owner
  // or a certain manager). Nobody by default; given to managers by name.
  'settings.void_without_reason': { group: 'settings', defaults: [], grant: 'manager', since: 7 },
  // ── Team ──
  'team.view': any('team', M), // TEAM_VIEW_ROLES
  // Commissions (since 30; patches/0329, Eddy 2026-12-19): see your OWN
  // commissions; see EVERYONE's; set the rates.
  'team.commissions_view': { group: 'team', defaults: MCT, grant: 'any', since: 30 },
  'team.commissions_all': { group: 'team', defaults: M, grant: 'any', since: 30 },
  'team.commissions_rules': { group: 'team', defaults: M, grant: 'any', since: 30 },
  // Time clock (since 31; patches/0330): clock in / out and see your own hours;
  // fix anyone's punches, see everyone's hours, set the week's first day.
  'team.timeclock': { group: 'team', defaults: ['manager', 'pawn_clerk', 'repair_tech', 'appraiser'], grant: 'any', since: 31 },
  'team.timeclock_manage': { group: 'team', defaults: M, grant: 'any', since: 31 },
  // ── Sales CRM (since 18; patches/0241, Eddy 2026-12-14). Only where the
  // store has it switched on (tenants.has_clienteling).
  'clienteling.use': { group: 'clienteling', defaults: MC, grant: 'any', since: 18 }, // the customer's Sales CRM page; take / hand over your own customers
  'clienteling.manage': { group: 'clienteling', defaults: M, grant: 'any', since: 18 }, // change someone else's customer (later: the team's lists, settings)
  // ── Sales channels (since 20; patches/0275, Eddy 2026-12-16): publish pieces
  // to Shopify / WooCommerce and take them off (Inventory list bulk, item
  // page). Connecting a channel is a login + a bill: owner / chain_admin only,
  // not a key (like Websites, rule 69). The channel orders queue is 'pos.sell'.
  'integrations.channels': { group: 'integrations', defaults: M, grant: 'any', since: 20 },
  // ── Help & updates (since 14; Eddy, 2026-12-10: "every employee"): file a
  // problem ticket to Sol Jewelry Suite (patches/0229). Reading What's new needs no key.
  'help.report_problem': { group: 'help', defaults: ALL, grant: 'any', since: 14 },
  // The help assistant (patches/0235; Eddy, 2026-12-10): ask how to do something and
  // look up a record. Its lookups still need the permission of the screen they read.
  'help.assistant': { group: 'help', defaults: ALL, grant: 'any', since: 15 },
} as const satisfies Record<string, Def>

export type PermissionKey = keyof typeof PERMISSIONS
export const PERMISSION_KEYS = Object.keys(PERMISSIONS) as PermissionKey[]

export function isPermissionKey(v: unknown): v is PermissionKey {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(PERMISSIONS, v)
}

export function permissionDef(k: PermissionKey): Def {
  return PERMISSIONS[k]
}

/** The keys of a group, catalog order. */
export function groupKeys(g: PermissionGroup): PermissionKey[] {
  return PERMISSION_KEYS.filter((k) => PERMISSIONS[k].group === g)
}

/** May a role built on `base` (or a person whose role it is) ever hold `k`? */
export function grantable(k: PermissionKey, base: BaseRole): boolean {
  return PERMISSIONS[k].grant === 'any' || base === 'manager'
}

/** What a standard role starts with. */
export function defaultPermissions(base: BaseRole): PermissionKey[] {
  return PERMISSION_KEYS.filter((k) => (PERMISSIONS[k].defaults as ReadonlyArray<BaseRole>).includes(base))
}

/**
 * May this person open Settings (the menu link + the hub)? Any settings
 * permission is enough — someone given only "Loan rates" must be able to
 * reach it; the hub then shows only the cards they hold.
 */
export function canOpenSettings(has: (k: PermissionKey) => boolean): boolean {
  return groupKeys('settings').some(has)
}

/**
 * Who may use Repair quick intake (/repair/quick): the narrow key for a
 * phone kept signed in for it, or anyone who writes repair tickets (the
 * intake is part of that). Page, menu link, save and envelope number all
 * check through this list.
 */
export const QUICK_INTAKE_KEYS: ReadonlyArray<PermissionKey> = ['repair.quick_intake', 'repair.tickets']

export function mayQuickIntake(has: (k: PermissionKey) => boolean): boolean {
  return QUICK_INTAKE_KEYS.some(has)
}
