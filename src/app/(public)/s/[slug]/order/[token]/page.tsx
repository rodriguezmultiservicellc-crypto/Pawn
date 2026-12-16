import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { fetchPublicStore, fetchPublicTenant, type PublicTenant } from '@/lib/tenant-resolver'
import { cancelPendingByToken, loadOrderByToken, orderStatusPath } from '@/lib/store/orders'
import { loadShopZelle } from '@/lib/store/live-orders'
import OrderStatusContent from './content'
import LivePayContent, { LiveZelleWaiting } from './live-pay'
import { createAdminClient } from '@/lib/supabase/admin'
import { ShopTimeZoneProvider } from '@/lib/format/shop-time-context'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { robots: { index: false, follow: false } }

/**
 * /s/[slug]/order/[token] — the shopper's order page. Stripe returns here
 * (?paid=1 or ?cancelled=1). The token is the only key; nothing staff-only
 * is shown. A cancelled payment releases the pieces right away.
 */
export default async function OrderStatusPage(props: {
  params: Promise<{ slug: string; token: string }>
  searchParams: Promise<{ paid?: string; cancelled?: string; card?: string }>
}) {
  const { slug } = await props.params
  const tenant = await fetchPublicTenant(slug)
  if (!tenant) notFound()
  // The pay page prints the hold's end in the SHOP's timezone, the same on
  // the server and in the buyer's browser (React #418). Not in the public
  // view: read with the service role for this one published shop.
  const { data: tz } = await createAdminClient().from('tenants').select('timezone').eq('id', tenant.id).maybeSingle()
  return (
    <ShopTimeZoneProvider timeZone={tz?.timezone ?? 'America/New_York'}>
      {await OrderStatusBody(props, tenant)}
    </ShopTimeZoneProvider>
  )
}

async function OrderStatusBody(
  props: {
    params: Promise<{ slug: string; token: string }>
    searchParams: Promise<{ paid?: string; cancelled?: string; card?: string }>
  },
  tenant: PublicTenant,
) {
  const [{ slug, token }, sp] = await Promise.all([props.params, props.searchParams])

  if (sp.cancelled === '1') await cancelPendingByToken(tenant.id, token)
  const order = await loadOrderByToken(tenant.id, token)
  if (!order) notFound()

  // A website order the shopper chose to pay by Zelle (patches/0172): how to
  // send it, until the shop records it or the hold runs out.
  if (order.zellePayable) {
    const zelle = await loadShopZelle(tenant.id)
    if (zelle) return <LiveZelleWaiting tenant={tenant} order={order} token={token} zelle={zelle} cardHref={null} />
  }

  // A live-sale hold not paid yet: the buyer's pay page (patches/0152).
  // Back from Stripe with ?paid=1 it shows "confirming" like any order.
  if (order.livePayable && sp.paid !== '1') {
    const [store, zelle] = await Promise.all([fetchPublicStore(tenant.id), loadShopZelle(tenant.id)])
    // Chose Zelle (patches/0170) and priced: how to send it, unless they
    // switch to card (?card=1) or a card payment is open.
    if (zelle && order.paymentChoice === 'zelle' && order.contactName && !order.inCheckout && sp.card !== '1') {
      return (
        <LiveZelleWaiting
          tenant={tenant}
          order={order}
          token={token}
          zelle={zelle}
          cardHref={`${orderStatusPath(slug, token)}?card=1`}
        />
      )
    }
    if (store?.checkoutEnabled) {
      return <LivePayContent tenant={tenant} store={store} order={order} token={token} zelle={zelle} />
    }
  }

  return <OrderStatusContent tenant={tenant} order={order} token={token} justPaid={sp.paid === '1'} />
}
