/**
 * What undoing a return takes back (patches/0212). Pure: the sale page's Undo
 * dialog shows it, and return_undo() in the database works the same thing
 * out again and checks the clerk's lines against it.
 *
 *   card still waiting (scheduled)   canceled — never reached the card
 *   card sent / failed               what Stripe refunded is collected again
 *   card before 0212 (no row)        sent at once: collected again
 *   store credit                     taken off the customer's balance
 *   cash / check / other             collected again
 */

import { refundLinesOf, type RefundLine, type RefundMethod } from './refund-lines'

export type CardRefundState = {
  status: 'scheduled' | 'sending' | 'sent' | 'failed' | 'canceled'
  amount: number
  refunded: number
} | null

export type UndoPlan = {
  /** The card refund waiting for tonight that the undo cancels. */
  cardCanceled: number
  /** Store credit taken back off the customer. */
  credit: number
  /** What the customer hands back, and how it first went out (the starting lines). */
  collect: number
  collectLines: RefundLine[]
  /** The card part is being sent right now: try again in a minute. */
  busy: boolean
}

const cents = (v: number) => Math.round(v * 100)

export function undoPlan(refunds: unknown, card: CardRefundState): UndoPlan {
  let canceled = 0
  let credit = 0
  const collect = new Map<RefundMethod, number>()
  const add = (m: RefundMethod, c: number) => {
    if (c > 0) collect.set(m, (collect.get(m) ?? 0) + c)
  }
  let busy = false
  for (const l of refundLinesOf(refunds)) {
    const c = cents(l.amount)
    if (l.method === 'card') {
      if (!card) add('card', c)
      else if (card.status === 'scheduled') canceled += c
      else if (card.status === 'sending') busy = true
      else {
        const out = Math.min(c, cents(card.refunded))
        add('card', out)
        canceled += c - out
      }
    } else if (l.method === 'store_credit') {
      credit += c
    } else {
      add(l.method, c)
    }
  }
  const collectLines = [...collect.entries()].map(([method, c]) => ({ method, amount: c / 100 }))
  return {
    cardCanceled: canceled / 100,
    credit: credit / 100,
    collect: collectLines.reduce((s, l) => s + cents(l.amount), 0) / 100,
    collectLines,
    busy,
  }
}
