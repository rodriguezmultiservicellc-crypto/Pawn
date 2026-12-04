/**
 * Types shared by the money functions (money.ts, server-only) and the pure
 * modules that build their input (tenders.ts).
 */

/** One tender of a payment, as the database functions take it (patches/0196). */
export type RpcTenderLine = {
  method: 'cash' | 'card' | 'check' | 'transfer' | 'other'
  amount: number
  type_id: string | null
  reference: string | null
  last4?: string
  brand?: string
  auth_code?: string | null
  card_entry?: 'reader'
  stripe_pi?: string
}
