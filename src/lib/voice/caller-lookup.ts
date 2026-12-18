/**
 * The AI phone agent's layaway and "my open things" lookups (patches/0322;
 * Eddy, 2026-12-18). Pure — tested in caller-lookup.test.ts. Eddy's rules:
 *   - PAWN TICKETS ARE PRIVATE: never given on the phone. Nothing here reads a
 *     loan; the prompt tells the agent to refuse and offer a callback.
 *   - A layaway's balance ONLY while it is open (`active`). A number that is
 *     not an open layaway is never described (not "paid off", not
 *     "cancelled"): the agent asks for the right number, or for the full name
 *     on the layaway and looks for the open one under it.
 *   - By the caller's phone: that customer's open repairs and open layaways.
 */

import { repairNumberKeys } from './repair-answer'

/** A spoken name as Sol compares it. Mirrors voice_name_key() of patches/0322 — change both. */
export function voiceName(p: unknown): string {
  return String(p ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** A full name worth searching: at least two words, 5+ characters. */
export function searchableName(p: unknown): string | null {
  const n = voiceName(p)
  return n.length >= 5 && n.includes(' ') ? n : null
}

/** The ways a spoken layaway number may be stored: L-000123 and the envelope text. */
export function layawayNumberKeys(spoken: unknown): { envelopes: string[]; layaway: string | null } | null {
  const raw = String(spoken ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
  if (!raw) return null
  const digits = raw.replace(/^L/, '')
  const base = repairNumberKeys(/^\d+$/.test(digits) ? digits : raw)
  if (!base) return null
  const envelopes = new Set([raw, ...base.envelopes])
  const n = /^\d+$/.test(digits) ? digits.replace(/^0+(?=\d)/, '') : null
  return { envelopes: [...envelopes], layaway: n && n.length <= 6 ? `L-${n.padStart(6, '0')}` : null }
}

export type LayawayForAnswer = { id: string; status: string; balance_remaining: number | string; first_payment_due: string | null; layaway_number: string | null }

function money(v: number | string | null): string | null {
  if (v == null) return null
  const n = typeof v === 'string' ? Number(v) : v
  return Number.isFinite(n) ? `$${(Math.round(n * 100) / 100).toFixed(2)}` : null
}

export type LayawayAnswer = { found: boolean; status: 'open' | 'not_open' | 'several' | 'no_name_match'; balance_due?: string; say: string }

const NOT_OPEN_SAY =
  'That number is not an open layaway. Do not say anything else about it. Ask the caller to check the layaway number on their receipt, or ask for the full name on the layaway (first and last name) and use layaway_status again with that name.'

/** By number: the balance only when exactly one OPEN layaway matches. */
export function layawayByNumberAnswer(rows: ReadonlyArray<LayawayForAnswer>): LayawayAnswer {
  const open = rows.filter((r) => r.status === 'active')
  if (open.length === 1) return openAnswer(open[0])
  if (open.length > 1) return { found: false, status: 'several', say: 'More than one open layaway has that number. Ask for the full name on the layaway, or take a message for a team member.' }
  return { found: false, status: 'not_open', say: NOT_OPEN_SAY }
}

/** By name: the balance only when the name has exactly one open layaway. */
export function layawayByNameAnswer(rows: ReadonlyArray<LayawayForAnswer>): LayawayAnswer {
  const open = rows.filter((r) => r.status === 'active')
  if (open.length === 1) return openAnswer(open[0])
  if (open.length > 1)
    return { found: false, status: 'several', say: 'There is more than one open layaway under that name. Ask for the layaway number (on the receipt), or take a message for a team member.' }
  return { found: false, status: 'no_name_match', say: 'No open layaway was found under that name. Take the caller’s name, callback number and message; a team member will call back.' }
}

function openAnswer(l: LayawayForAnswer): LayawayAnswer {
  const due = money(l.balance_remaining)
  return {
    found: true,
    status: 'open',
    ...(due ? { balance_due: due } : {}),
    say: `The layaway is open.${due ? ` The balance left to pay is ${due}.` : ''} Payments can be made in the store. Do not give any other details about it.`,
  }
}

// ── By the caller's phone ─────────────────────────────────────────────────

export type CallerRepair = { ticket_number: string | null; tracking_number: string | null; status: string; item_description: string | null; title: string | null; balance_due: number | string | null }
export type CallerLayaway = LayawayForAnswer & { tracking_number: string | null }

const OPEN_REPAIR = (s: string) => !['picked_up', 'abandoned', 'voided'].includes(s)

function repairWords(s: string): string {
  if (s === 'ready') return 'ready for pickup (bring a photo ID)'
  if (s === 'awaiting_approval' || s === 'quoted') return 'waiting for the customer to approve the price (a team member will call)'
  return 'still being worked on'
}

export type CallerSummary = { found: boolean; repairs: string[]; layaways: string[]; say: string }

/**
 * What the caller's own phone may hear: their OPEN repairs and OPEN layaways
 * (never pawns, never closed ones). `customers` = how many customer records
 * have this phone (0 = not a customer we know).
 */
export function callerSummary(
  customers: number,
  repairs: ReadonlyArray<CallerRepair>,
  layaways: ReadonlyArray<CallerLayaway>,
  opts: { repairBalance: boolean } = { repairBalance: true },
): CallerSummary {
  if (customers === 0)
    return {
      found: false,
      repairs: [],
      layaways: [],
      say: 'This phone number is not on a customer record. Ask for the repair or layaway number instead, or take a message.',
    }
  const r = repairs.filter((x) => OPEN_REPAIR(x.status))
  const l = layaways.filter((x) => x.status === 'active')
  const repairLines = r.slice(0, 10).map((x) => {
    const num = x.tracking_number || x.ticket_number || 'no number'
    const item = (x.item_description || x.title || '').trim().slice(0, 120)
    const due = opts.repairBalance ? money(x.balance_due) : null
    return `Repair ${num}${item ? ` (${item})` : ''}: ${repairWords(x.status)}${due ? `; balance due ${due}` : ''}.`
  })
  const layawayLines = l.slice(0, 10).map((x) => {
    const num = x.layaway_number || x.tracking_number || 'no number'
    const due = money(x.balance_remaining)
    return `Layaway ${num}: open${due ? `; balance left ${due}` : ''}.`
  })
  if (!repairLines.length && !layawayLines.length)
    return { found: true, repairs: [], layaways: [], say: 'This customer has no open repairs or layaways. Do not mention pawn tickets. Ask how you can help.' }
  return {
    found: true,
    repairs: repairLines,
    layaways: layawayLines,
    say: `The call comes from the phone number on the customer’s record. Tell them, briefly: ${[...repairLines, ...layawayLines].join(' ')} Never mention pawn tickets.`,
  }
}
