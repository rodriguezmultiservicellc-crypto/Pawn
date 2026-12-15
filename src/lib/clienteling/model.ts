/**
 * The Sales CRM's rules (spec 2026-12-14-sales-crm-clienteling-design.md).
 * Pure — the browser may import it. On screen the feature is "Sales CRM"; in
 * code it is `clienteling`, because `crm_*` and src/lib/crm belong to the
 * platform CRM (CLAUDE.md rule 49).
 *
 * The value lists here are ALSO CHECK constraints in patches/0241: change
 * both.
 */

/** How a customer got their salesperson (customer_salesperson_events.how). */
export const SALESPERSON_HOW = [
  'auto_sale',
  'auto_layaway',
  'auto_quote',
  'claimed',
  'handed_over',
  'manager',
  'bulk',
  'merge',
] as const
export type SalespersonHow = (typeof SALESPERSON_HOW)[number]

/** The three automatic ways: the clerk who rang it up. */
export type AutoHow = 'auto_sale' | 'auto_layaway' | 'auto_quote'

export const DATE_KINDS = ['anniversary', 'partner_birthday', 'other'] as const
export type DateKind = (typeof DATE_KINDS)[number]

/** The metals a customer may prefer: the app's own metal words. */
export const PREFERENCE_METALS = ['gold', 'white_gold', 'rose_gold', 'silver', 'platinum', 'palladium', 'mixed'] as const
export type PreferenceMetal = (typeof PREFERENCE_METALS)[number]

// ── Automatic assignment ────────────────────────────────────────────────────

export type AutoAssignFacts = {
  /** tenants.has_clienteling */
  moduleOn: boolean
  customerId: string | null | undefined
  hasSalesperson: boolean
  /** The record came from another system (legacy_ref). */
  imported: boolean
  /** The person signed in holds 'clienteling.use' (a phone locked to quick
   *  intake never does: its permissions are cut before this is asked). */
  canUse: boolean
}

export type AutoAssignVerdict =
  | { assign: true }
  | { assign: false; why: 'module_off' | 'no_customer' | 'imported' | 'has_salesperson' | 'no_permission' }

/** Does the clerk who just rang this customer become their salesperson? */
export function autoAssignVerdict(f: AutoAssignFacts): AutoAssignVerdict {
  if (!f.moduleOn) return { assign: false, why: 'module_off' }
  if (!f.customerId) return { assign: false, why: 'no_customer' }
  if (f.imported) return { assign: false, why: 'imported' }
  if (f.hasSalesperson) return { assign: false, why: 'has_salesperson' }
  if (!f.canUse) return { assign: false, why: 'no_permission' }
  return { assign: true }
}

// ── Who can hold a customer or a follow-up ──────────────────────────────────

export type MemberRow = { user_id: string | null; role: string; quick_intake_only: boolean }

/**
 * The people who can hold a customer or a follow-up at a store: the app's
 * mirror of the database's clienteling_is_staff() (patches/0241) — change
 * one, change the other. An ACTIVE membership that is not a client and not a
 * phone locked to quick intake, at this store, or as chain_admin at the
 * store's HQ.
 *
 * On top of the database's rule the app asks for 'clienteling.use'. A person
 * with an active row at this store is judged by THAT row (as
 * resolveTenantAccess does: their own membership comes first), so an HQ chain
 * admin who is also, say, a repair technician here without the key is left
 * out. An HQ chain admin with no active row here holds every key.
 */
export function clientelingStaffIds(a: {
  /** This store's ACTIVE user_tenants rows. */
  store: ReadonlyArray<MemberRow>
  /** The ACTIVE user_tenants rows at the store's HQ (none for a store with no HQ). */
  hq: ReadonlyArray<MemberRow>
  /** Holds 'clienteling.use' through their own row at this store. */
  canUse: (userId: string) => boolean
}): string[] {
  const here = new Set(a.store.map((m) => m.user_id).filter((id): id is string => !!id))
  const out = new Set<string>()
  for (const m of a.store) {
    if (m.user_id && m.role !== 'client' && !m.quick_intake_only && a.canUse(m.user_id)) out.add(m.user_id)
  }
  for (const m of a.hq) {
    if (m.user_id && m.role === 'chain_admin' && !m.quick_intake_only && !here.has(m.user_id)) out.add(m.user_id)
  }
  return [...out]
}

// ── Changing the salesperson by hand ────────────────────────────────────────

/**
 * Anyone with the CRM may take a customer nobody has, or give away their own.
 * Changing someone else's customer needs 'clienteling.manage'.
 */
