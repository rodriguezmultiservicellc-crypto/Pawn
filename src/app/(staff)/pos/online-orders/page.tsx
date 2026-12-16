import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { orderBuyerLabel } from '@/lib/store/live'
import { countNeedsAttention, loadChannelOrders } from '@/lib/channels/channels-server'
import OnlineOrdersContent, { type OrderRow, type OrderTab } from './content'

export const dynamic = 'force-dynamic'

const TAB_STATUSES: Record<Exclude<OrderTab, 'channel' | 'attention'>, string[] | null> = {
  action: ['paid', 'picking', 'ready', 'shipped'],
  // Chose Zelle and not paid yet (patches/0172); filtered on payment_choice below.
  zelle: ['pending_payment'],
  refund: ['needs_refund'],
  done: ['completed'],
  all: null,
}

/** /pos/online-orders — the staff queue for orders paid on the website. */
export default async function OnlineOrdersPage(props: { searchParams: Promise<{ tab?: string }> }) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.can('pos.sell')) redirect('/dashboard')

  const sp = await props.searchParams
  const tab: OrderTab =
    sp.tab === 'refund' || sp.tab === 'done' || sp.tab === 'all' || sp.tab === 'zelle' || sp.tab === 'channel' || sp.tab === 'attention'
      ? sp.tab
      : 'action'

  // Shopify / WooCommerce orders (patches/0275): their own list, read with the
  // service role after the 'pos.sell' check (the tables have no policy).
  const attentionCount = await countNeedsAttention(ctx.tenantId)
  if (tab === 'channel' || tab === 'attention') {
    const channelRows = await loadChannelOrders(ctx.tenantId, tab)
    return <OnlineOrdersContent rows={[]} tab={tab} channelRows={channelRows} attentionCount={attentionCount} />
  }

  let q = ctx.supabase
    .from('online_orders')
    .select('id, order_number, contact_name, live_handle, fulfillment, total, status, paid_at, created_at, expires_at, payment_choice, source')
    .eq('tenant_id', ctx.tenantId)
    .order('created_at', { ascending: false })
    .limit(200)
  const statuses = TAB_STATUSES[tab]
  // "All" still hides abandoned checkouts nobody paid for.
  q = statuses ? q.in('status', statuses) : q.not('status', 'in', '(pending_payment,expired,cancelled)')
  if (tab === 'zelle') q = q.eq('payment_choice', 'zelle')
  const { data } = await q

  const rows: OrderRow[] = (data ?? []).map((o) => ({
    id: o.id,
    orderNumber: o.order_number,
    customer: orderBuyerLabel(o.contact_name, o.live_handle),
    fulfillment: o.fulfillment as 'pickup' | 'ship',
    total: Number(o.total),
    status: o.status,
    paidAt: o.paid_at,
    expiresAt: o.expires_at,
    // Started on the shop's own website through the Storefront API (patches/0253).
    fromWebsite: o.source === 'site',
  }))
  return <OnlineOrdersContent rows={rows} tab={tab} channelRows={[]} attentionCount={attentionCount} />
}
