/**
 * GET /api/reports/stripe/deposits/<payout id>/csv — one Stripe deposit's
 * transactions, for the bookkeeper (same rows as /reports/stripe/deposits/<id>).
 * Permission 'reports.stripe'. Read live from Stripe; nothing stored.
 */

import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { loadTenantRules } from '@/lib/jurisdictions/load'
import { financialsAccount, linkPaymentIntents, loadDeposit } from '@/lib/stripe/financials-server'
import { centsToDollars, type SolPawnLink, type TxnRow } from '@/lib/stripe/financials'
import { shopDateTime } from '@/lib/pos/receipt-thermal'
import { csvResponse, rowsToCsv, type CsvColumn } from '@/lib/reports/http'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const ctx = await getCtx()
  if (!ctx?.tenantId) return new Response('unauthorized', { status: 401 })
  await requirePermission(ctx.tenantId, 'reports.stripe')

  const { id } = await props.params
  if (!/^po_[A-Za-z0-9]+$/.test(id)) return new Response('bad_id', { status: 400 })
  const account = await financialsAccount(ctx.tenantId)
  if (!account.ok) return new Response(account.error, { status: 409 })

  const { timezone } = await loadTenantRules(ctx.supabase, ctx.tenantId)
  const detail = await loadDeposit(account.target, id)
  const links = await linkPaymentIntents(ctx.tenantId, detail.rows.map((r) => r.paymentIntentId ?? ''))
  const link = (r: TxnRow): SolPawnLink | undefined => (r.paymentIntentId ? links[r.paymentIntentId] : undefined)
  const dollars = (c: number) => centsToDollars(c).toFixed(2)

  const columns: ReadonlyArray<CsvColumn<TxnRow>> = [
    { header: 'date', value: (r) => shopDateTime(r.created, timezone) },
    { header: 'type', value: 'kind' },
    { header: 'stripe_type', value: 'type' },
    { header: 'sol_pawn', value: (r) => (link(r) ? `${link(r)!.kind} ${link(r)!.label}` : '') },
    { header: 'card', value: (r) => (r.card ? `${r.card.brand} ${r.card.last4}` : '') },
    { header: 'name_on_card', value: (r) => r.customerName ?? '' },
    { header: 'description', value: (r) => r.description ?? '' },
    { header: 'amount', value: (r) => dollars(r.gross) },
    { header: 'fee', value: (r) => dollars(-r.fee) },
    { header: 'net', value: (r) => dollars(r.net) },
    { header: 'payment_intent', value: (r) => r.paymentIntentId ?? '' },
    { header: 'stripe_transaction', value: 'id' },
  ]
  return csvResponse(`stripe-deposit-${detail.deposit.arrivalDate}-${id}.csv`, rowsToCsv(detail.rows, columns))
}
