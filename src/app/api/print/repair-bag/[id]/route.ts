/**
 * GET /api/print/repair-bag/[id]
 *
 * The printed list of a repair bag (patches/0333): one line per piece, EN +
 * ES, never the customer. 'repair.send_out' at the active shop; read with the
 * service role after the check (the send-out tables have no policy).
 */

import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadShopLogo } from '@/lib/branding/logo-server'
import { en } from '@/lib/i18n/en'
import { es } from '@/lib/i18n/es'
import { bagListHtml } from '@/lib/repair/sendout-slip'
import { loadBag, loadBagSendouts, loadSlipShop } from '@/lib/repair/sendout-server'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await ctx.params
  if (!UUID.test(id)) return new Response('bad_id', { status: 400 })
  const session = await getCtx()
  if (!session) return new Response('unauthorized', { status: 401 })
  if (!session.tenantId) return new Response('no_tenant', { status: 403 })
  const tenantId = session.tenantId
  await requirePermission(tenantId, 'repair.send_out')

  const admin = createAdminClient()
  const [bag, sendouts, shop, logo] = await Promise.all([
    loadBag(admin, tenantId, id),
    loadBagSendouts(admin, tenantId, id),
    loadSlipShop(admin, tenantId),
    loadShopLogo(tenantId),
  ])
  if (!bag || !shop) return new Response('not_found', { status: 404 })
  const { data: vendor } = await admin.from('vendors').select('name, phone, contact_name').eq('tenant_id', tenantId).eq('id', bag.vendorId).maybeSingle()

  const ordered = [...sendouts].sort((a, b) => a.number.localeCompare(b.number))
  const html = bagListHtml({
    shop: shop.shop,
    logo,
    workshop: { name: vendor?.name ?? bag.vendor, phone: vendor?.phone ?? null, contact: vendor?.contact_name ?? null },
    number: bag.number,
    sentOn: shop.day(bag.createdAt),
    expectedBack: ordered[0]?.expectedBack ?? null,
    notes: bag.notes,
    rows: ordered.flatMap((s) =>
      s.items.map((i, k) => ({
        sendout: s.number,
        ticket: s.ticketNumber,
        envelope: s.envelope,
        index: i.lineIndex,
        title: i.title,
        weightOut: i.weightOut,
        work: k === 0 ? s.workRequested : null,
      })),
    ),
    i18n: { en: en.sendout.slip, es: es.sendout.slip },
  })
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store' } })
}
