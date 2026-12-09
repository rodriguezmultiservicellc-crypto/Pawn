import { createAdminClient } from '@/lib/supabase/admin'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import type { PermissionKey } from '@/lib/permissions/catalog'
import { refundLinesOf } from '@/lib/pos/refund-lines'
import { undoPlan, type CardRefundState } from '@/lib/pos/return-undo'
import { SaleReturnsPanel, type SaleReturnView } from './SaleReturnsPanel'

/**
 * The Returns section of a sale (and of its layaway): each return, how its
 * money went back — a card part waiting for tonight included (patches/0212) —
 * and "Undo return" for 'pos.return_undo'. The page has already checked the
 * viewer can see the sale; return_card_refunds has no policy, so its rows are
 * read with the service role for this shop's sale only.
 */
export async function SaleReturns({
  supabase,
  tenantId,
  saleId,
  can,
}: {
  supabase: SupabaseClient<Database>
  tenantId: string
  saleId: string
  can: (key: PermissionKey) => boolean
}) {
  const { data: rows } = await supabase
    .from('returns')
    .select('id, return_number, created_at, total, reason, refunds, status, voided_at, void_reason, repaid')
    .eq('tenant_id', tenantId)
    .eq('sale_id', saleId)
    .is('deleted_at', null)
    .order('created_at', { ascending: true })
  if (!rows || rows.length === 0) return null

  const { data: cards } = await createAdminClient()
    .from('return_card_refunds')
    .select('return_id, status, amount, refunded, send_after, sent_at, error')
    .eq('tenant_id', tenantId)
    .eq('sale_id', saleId)
  const cardOf = new Map((cards ?? []).map((c) => [c.return_id, c]))

  const returns: SaleReturnView[] = rows.map((r) => {
    const c = cardOf.get(r.id)
    const card: CardRefundState = c
      ? { status: c.status as NonNullable<CardRefundState>['status'], amount: Number(c.amount), refunded: Number(c.refunded) }
      : null
    return {
      id: r.id,
      number: r.return_number ?? '',
      at: r.created_at,
      total: Number(r.total),
      reason: r.reason,
      refunds: refundLinesOf(r.refunds),
      undone: r.status === 'voided',
      undoneAt: r.voided_at,
      undoReason: r.void_reason,
      repaid: Array.isArray(r.repaid)
        ? (r.repaid as Array<{ method?: string; amount?: number; canceled?: boolean }>).map((l) => ({
            method: String(l.method ?? ''),
            amount: Number(l.amount ?? 0),
            canceled: l.canceled === true,
          }))
        : [],
      card: c
        ? { status: card!.status, amount: card!.amount, refunded: card!.refunded, sendAfter: c.send_after ?? r.created_at, sentAt: c.sent_at, error: c.error }
        : null,
      plan: undoPlan(r.refunds, card),
    }
  })

  return <SaleReturnsPanel returns={returns} canUndo={can('pos.return_undo')} />
}
