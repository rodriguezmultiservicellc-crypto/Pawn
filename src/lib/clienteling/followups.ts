/**
 * Follow-ups of the Sales CRM (patches/0243; CLAUDE.md rule 68). Pure — the
 * browser may import it. A follow-up is something a person promised to do
 * for a customer, due on a day of the SHOP's calendar (rule 18): every date
 * here is a 'YYYY-MM-DD' string and "today" is always passed in.
 *
 * FOLLOWUP_ACTIONS and FOLLOWUP_STATUSES are also CHECKs in 0243: change both.
 */

export const FOLLOWUP_ACTIONS = ['call', 'text', 'email', 'visit', 'appointment', 'other'] as const
export type FollowupAction = (typeof FOLLOWUP_ACTIONS)[number]

export const FOLLOWUP_STATUSES = ['open', 'done', 'dismissed'] as const
export type FollowupStatus = (typeof FOLLOWUP_STATUSES)[number]

/** My day looks this many days ahead. */
export const COMING_UP_DAYS = 7

/**
 * The outcome the database writes (in English) on a deleted customer's open
 * follow-ups: trigger clienteling_customer_deleted, patches/0243. The screen
 * shows its own words for it. Change one, change the other.
 */
export const OUTCOME_CUSTOMER_DELETED = 'customer deleted'

// ── Dates ───────────────────────────────────────────────────────────────────

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/

