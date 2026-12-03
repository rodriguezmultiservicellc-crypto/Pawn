/**
 * GET /api/print/register-close/[id]?format=letter|thermal
 *
 * A register close (patches/0189) as a printable page, from what the close
 * stored. Printing again is the reprint. Staff of the active shop; audited.
 */

import { getCtx } from '@/lib/supabase/ctx'
import { requireRoleInTenant } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { loadShopLogo } from '@/lib/branding/logo-server'
import { en } from '@/lib/i18n/en'
import { es } from '@/lib/i18n/es'
import { isReceiptFormat } from '@/lib/pos/receipt-format'
import { loadRegisterSessionView } from '@/lib/pos/registers-server'
import { registerCloseHtml } from '@/lib/pos/register-close-receipt'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const STAFF_ROLES = ['owner', 'manager', 'pawn_clerk', 'chain_admin'] as const
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await ctx.params
  if (!UUID.test(id)) return new Response('bad_id', { status: 400 })
  const format = new URL(req.url).searchParams.get('format')
  if (!isReceiptFormat(format)) return new Response('bad_format', { status: 400 })

  const session = await getCtx()
  if (!session) return new Response('unauthorized', { status: 401 })
  if (!session.tenantId) return new Response('no_tenant', { status: 403 })
  const tenantId = session.tenantId
  const { userId } = await requireRoleInTenant(tenantId, STAFF_ROLES)

  let html: string
  let closureNumber: number | null = null
  try {
    const view = await loadRegisterSessionView(tenantId, id)
    if (!view || view.status !== 'closed' || !view.counted) return new Response('not_found', { status: 404 })
    closureNumber = view.closure_number
    const [{ data: tenant }, logo] = await Promise.all([
      createAdminClient()
        .from('tenants')
        .select('name, dba, address, city, state, zip, phone, timezone')
        .eq('id', tenantId)
        .maybeSingle(),
      loadShopLogo(tenantId),
    ])
    if (!tenant) return new Response('not_found', { status: 404 })
    const counted = view.counted
    html = registerCloseHtml(
      {
        tenant,
        logo,
        timezone: tenant.timezone,
        register_name: view.register.name,
        closure_number: view.closure_number,
        opened_at: view.opened_at,
        closed_at: view.closed_at,
        opened_by: view.opened_by,
        closed_by: view.closed_by,
        opening_cash: view.opening_cash,
        cash: view.tenders.cash,
        tenders: {
          cash: { expected: view.expected.cash, counted: counted.cash },
          card: { expected: view.expected.card, counted: counted.card },
          check: { expected: view.expected.check, counted: counted.check },
          transfer: { expected: view.expected.transfer, counted: counted.transfer },
          other: { expected: view.expected.other, counted: counted.other },
        },
        denominations: view.denominations,
        closing_float: view.closing_float ?? 0,
        cash_to_bank: view.cash_to_bank ?? 0,
        notes: view.notes,
        i18n: { en, es },
      },
      format,
    )
  } catch (err) {
    console.error('[api.print.register-close] render failed', err)
    return new Response('render_failed', { status: 500 })
  }

  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'register_sessions',
    recordId: id,
    changes: { kind: 'print_render', document: 'register_close', format, closure_number: closureNumber },
  })

  return new Response(html, {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' },
  })
}
