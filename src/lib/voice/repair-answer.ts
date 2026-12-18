/**
 * "Is my repair 41025 ready?" — what the AI phone agent may say (patches/0320;
 * Eddy, 2026-12-18, his choice: ANYONE who gives the number hears only ready /
 * being worked on / already picked up; a caller on the phone number of the
 * repair's customer also hears what the item is and the balance due). Pure —
 * tested in repair-answer.test.ts.
 *
 * The caller says a repair ticket number (RT-000123, "123") or an envelope
 * number (`tracking_number`, rule 47 — free text, not unique). Never the
 * customer's name, never another ticket's details.
 */

/** The ways a spoken number may be stored: envelope text and the RT- ticket number. Null = nothing usable. */
export function repairNumberKeys(spoken: unknown): { envelopes: string[]; ticket: string | null } | null {
  const raw = String(spoken ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
  if (!raw || raw.length > 40) return null
  const digits = raw.replace(/^RT/, '')
  const envelopes = new Set<string>([raw])
  let ticket: string | null = null
  if (/^\d+$/.test(digits)) {
    const n = digits.replace(/^0+(?=\d)/, '')
    envelopes.add(digits)
    envelopes.add(n)
    if (n.length < 4) envelopes.add(n.padStart(4, '0'))
    if (n.length <= 6) ticket = `RT-${n.padStart(6, '0')}`
  }
  return { envelopes: [...envelopes], ticket }
}

export type RepairForAnswer = {
  id: string
  status: string
  created_at: string
  item_description: string | null
  title: string | null
  balance_due: number | string | null
  customer_id: string
}

const CLOSED = new Set(['picked_up', 'abandoned'])

/** The one ticket the number means: the single open one, else the newest closed one; 'several' when two are open. */
export function pickRepair(rows: ReadonlyArray<RepairForAnswer>): RepairForAnswer | 'none' | 'several' {
  const live = rows.filter((r) => r.status !== 'voided')
  if (!live.length) return 'none'
  const open = live.filter((r) => !CLOSED.has(r.status))
  if (open.length === 1) return open[0]
  if (open.length > 1) return 'several'
  return [...live].sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0]
}

export type RepairAnswer = {
  found: boolean
  status: 'ready' | 'in_progress' | 'picked_up' | 'call_store' | 'not_found' | 'several'
  caller_is_customer: boolean
  item?: string
  balance_due?: string
  waiting_for_approval?: boolean
  /** What the agent should tell the caller, in English (it speaks the caller's language). */
  say: string
}

function money(v: number | string | null): string | null {
  if (v == null) return null
  const n = typeof v === 'string' ? Number(v) : v
  if (!Number.isFinite(n)) return null
  return `$${(Math.round(n * 100) / 100).toFixed(2)}`
}

/** A lookup the store switched off (Settings → Phone agent, patches/0323). */
export const LOOKUP_OFF = {
  found: false,
  status: 'off',
  say: 'This store does not give that information on the phone. Take the caller’s name, callback number and message; a team member will call back.',
} as const

/** `allowBalance` = the store lets the customer's own phone hear the balance (default on). */
export function repairAnswer(t: RepairForAnswer | 'none' | 'several', callerIsCustomer: boolean, allowBalance = true): RepairAnswer {
  if (t === 'none')
    return {
      found: false,
      status: 'not_found',
      caller_is_customer: false,
      say: 'No repair was found with that number. Ask the caller to check the number on their receipt or envelope; otherwise take a message for a team member.',
    }
  if (t === 'several')
    return {
      found: false,
      status: 'several',
      caller_is_customer: false,
      say: 'More than one open repair has that number. Take the caller’s name, callback number and message; a team member will check and call back.',
    }
  const status: RepairAnswer['status'] =
    t.status === 'ready' ? 'ready' : t.status === 'picked_up' ? 'picked_up' : t.status === 'abandoned' ? 'call_store' : 'in_progress'
  const base =
    status === 'ready'
      ? 'The repair is ready for pickup. Remind them to bring a photo ID.'
      : status === 'picked_up'
        ? 'The repair was already picked up.'
        : status === 'call_store'
          ? 'A team member needs to talk to the caller about this repair. Take their name and callback number.'
          : 'The repair is not ready yet; it is still being worked on. Do not promise a date.'
  if (!callerIsCustomer) return { found: true, status, caller_is_customer: false, say: `${base} Do not give any other details about it.` }
  const item = (t.item_description || t.title || '').trim().slice(0, 200) || undefined
  const due = status === 'picked_up' || !allowBalance ? null : money(t.balance_due)
  const waiting = t.status === 'awaiting_approval' || t.status === 'quoted'
  const extra = [
    item ? `The item is: ${item}.` : '',
    due ? `The balance due is ${due}.` : '',
    waiting ? 'The store is waiting for the customer to approve the price; a team member will call them about it.' : '',
  ]
    .filter(Boolean)
    .join(' ')
  return {
    found: true,
    status,
    caller_is_customer: true,
    ...(item ? { item } : {}),
    ...(due ? { balance_due: due } : {}),
    ...(waiting ? { waiting_for_approval: true } : {}),
    say: `The caller is calling from the phone number on this repair, so you may tell them the item${due ? ' and the balance due' : ''}. ${base}${extra ? ` ${extra}` : ''}`,
  }
}

/** The last 10 digits of a phone, or null. */
export function phoneDigits10(p: unknown): string | null {
  const d = String(p ?? '').replace(/\D/g, '')
  return d.length >= 10 ? d.slice(-10) : null
}
