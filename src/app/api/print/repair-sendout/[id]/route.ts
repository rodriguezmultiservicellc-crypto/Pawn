/**
 * GET /api/print/repair-sendout/[id]
 *
 * The slip that travels with a repair to an outside workshop (patches/0331):
 * EN + ES, never the customer. 'repair.send_out' at the active shop; read
 * with the service role after the check (the send-out tables have no policy).
 */

import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadShopLogo } from '@/lib/branding/logo-server'
import { en } from '@/lib/i18n/en'
import { es } from '@/lib/i18n/es'
import { sendoutSlipHtml } from '@/lib/repair/sendout-slip'
import { loadTicketSendouts } from '@/lib/repair/sendout-server'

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
  const { data: so } = await admin
    .from('repair_sendouts')
    .select('ticket_id, vendor_id, sent_at, ticket:repair_tickets(ticket_number, tracking_number), vendor:vendors(name, phone, contact_name)')
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .maybeSingle()
  if (!so) return new Response('not_found', { status: 404 })

  const [sendouts, { data: tenant }, logo] = await Promise.all([
    loadTicketSendouts(admin, tenantId, so.ticket_id),
    admin.from('tenants').select('name, dba, address, city, state, zip, phone, timezone').eq('id', tenantId).maybeSingle(),
    loadShopLogo(tenantId),
  ])
  const s = sendouts.find((x) => x.id === id)
  if (!s || !tenant) return new Response('not_found', { status: 404 })
  const ticket = so.ticket as unknown as { ticket_number: string | null; tracking_number: string | null } | null
  const vendor = so.vendor as unknown as { name: string; phone: string | null; contact_name: string | null } | null
  const cityLine = [tenant.city, [tenant.state, tenant.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  const sentOn = new Intl.DateTimeFormat('en-CA', { timeZone: tenant.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(s.sentAt))

  const html = sendoutSlipHtml({
    shop: { name: tenant.dba || tenant.name, address: [tenant.address, cityLine].filter(Boolean).join(', ') || null, phone: tenant.phone },
    logo,
    workshop: { name: vendor?.name ?? s.vendor, phone: vendor?.phone ?? null, contact: vendor?.contact_name ?? null },
    number: s.number,
    ticketNumber: ticket?.ticket_number ?? '',
    envelope: ticket?.tracking_number ?? null,
    sentOn,
    expectedBack: s.expectedBack,
    items: s.items.map((i) => ({ index: i.lineIndex, title: i.title, weightOut: i.weightOut })),
    work: s.workRequested,
    declaredValue: s.declaredValue,
    quote: s.quote,
    i18n: { en: en.sendout.slip, es: es.sendout.slip },
  })
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store' } })
}
