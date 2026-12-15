/**
 * Opportunities of the Sales CRM (patches/0247; CLAUDE.md rule 68). Pure —
 * the browser may import it. An opportunity is something a customer is
 * shopping for: it moves through the open stages and ends won or lost.
 *
 * OPP_STAGES, OPP_KINDS and OPP_SOURCES are also CHECKs in 0247: change both.
 */

import { isUnassigned, isYmd } from './followups'

export const OPP_STAGES = ['new', 'contacted', 'appointment', 'quoted', 'won', 'lost'] as const
export type OppStage = (typeof OPP_STAGES)[number]

/** The stages an opportunity is still in play in — the Pipeline's columns, in order. */
export const OPEN_STAGES = ['new', 'contacted', 'appointment', 'quoted'] as const
export type OpenStage = (typeof OPEN_STAGES)[number]

export const OPP_KINDS = ['bridal', 'custom', 'timepiece', 'other'] as const
export type OppKind = (typeof OPP_KINDS)[number]

export const OPP_SOURCES = ['walk_in', 'phone', 'website', 'referral', 'ring_builder', 'other'] as const
export type OppSource = (typeof OPP_SOURCES)[number]

/**
 * The reason the database writes (in English) on a deleted customer's open
 * opportunities: trigger clienteling_customer_deleted, patches/0247. The
 * screen shows its own words for it. Change one, change the other.
 */
export const OPP_LOST_CUSTOMER_DELETED = 'customer deleted'

/** How many won / lost opportunities a list shows (the Pipeline's Won and Lost views). */
export const CLOSED_LIST_MAX = 100

export function isOpenStage(stage: string): stage is OpenStage {
  return (OPEN_STAGES as ReadonlyArray<string>).includes(stage)
}

/**
 * An open opportunity may go to any OTHER stage: forward, back (people
 * mis-click), won or lost. A won or lost one never moves again.
 */
export function canMoveStage(from: string, to: string): boolean {
  return isOpenStage(from) && from !== to && (OPP_STAGES as ReadonlyArray<string>).includes(to)
}

// ── What a person types ─────────────────────────────────────────────────────

export type CleanOpportunity = {
  title: string
  kind: OppKind
  source: OppSource
  /** Dollars and cents, or null. */
  estimated_value: number | null
  /** The SHOP's day, YYYY-MM-DD, or null. */
  expected_on: string | null
}

export type OpportunityError =
  | 'opp_title_required'
  | 'opp_title_too_long'
  | 'bad_opp_kind'
  | 'bad_opp_source'
  | 'bad_value'
  | 'bad_expected_date'

/** Up to 8 digits of dollars and at most 2 of cents: under 100,000,000 (the column's CHECK). */
const DOLLARS = /^\d{1,8}(\.\d{1,2})?$/

export function cleanOpportunity(input: {
  title: string
  kind: string
  source: string
  estimated_value: string
  expected_on: string
}): { ok: true; value: CleanOpportunity } | { ok: false; error: OpportunityError } {
  const title = String(input.title ?? '').trim()
  if (title === '') return { ok: false, error: 'opp_title_required' }
  if (title.length > 120) return { ok: false, error: 'opp_title_too_long' }
  const kind = OPP_KINDS.find((k) => k === input.kind)
  if (!kind) return { ok: false, error: 'bad_opp_kind' }
  const source = OPP_SOURCES.find((s) => s === input.source)
  if (!source) return { ok: false, error: 'bad_opp_source' }

  // "$4,500.50" → "4500.50". A comma is accepted only as a thousands mark.
  const typed = String(input.estimated_value ?? '').trim().replace(/^\$\s*/, '')
  let estimated_value: number | null = null
  if (typed !== '') {
    if (typed.includes(',') && !/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(typed)) return { ok: false, error: 'bad_value' }
    const plain = typed.replace(/,/g, '')
    if (!DOLLARS.test(plain)) return { ok: false, error: 'bad_value' }
    estimated_value = Number(plain)
  }

  const day = String(input.expected_on ?? '').trim()
  if (day !== '' && (!isYmd(day) || day < '2000-01-01' || day > '2100-12-31')) return { ok: false, error: 'bad_expected_date' }

  return { ok: true, value: { title, kind, source, estimated_value, expected_on: day === '' ? null : day } }
}

export type LostReasonError = 'lost_reason_required' | 'lost_reason_too_long'

export function cleanLostReason(input: string): { ok: true; value: string } | { ok: false; error: LostReasonError } {
  const reason = String(input ?? '').trim()
  if (reason === '') return { ok: false, error: 'lost_reason_required' }
  if (reason.length > 300) return { ok: false, error: 'lost_reason_too_long' }
  return { ok: true, value: reason }
}