/** A real calendar day written YYYY-MM-DD. */
export function isYmd(s: string): boolean {
  const m = YMD.exec(s)
  if (!m) return false
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  const date = new Date(Date.UTC(y, mo - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d
}

export function addDays(ymd: string, n: number): string {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

// ── What a person types ─────────────────────────────────────────────────────

export type CleanFollowup = {
  action: FollowupAction
  title: string
  note: string | null
  due_on: string
  /** 'HH:MM' on the shop's clock, or null. Set = an appointment-style follow-up. */
  due_time: string | null
}

export type FollowupError =
  | 'bad_action'
  | 'title_required'
  | 'title_too_long'
  | 'note_too_long'
  | 'bad_date'
  | 'bad_time'
  | 'time_required'

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/

export function cleanFollowup(input: {
  action: string
  title: string
  note: string
  due_on: string
  due_time: string
}): { ok: true; value: CleanFollowup } | { ok: false; error: FollowupError } {
  if (!(FOLLOWUP_ACTIONS as ReadonlyArray<string>).includes(input.action)) return { ok: false, error: 'bad_action' }
  const action = input.action as FollowupAction
  const title = input.title.trim()
  if (title === '') return { ok: false, error: 'title_required' }
  if (title.length > 120) return { ok: false, error: 'title_too_long' }
  const note = input.note.trim()
  if (note.length > 1000) return { ok: false, error: 'note_too_long' }
  const due_on = input.due_on.trim()
  if (!isYmd(due_on) || due_on < '2000-01-01' || due_on > '2100-12-31') return { ok: false, error: 'bad_date' }
  const time = input.due_time.trim()
  if (time !== '' && !HHMM.test(time)) return { ok: false, error: 'bad_time' }
  if (action === 'appointment' && time === '') return { ok: false, error: 'time_required' }
  return { ok: true, value: { action, title, note: note === '' ? null : note, due_on, due_time: time === '' ? null : time } }
}

// ── Snooze ──────────────────────────────────────────────────────────────────

export const SNOOZE_CHOICES = ['tomorrow', 'three_days', 'next_week'] as const
export type SnoozeChoice = (typeof SNOOZE_CHOICES)[number]

/** The new due day: a choice counted from the shop's today, or a picked day after today. */
export function snoozeDate(today: string, choice: string): string | null {
  if (choice === 'tomorrow') return addDays(today, 1)
  if (choice === 'three_days') return addDays(today, 3)
  if (choice === 'next_week') return addDays(today, 7)
  return isYmd(choice) && choice > today ? choice : null
}

// ── Who may act ─────────────────────────────────────────────────────────────

/** Nobody has it, or the person who had it is no longer on the staff list. */
export function isUnassigned(assignedTo: string | null, activeStaff: ReadonlySet<string>): boolean {
  return assignedTo === null || !activeStaff.has(assignedTo)
}

/** Close, snooze or take a follow-up: its person, anyone when it is unassigned, or a manager. */
export function mayActOnFollowup(a: {
  assignedTo: string | null
  userId: string
  canManage: boolean
  activeStaff: ReadonlySet<string>
}): boolean {
  return a.canManage || a.assignedTo === a.userId || isUnassigned(a.assignedTo, a.activeStaff)
}

/** Who a follow-up may be given to: yourself, nobody, the customer's salesperson — anyone for a manager. */
export function mayAssignFollowupTo(a: {
  to: string | null
  userId: string
  customerSalesperson: string | null
  canManage: boolean
}): boolean {
  return a.canManage || a.to === null || a.to === a.userId || (a.customerSalesperson !== null && a.to === a.customerSalesperson)
}

/**
 * Why a person may NOT act on a follow-up, or null when they may. In this
 * order: it is finished ('closed'); it is no longer whose the person's page
 * showed ('taken' — a stale page never acts on a follow-up that changed
 * hands, a manager's page included); it is someone else's ('not_allowed').
 */
export function followupRefusal(a: {
  status: string
  assignedTo: string | null
  /** Who had it on the page the person pressed the button on. */
  expectedAssignedTo: string | null
  userId: string
  canManage: boolean
  activeStaff: ReadonlySet<string>
}): 'closed' | 'taken' | 'not_allowed' | null {
  if (a.status !== 'open') return 'closed'
  if (a.assignedTo !== a.expectedAssignedTo) return 'taken'
  return mayActOnFollowup(a) ? null : 'not_allowed'
}

// ── The Call link ───────────────────────────────────────────────────────────

/**
 * The `tel:` link of a phone as it was typed, or null when it has no digits.
 * An extension is dropped — everything from the first letter on
 * ("813-555-1212 x12", "… ext. 4") — so it is never dialed as part of the
 * number. A leading + is kept.
 */
export function telHref(phone: string): string | null {
  const letter = phone.search(/[a-zÀ-ɏ]/i)
  const main = (letter === -1 ? phone : phone.slice(0, letter)).trim()
  const digits = main.replace(/\D/g, '')
  if (digits === '') return null
  return `tel:${main.startsWith('+') ? '+' : ''}${digits}`
}

// ── My day ──────────────────────────────────────────────────────────────────

type Due = { due_on: string; due_time: string | null; assigned_to: string | null }

/** By day; on the same day the timed ones first, by time. */
function byDue(a: Due, b: Due): number {
  if (a.due_on !== b.due_on) return a.due_on < b.due_on ? -1 : 1
  if (a.due_time && b.due_time) return a.due_time < b.due_time ? -1 : a.due_time > b.due_time ? 1 : 0
  if (a.due_time) return -1
  if (b.due_time) return 1
  return 0
}

export type Buckets<T> = { overdue: T[]; today: T[]; comingUp: T[]; unassigned: T[] }

/** `rows` = OPEN follow-ups. Mine by day, plus everything nobody has. */
export function myDayBuckets<T extends Due>(
  rows: ReadonlyArray<T>,
  a: { userId: string; today: string; activeStaff: ReadonlySet<string> },
): Buckets<T> {
  const horizon = addDays(a.today, COMING_UP_DAYS)
  const out: Buckets<T> = { overdue: [], today: [], comingUp: [], unassigned: [] }
  for (const r of [...rows].sort(byDue)) {
    if (isUnassigned(r.assigned_to, a.activeStaff)) out.unassigned.push(r)
    else if (r.assigned_to !== a.userId) continue
    else if (r.due_on < a.today) out.overdue.push(r)
    else if (r.due_on === a.today) out.today.push(r)
    else if (r.due_on <= horizon) out.comingUp.push(r)
  }
  return out
}

// ── The manager's view ──────────────────────────────────────────────────────

export type TeamLine = { id: string; name: string; customers: number; open: number; overdue: number }

/** `followups` = OPEN follow-ups; `customerCounts` = customers per salesperson id. */
export function teamSummary(a: {
  staff: ReadonlyArray<{ id: string; name: string }>
  customerCounts: ReadonlyMap<string, number>
  followups: ReadonlyArray<{ assigned_to: string | null; due_on: string }>
  today: string
}): { lines: TeamLine[]; left: { id: string; customers: number; open: number }[]; unassigned: number } {
  const active = new Set(a.staff.map((s) => s.id))
  const open = new Map<string, number>()
  const overdue = new Map<string, number>()
  let nobody = 0
  for (const f of a.followups) {
    if (f.assigned_to === null) {
      nobody += 1
      continue
    }
    open.set(f.assigned_to, (open.get(f.assigned_to) ?? 0) + 1)
    if (f.due_on < a.today) overdue.set(f.assigned_to, (overdue.get(f.assigned_to) ?? 0) + 1)
  }
  const lines = a.staff.map((s) => ({
    id: s.id,
    name: s.name,
    customers: a.customerCounts.get(s.id) ?? 0,
    open: open.get(s.id) ?? 0,
    overdue: overdue.get(s.id) ?? 0,
  }))
  const leftIds = [...new Set([...a.customerCounts.keys(), ...open.keys()])].filter((id) => !active.has(id)).sort()
  const left = leftIds.map((id) => ({ id, customers: a.customerCounts.get(id) ?? 0, open: open.get(id) ?? 0 }))
  return { lines, left, unassigned: nobody + left.reduce((n, l) => n + l.open, 0) }
}
