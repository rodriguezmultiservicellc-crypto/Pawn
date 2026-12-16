/**
 * Sales CRM (patches/0171) — Sol Jewelry Suite's own prospects. The lists below are
 * ALSO CHECKs in 0171: change both. Pure — model.test.ts.
 */

export const CRM_STAGES = ['new', 'contacted', 'qualified', 'demo', 'proposal', 'negotiation', 'won', 'lost'] as const
export type CrmStage = (typeof CRM_STAGES)[number]
/** Still being worked (not won / lost). */
export const OPEN_STAGES: readonly CrmStage[] = ['new', 'contacted', 'qualified', 'demo', 'proposal', 'negotiation']

export const CRM_SOURCES = ['sunbiz', 'manual', 'referral', 'walk_in', 'trade_show', 'website', 'other'] as const
export type CrmSource = (typeof CRM_SOURCES)[number]

export const CRM_PRIORITIES = ['low', 'normal', 'high'] as const
export type CrmPriority = (typeof CRM_PRIORITIES)[number]

/** What a person can log ('stage_change' is written by the app on a stage move). */
export const CRM_ACTIVITY_KINDS = ['call', 'email', 'text', 'flyer', 'mailer', 'visit', 'meeting', 'demo', 'note', 'sale'] as const
export type CrmActivityKind = (typeof CRM_ACTIVITY_KINDS)[number] | 'stage_change'

export const CRM_OUTCOMES = [
  'connected', 'voicemail', 'no_answer', 'busy', 'wrong_number',
  'interested', 'not_interested', 'callback', 'sent', 'delivered', 'returned',
] as const
export type CrmOutcome = (typeof CRM_OUTCOMES)[number]

/** The outcomes offered for each kind (none = no outcome field). */
export const OUTCOMES_BY_KIND: Partial<Record<CrmActivityKind, readonly CrmOutcome[]>> = {
  call: ['connected', 'voicemail', 'no_answer', 'busy', 'wrong_number', 'interested', 'not_interested', 'callback'],
  email: ['sent', 'delivered', 'returned', 'interested', 'not_interested'],
  text: ['sent', 'delivered', 'interested', 'not_interested'],
  flyer: ['sent', 'delivered', 'returned'],
  mailer: ['sent', 'delivered', 'returned'],
  visit: ['connected', 'interested', 'not_interested', 'callback'],
  meeting: ['interested', 'not_interested', 'callback'],
  demo: ['interested', 'not_interested', 'callback'],
}

/** Kinds that count as reaching out to the prospect ("last contact"). */
export const CONTACT_KINDS: readonly CrmActivityKind[] = ['call', 'email', 'text', 'flyer', 'mailer', 'visit', 'meeting', 'demo']

export type ActivityLite = { kind: CrmActivityKind; occurred_at: string; deleted_at?: string | null }

export type LeadStats = {
  calls: number
  emails: number
  texts: number
  flyers: number
  mailers: number
  visits: number
  meetings: number
  /** Every contact attempt (CONTACT_KINDS). */
  touches: number
  lastContactAt: string | null
  /** Dates (YYYY-MM-DD, in order) the flyers and mailers went out. */
  flyerDates: string[]
}

/** Counts and dates from a lead's activities (removed ones ignored). */
export function leadStats(activities: readonly ActivityLite[]): LeadStats {
  const live = activities.filter((a) => !a.deleted_at)
  const count = (k: CrmActivityKind) => live.filter((a) => a.kind === k).length
  const contacts = live.filter((a) => CONTACT_KINDS.includes(a.kind))
  const last = contacts.reduce<string | null>((m, a) => (m === null || a.occurred_at > m ? a.occurred_at : m), null)
  return {
    calls: count('call'),
    emails: count('email'),
    texts: count('text'),
    flyers: count('flyer'),
    mailers: count('mailer'),
    visits: count('visit'),
    meetings: count('meeting') + count('demo'),
    touches: contacts.length,
    lastContactAt: last,
    flyerDates: live
      .filter((a) => a.kind === 'flyer' || a.kind === 'mailer')
      .map((a) => a.occurred_at.slice(0, 10))
      .sort(),
  }
}

export type FollowUpBucket = 'overdue' | 'today' | 'upcoming' | 'none'

/**
 * Where a follow-up falls for the person looking: before today = overdue.
 * `today` is their calendar date (YYYY-MM-DD); `dueDay` the follow-up's
 * date in the same timezone.
 */
export function followUpBucket(dueDay: string | null, today: string): FollowUpBucket {
  if (!dueDay) return 'none'
  if (dueDay < today) return 'overdue'
  if (dueDay === today) return 'today'
  return 'upcoming'
}

/** Whole days between two YYYY-MM-DD dates (b - a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b.slice(0, 10)}T00:00:00Z`) - Date.parse(`${a.slice(0, 10)}T00:00:00Z`)) / 86_400_000)
}
