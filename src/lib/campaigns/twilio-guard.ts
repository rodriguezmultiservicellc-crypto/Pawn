/**
 * The TWILIO BALANCE GUARD (Eddy, 2026-12-18: auto-recharge stays OFF — "this
 * way I can control the spending"). Every store's Twilio subaccount spends
 * from RMS's ONE balance, and Luna Azul texts from it too: at $0 Twilio stops
 * ALL texting. So before each run hands out campaign texts, the sender reads
 * that balance (Sol's main key, checkPlatformTwilio) and claims only as many
 * texts as fit above the RESERVE Eddy keeps for everything else (Admin > Text
 * credit). Nothing fits, or the balance cannot be read → nothing is claimed:
 * the texts WAIT (never lost, never charged) and Sol's contact is emailed once.
 *
 * Money in units of $0.0001 (costs.ts). Pure — tested in twilio-guard.test.ts.
 */

import { UNITS_PER_DOLLAR } from './costs'

/**
 * What one SMS part may cost RMS at most, for the guard (units): Twilio's
 * $0.0083 + the highest carrier fee (~$0.005) + Twilio's failed-message fee
 * ($0.001), rounded up to $0.015. The cost check (costs.ts) shows the real one.
 */
export const GUARD_PART_COST_UNITS = 150

/** The reserve when Admin has not set one: the System health warning line ($20). */
export const DEFAULT_RESERVE_UNITS = 20 * UNITS_PER_DOLLAR

export type HoldReason = 'balance_unknown' | 'balance_low'

export type GuardVerdict = { ok: true; maxTexts: number } | { ok: false; reason: HoldReason }

/**
 * How many campaign texts this run may hand out.
 * @param balanceUnits RMS's Twilio balance now (null = could not be read / not USD)
 * @param reserveUnits what must stay on the balance
 * @param spentUnits what this run already sent (estimated), not on the balance yet
 * @param maxParts the most parts any text waiting to go may take
 */
export function guardVerdict(balanceUnits: number | null, reserveUnits: number, spentUnits: number, maxParts: number): GuardVerdict {
  if (balanceUnits == null || !Number.isFinite(balanceUnits)) return { ok: false, reason: 'balance_unknown' }
  const perText = GUARD_PART_COST_UNITS * Math.max(1, Math.ceil(maxParts))
  const room = balanceUnits - Math.max(0, reserveUnits) - Math.max(0, spentUnits)
  const n = room > 0 ? Math.floor(room / perText) : 0
  return n >= 1 ? { ok: true, maxTexts: n } : { ok: false, reason: 'balance_low' }
}

/** What texts that went out cost RMS at most (the guard's estimate), units. */
export function guardSpent(parts: number): number {
  return Math.max(0, parts) * GUARD_PART_COST_UNITS
}

/** The hold Sol keeps while texts wait (platform_settings 'text_campaign_hold'). */
export type HoldState = { since: string; reason: HoldReason; balanceUnits: number | null; notifiedAt: string | null }

/** Read the stored hold; anything else is "no hold". */
export function parseHold(v: unknown): HoldState | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (typeof o.since !== 'string' || (o.reason !== 'balance_unknown' && o.reason !== 'balance_low')) return null
  return {
    since: o.since,
    reason: o.reason,
    balanceUnits: typeof o.balance_units === 'number' ? o.balance_units : null,
    notifiedAt: typeof o.notified_at === 'string' ? o.notified_at : null,
  }
}
