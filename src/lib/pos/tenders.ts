/**
 * The tenders a payment screen sends (New sale, layaway payment, repair
 * pickup — patches/0196), read and planned on the SERVER. Pure.
 *
 * The browser sends JSON: [{ method, amount, type_id, reference, last4,
 * brand, auth_code }, …]. Each line is validated here (the card machine's
 * slip with the same schema as a single card payment), then planned with
 * planSplit against what is owed NOW — never trusting the screen's math —
 * and turned into the database lines (applied amounts only).
 */

import { z } from 'zod'
import { externalCardSchema } from './card'
import { cleanReference, PAYMENT_REFERENCE_MAX } from './payment-types'
import { planSplit, type SplitTenderInput } from './split-payment'
import type { RpcTenderLine } from './money-types'

export const TENDER_METHODS = ['cash', 'card', 'check', 'transfer', 'other'] as const
export const MAX_TENDERS = 8

const lineSchema = z.object({
  method: z.enum(TENDER_METHODS),
  amount: z.coerce.number().finite().positive(),
  type_id: z.string().uuid().nullish().transform((v) => v ?? null),
  reference: z.string().max(PAYMENT_REFERENCE_MAX * 2).nullish().transform((v) => cleanReference(v)),
  last4: z.string().nullish(),
  brand: z.string().nullish(),
  auth_code: z.string().nullish(),
})

export type TenderPlan = {
  lines: RpcTenderLine[]
  paid: number
  /** What is still owed after these tenders: 0, or what the card reader takes. */
  remaining: number
  change: number
}

export type TenderPlanError = 'tendersInvalid' | 'cardDetailsInvalid' | 'tendersOverDue'

/**
 * Read the screen's JSON and plan it against what is owed. `cardSlip: false`
 * where the payment row has no card columns (repair pickup): a card is then
 * booked without a slip.
 */
export function planTenders(
  raw: unknown,
  due: number,
  opts: { cardSlip: boolean } = { cardSlip: true },
): { ok: true; plan: TenderPlan } | { ok: false; error: TenderPlanError } {
  let json: unknown = raw
  if (typeof raw === 'string') {
    try {
      json = JSON.parse(raw)
    } catch {
      return { ok: false, error: 'tendersInvalid' }
    }
  }
  const parsed = z.array(lineSchema).min(1).max(MAX_TENDERS).safeParse(json)
  if (!parsed.success) return { ok: false, error: 'tendersInvalid' }

  const inputs: Array<SplitTenderInput & { card?: { last4: string; brand: string; auth_code: string | null } }> = []
  for (const l of parsed.data) {
    if (l.method === 'card' && opts.cardSlip) {
      const card = externalCardSchema.safeParse({ last4: l.last4 ?? '', brand: l.brand ?? '', auth_code: l.auth_code })
      if (!card.success) return { ok: false, error: 'cardDetailsInvalid' }
      inputs.push({ method: 'card', amount: l.amount, typeId: l.type_id, reference: l.reference, card: card.data })
    } else {
      inputs.push({ method: l.method, amount: l.amount, typeId: l.type_id, reference: l.reference })
    }
  }

  const plan = planSplit(due, inputs)
  if (!plan.ok) return { ok: false, error: plan.error === 'over_due' ? 'tendersOverDue' : 'tendersInvalid' }

  // planSplit keeps each input's fields; the card slip rides along.
  const lines: RpcTenderLine[] = plan.lines.map((l) => {
    const card = (l as typeof inputs[number]).card
    return {
      method: l.method,
      amount: l.applied,
      type_id: l.typeId,
      reference: l.reference,
      ...(l.method === 'card' && card ? { last4: card.last4, brand: card.brand, auth_code: card.auth_code } : {}),
    }
  })
  return { ok: true, plan: { lines, paid: plan.paid, remaining: plan.remaining, change: plan.change } }
}

/**
 * Pay together with the card reader taking the rest (patches/0197): the
 * tenders cover `covered` dollars of the visit; the layaways are filled in
 * layaway-id order (the order the database books them) and what is left of
 * each goes to the reader. Whole cents.
 */
export function splitLinesAt<T extends { layaway_id: string; amount: number }>(
  lines: ReadonlyArray<T>,
  covered: number,
): { booked: T[]; rest: T[] } {
  let left = Math.round(covered * 100)
  const booked: T[] = []
  const rest: T[] = []
  for (const l of [...lines].sort((a, b) => (a.layaway_id < b.layaway_id ? -1 : a.layaway_id > b.layaway_id ? 1 : 0))) {
    const c = Math.round(l.amount * 100)
    const take = Math.min(c, Math.max(0, left))
    left -= take
    if (take > 0) booked.push({ ...l, amount: take / 100 })
    if (c - take > 0) rest.push({ ...l, amount: (c - take) / 100 })
  }
  return { booked, rest }
}
