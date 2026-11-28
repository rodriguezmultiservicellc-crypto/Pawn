/**
 * Bench materials (patches/0136) — wire, solder, gold stock… a technician
 * holds by weight. Pure helpers shared by the screens and the actions; the
 * database computes every stored number (start, used, average cost), these
 * only read input and preview what the database will write.
 *
 *   start = the technician's balance (the last ending weight + anything
 *           issued since) · used = start − end · cost = used × average $/g
 */

import { r4 } from './billing'

/** Grams on the scale: ≥ 0 (a material can be used up), ≤ 4 decimals. */
export function parseScaleGrams(raw: unknown): number | null {
  const s = String(raw ?? '').trim().replace(',', '.')
  if (!/^\d{1,6}(\.\d{1,4})?$/.test(s)) return null
  return Number(s)
}

/** Grams issued / taken back: > 0. */
export function parsePositiveGrams(raw: unknown): number | null {
  const n = parseScaleGrams(raw)
  return n != null && n > 0 ? n : null
}

/** A cost per gram typed by a manager: ≥ 0, ≤ 4 decimals. */
export function parseCostPerGram(raw: unknown): number | null {
  const s = String(raw ?? '').trim().replace(/[$,\s]/g, '')
  if (!/^\d{1,9}(\.\d{1,4})?$/.test(s)) return null
  return Number(s)
}

export type UsePreview = {
  /** Grams used; null when the reading is missing or above the start. */
  used: number | null
  cost: number | null
  /** The reading is more than the technician had. */
  aboveStart: boolean
}

/** What weighing `end` grams will record (the database has the last word). */
export function previewUse(start: number, end: number | null, avgCostPerGram: number): UsePreview {
  if (end == null) return { used: null, cost: null, aboveStart: false }
  const used = r4(start - end)
  if (used < 0) return { used: null, cost: null, aboveStart: true }
  return { used, cost: r4(used * avgCostPerGram), aboveStart: false }
}

/** Sum of the closed uses' cost on a ticket. */
export function materialsCost(uses: ReadonlyArray<{ total_cost: number | null }>): number {
  return r4(uses.reduce((s, u) => s + (u.total_cost ?? 0), 0))
}

/** The database's error tokens for bench materials. */
export const MATERIAL_ERRORS = [
  'material_not_found',
  'material_tech_not_found',
  'material_grams_invalid',
  'material_cost_invalid',
  'material_not_enough',
  'material_open_on_job',
  'material_open_elsewhere',
  'material_none_on_bench',
  'material_use_not_found',
  'material_use_closed',
  'material_weight_above_start',
  'material_still_on_bench',
  'material_nothing_missing',
  'material_discrepancy_resolved',
  'material_discrepancy_not_found',
  'ticket_closed',
] as const
export type MaterialError = (typeof MATERIAL_ERRORS)[number]

/** A Postgres error message → one of our tokens, else 'failed'. */
export function materialErrorToken(message: string | null | undefined): MaterialError | 'failed' {
  const m = message ?? ''
  return MATERIAL_ERRORS.find((t) => m.includes(t)) ?? 'failed'
}