// ── Who may act ─────────────────────────────────────────────────────────────

/** Edit, move, win, lose or take an opportunity: its owner, anyone when nobody has it or its owner left, or a manager. */
export function mayActOnOpportunity(a: {
  ownerId: string | null
  userId: string
  canManage: boolean
  activeStaff: ReadonlySet<string>
}): boolean {
  return a.canManage || a.ownerId === a.userId || isUnassigned(a.ownerId, a.activeStaff)
}

/**
 * Why a person may NOT act on an opportunity, or null when they may. In this
 * order: it is won or lost ('opp_closed'); it is not in the stage, or with
 * the person, the page showed ('opp_changed' — a stale page never acts, a
 * manager's included); it is someone else's ('not_allowed').
 */
export function opportunityRefusal(a: {
  stage: string
  ownerId: string | null
  /** What the page the person pressed the button on showed. */
  expectedStage: string
  expectedOwnerId: string | null
  userId: string
  canManage: boolean
  activeStaff: ReadonlySet<string>
}): 'opp_closed' | 'opp_changed' | 'not_allowed' | null {
  if (!isOpenStage(a.stage)) return 'opp_closed'
  if (a.stage !== a.expectedStage || a.ownerId !== a.expectedOwnerId) return 'opp_changed'
  return mayActOnOpportunity(a) ? null : 'not_allowed'
}

// ── The Pipeline ────────────────────────────────────────────────────────────

/** Dollars as whole cents: sums are added as integers, never as floats. */
export function cents(value: number | null): number {
  return value == null ? 0 : Math.round(value * 100)
}

type Card = { stage: string; estimated_value: number | null; expected_on: string | null; created_at: string }

/** Soonest expected first; the ones with no day after them, oldest first. */
function byExpected(a: Card, b: Card): number {
  if (a.expected_on !== b.expected_on) {
    if (a.expected_on === null) return 1
    if (b.expected_on === null) return -1
    return a.expected_on < b.expected_on ? -1 : 1
  }
  return a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0
}

export type PipelineColumn<T> = { stage: OpenStage; rows: T[]; count: number; valueCents: number }

/** One column per open stage, in order; won and lost rows are left out. */
export function pipelineColumns<T extends Card>(rows: ReadonlyArray<T>): PipelineColumn<T>[] {
  return OPEN_STAGES.map((stage) => {
    const mine = rows.filter((r) => r.stage === stage).sort(byExpected)
    return { stage, rows: mine, count: mine.length, valueCents: mine.reduce((n, r) => n + cents(r.estimated_value), 0) }
  })
}

/**
 * Whose, and which kind. 'mine' = what this person has AND what nobody has
 * (or whose owner left), so an opportunity nobody has is always on someone's
 * screen. 'all' is for a person with 'clienteling.manage' — the page decides.
 */
export function pipelineFilter<T extends { owner_id: string | null; kind: string }>(
  rows: ReadonlyArray<T>,
  a: { who: 'mine' | 'all'; kind: string; userId: string; activeStaff: ReadonlySet<string> },
): T[] {
  return rows.filter(
    (r) =>
      (a.kind === '' || r.kind === a.kind) &&
      (a.who === 'all' || r.owner_id === a.userId || isUnassigned(r.owner_id, a.activeStaff)),
  )
}

/** My open opportunities with no open follow-up about them. */
export function needsNextStep<T extends { id: string; stage: string; owner_id: string | null }>(
  rows: ReadonlyArray<T>,
  withOpenFollowup: ReadonlySet<string>,
  userId: string,
): T[] {
  return rows.filter((r) => isOpenStage(r.stage) && r.owner_id === userId && !withOpenFollowup.has(r.id))
}

export type OwnerTotal = { open: number; valueCents: number }

/** Open opportunities per owner id, and the ones nobody has. */
export function ownerTotals(
  rows: ReadonlyArray<{ stage: string; owner_id: string | null; estimated_value: number | null }>,
): { byOwner: Map<string, OwnerTotal>; nobody: OwnerTotal } {
  const byOwner = new Map<string, OwnerTotal>()
  const nobody: OwnerTotal = { open: 0, valueCents: 0 }
  for (const r of rows) {
    if (!isOpenStage(r.stage)) continue
    const line = r.owner_id === null ? nobody : byOwner.get(r.owner_id) ?? { open: 0, valueCents: 0 }
    line.open += 1
    line.valueCents += cents(r.estimated_value)
    if (r.owner_id !== null) byOwner.set(r.owner_id, line)
  }
  return { byOwner, nobody }
}
