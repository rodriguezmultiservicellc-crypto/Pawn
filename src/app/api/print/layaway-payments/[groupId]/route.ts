/**
 * GET /api/print/layaway-payments/[groupId]?format=letter|thermal
 *
 * The ONE receipt of several layaways of a customer paid together
 * (layaway_payments.payment_group_id, patches/0163), as a printable HTML
 * page — the same hidden-frame print as the pawn group receipt
 * (/api/print/loan-payments/[groupId]). Printing again is the reprint.
 *
 *   1. getCtx() — must be authenticated.
 *   2. Find the group's payments (RLS scopes by tenant; none = 404).
 *   3. requireRoleInTenant() — the roles that take layaway payments.
 *   4. Build the page.
 *   5. Audit-log the print against each layaway.
 */

import { getCtx } from '@/lib/supabase/ctx'
import { requireRoleInTenant } from '@/lib/supabase/guards'
import { logAudit } from '@/lib/audit'
import { loadLayawayGroupReceipt } from '@/lib/pos/layaway-group-receipt-data'
import { layawayGroupReceiptHtml } from '@/lib/pos/layaway-group-receipt'
import { isReceiptFormat } from '@/lib/pos/receipt-format'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const STAFF_ROLES = ['owner', 'manager', 'pawn_clerk', 'chain_admin'] as const
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(
  req: Request,
  ctx: { params: Promise<{ groupId: string }> },
): Promise<Response> {
  const { groupId } = await ctx.params
  if (!UUID.test(groupId)) return new Response('bad_id', { status: 400 })

  const format = new URL(req.url).searchParams.get('format')
  if (!isReceiptFormat(format)) return new Response('bad_format', { status: 400 })

  const session = await getCtx()
  if (!session) return new Response('unauthorized', { status: 401 })

  const { data: first, error: firstErr } = await session.supabase
    .from('layaway_payments')
    .select('tenant_id')
    .eq('payment_group_id', groupId)
    .limit(1)
    .maybeSingle()
  if (firstErr || !first) return new Response('not_found', { status: 404 })

  const tenantId = first.tenant_id
  const { supabase, userId } = await requireRoleInTenant(tenantId, STAFF_ROLES)

  let html: string
  let layawayIds: string[]
  let numbers: string[]
  try {
    const found = await loadLayawayGroupReceipt({ supabase, tenantId, groupId })
    if (!found) return new Response('not_found', { status: 404 })
    html = layawayGroupReceiptHtml(found.doc, format)
    layawayIds = found.layawayIds
    numbers = found.doc.layaways.map((l) => l.layaway_number)
  } catch (err) {
    console.error('[api.print.layaway-payments] render failed', err)
    return new Response('render_failed', { status: 500 })
  }

  for (const layawayId of layawayIds) {
    await logAudit({
      tenantId,
      userId,
      action: 'update',
      tableName: 'layaways',
      recordId: layawayId,
      changes: { kind: 'print_render', document: 'layaway_group_receipt', payment_group_id: groupId, format, layaway_numbers: numbers },
    })
  }

  return new Response(html, {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' },
  })
}