export function mayChangeSalesperson(a: { current: string | null; userId: string; canManage: boolean }): boolean {
  return a.current === null || a.current === a.userId || a.canManage
}

/** What the history says about a change made by hand. */
export function salespersonHow(a: { current: string | null; to: string | null; userId: string }): 'claimed' | 'handed_over' | 'manager' {
  if (a.current === a.userId) return 'handed_over'
  if (a.current === null && a.to === a.userId) return 'claimed'
  return 'manager'
}

// ── Important dates ─────────────────────────────────────────────────────────

export type CleanDate = { kind: DateKind; label: string | null; month: number; day: number; year: number | null }
export type DateError = 'bad_kind' | 'bad_date' | 'label_required' | 'label_too_long'

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
const wholeNumber = (s: string) => (/^\d{1,4}$/.test(s) ? Number(s) : NaN)

export function cleanDate(input: {
  kind: string
  label: string
  month: string
  day: string
  year: string
}): { ok: true; value: CleanDate } | { ok: false; error: DateError } {
  if (!(DATE_KINDS as ReadonlyArray<string>).includes(input.kind)) return { ok: false, error: 'bad_kind' }
  const kind = input.kind as DateKind
  const label = input.label.trim()
  if (label.length > 60) return { ok: false, error: 'label_too_long' }
  if (kind === 'other' && label === '') return { ok: false, error: 'label_required' }

  const month = wholeNumber(input.month.trim())
  const day = wholeNumber(input.day.trim())
  const yearText = input.year.trim()
  const year = yearText === '' ? null : wholeNumber(yearText)
  if (!(month >= 1 && month <= 12)) return { ok: false, error: 'bad_date' }
  if (!(day >= 1 && day <= DAYS_IN_MONTH[month - 1])) return { ok: false, error: 'bad_date' }
  if (year !== null && !(year >= 1900 && year <= 2100)) return { ok: false, error: 'bad_date' }
  if (year !== null && month === 2 && day === 29 && !isLeap(year)) return { ok: false, error: 'bad_date' }
  return { ok: true, value: { kind, label: label === '' ? null : label, month, day, year } }
}

/** "June 14, 2015" / "February 29". `months` = the 12 names in the reader's language. */
export function dateText(d: { month: number; day: number; year: number | null }, months: ReadonlyArray<string>): string {
  const base = `${months[d.month - 1]} ${d.day}`
  return d.year ? `${base}, ${d.year}` : base
}

// ── Preferences ─────────────────────────────────────────────────────────────

export type PreferencesInput = {
  ring_size: string
  partner_name: string
  partner_ring_size: string
  metals: ReadonlyArray<string>
  style_notes: string
  budget_min: string
  budget_max: string
  no_followups: boolean
}

export type CleanPreferences = {
  ring_size: string | null
  partner_name: string | null
  partner_ring_size: string | null
  metals: PreferenceMetal[]
  style_notes: string | null
  budget_min: number | null
  budget_max: number | null
  no_followups: boolean
}

export type PreferencesError = 'too_long' | 'bad_budget' | 'budget_order'

/** Dollars typed by a person ("1,200.50") → a number with at most 2 decimals. */
function money(text: string): number | null | 'bad' {
  const s = text.trim().replace(/,/g, '')
  if (s === '') return null
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(s)) return 'bad'
  return Math.round(Number(s) * 100) / 100
}

export function cleanPreferences(input: PreferencesInput): { ok: true; value: CleanPreferences } | { ok: false; error: PreferencesError } {
  const text = (s: string, max: number): string | null | 'long' => {
    const v = s.trim()
    if (v.length > max) return 'long'
    return v === '' ? null : v
  }
  const ring_size = text(input.ring_size, 20)
  const partner_name = text(input.partner_name, 120)
  const partner_ring_size = text(input.partner_ring_size, 20)
  const style_notes = text(input.style_notes, 1000)
  if (ring_size === 'long' || partner_name === 'long' || partner_ring_size === 'long' || style_notes === 'long') {
    return { ok: false, error: 'too_long' }
  }
  const budget_min = money(input.budget_min)
  const budget_max = money(input.budget_max)
  if (budget_min === 'bad' || budget_max === 'bad') return { ok: false, error: 'bad_budget' }
  if (budget_min !== null && budget_max !== null && budget_max < budget_min) return { ok: false, error: 'budget_order' }
  const metals = PREFERENCE_METALS.filter((m) => input.metals.includes(m))
  return {
    ok: true,
    value: { ring_size, partner_name, partner_ring_size, metals, style_notes, budget_min, budget_max, no_followups: input.no_followups === true },
  }
}
