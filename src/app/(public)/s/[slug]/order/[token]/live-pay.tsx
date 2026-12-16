'use client'

import { useState } from 'react'
import { Bank, Clock } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { formatMoney } from '@/lib/format/money'
import { absoluteTimestamp } from '@/lib/format/datetime'
import type { PublicStore, PublicTenant } from '@/lib/tenant-resolver'
import type { PublicOrder } from '@/lib/store/orders'
import type { ShopZelle } from '@/lib/store/live-orders'
import { StoreFooter, StoreHeader } from '@/components/store/StoreChrome'
import { OrderLinePhoto } from '@/components/store/OrderLinePhoto'
import { CheckoutForm, PayWithChoice, SummaryRow, shippingFor } from '@/components/store/CheckoutForm'
import { useShopTimeZone } from '@/lib/format/shop-time-context'

/**
 * A live-sale hold the buyer has not paid yet (patches/0152): the pieces
 * held for them, and the store's checkout form. Tax is figured when they
 * press Pay (live_order_checkout) and shown on Stripe's page. When the shop
 * takes Zelle (patches/0170) the buyer picks Card or Zelle; Zelle prices the
 * order the same way and the page then shows how to send it (LiveZelleWaiting).
 */
export default function LivePayContent({
  tenant,
  store,
  order,
  token,
  zelle,
}: {
  tenant: PublicTenant
  store: PublicStore
  order: PublicOrder
  token: string
  zelle: ShopZelle | null
}) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  const s = t.store
  const slug = tenant.public_slug ?? ''
  const [fulfillment, setFulfillment] = useState<'pickup' | 'ship'>(store.pickupEnabled ? 'pickup' : 'ship')
  const [payWith, setPayWith] = useState<'card' | 'zelle'>('card')
  const subtotal = order.items.reduce((acc, i) => acc + i.unitPrice, 0)
  const shipping = shippingFor(store, fulfillment, subtotal)

  return (
    <>
      <StoreHeader tenant={tenant} />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">
        <h1 className="font-display text-2xl font-bold text-foreground">{s.orderTitle.replace('{number}', order.orderNumber)}</h1>
        <p className="mt-1 flex items-center gap-2 text-sm text-muted">
          <Clock size={16} />
          {s.live.heldFor.replace('{handle}', order.liveHandle ?? '').replace('{date}', absoluteTimestamp(order.expiresAt, timeZone))}
        </p>
        <p className="mt-2 text-sm text-foreground">{s.live.intro}</p>
        {order.inCheckout ? (
          <p className="mt-3 rounded-xl border border-warning/30 bg-warning/5 px-3 py-2 text-sm text-warning">{s.live.inCheckout}</p>
        ) : null}

        <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-5">
          <section className="space-y-3 lg:col-span-2">
            <ItemList order={order} slug={tenant.public_slug ?? ''} token={token} />
            <dl className="space-y-1 rounded-xl border border-border bg-card p-4 text-sm">
              <SummaryRow label={s.subtotal} value={formatMoney(subtotal)} />
              {fulfillment === 'ship' ? (
                <SummaryRow label={s.shipping} value={shipping > 0 ? formatMoney(shipping) : s.shippingFree} />
              ) : null}
              <SummaryRow label={s.tax} value={s.taxAtPayment} muted />
              <SummaryRow label={s.total} value={formatMoney(subtotal + shipping)} strong />
            </dl>
          </section>

          <CheckoutForm
            store={store}
            endpoint={`/api/store/${slug}/live/${token}`}
            extraBody={{ pay_with: payWith }}
            fulfillment={fulfillment}
            onFulfillment={setFulfillment}
            className="lg:col-span-3"
            submitLabel={payWith === 'zelle' ? s.live.continueZelle : undefined}
            beforeSubmit={zelle ? <PayWithChoice value={payWith} onChange={setPayWith} /> : null}
          />
        </div>
      </main>
      <StoreFooter tenant={tenant} />
    </>
  )
}

/**
 * The buyer chose Zelle: the total WITH tax and shipping (priced by
 * live_order_choose_zelle), where to send it and what to write in the memo.
 * The clerk records it on Live sale ("Zelle received").
 */
export function LiveZelleWaiting({
  tenant,
  order,
  token,
  zelle,
  cardHref,
}: {
  tenant: PublicTenant
  order: PublicOrder
  token: string
  zelle: ShopZelle
  /** Live holds: the same page with ?card=1 (pay by card instead). A website order has no card page: null. */
  cardHref: string | null
}) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  const s = t.store
  const row = (label: string, value: string) => (
    <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-border py-2 first:border-t-0">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="select-all font-mono text-base font-semibold text-foreground">{value}</dd>
    </div>
  )
  return (
    <>
      <StoreHeader tenant={tenant} />
      <main className="mx-auto w-full max-w-2xl flex-1 space-y-5 px-4 py-8">
        <h1 className="font-display flex items-center gap-2 text-2xl font-bold text-foreground">
          <Bank size={24} weight="bold" />
          {s.live.zelleTitle.replace('{total}', formatMoney(order.total))}
        </h1>
        <dl className="rounded-xl border border-border bg-card px-4 py-2">
          {row(s.live.zelleSendTo, zelle.recipient)}
          {zelle.name ? row(s.live.zelleName, zelle.name) : null}
          {row(s.live.zelleAmount, formatMoney(order.total))}
          {row(s.live.zelleMemo, order.orderNumber)}
        </dl>
        <p className="text-sm text-foreground">{s.live.zelleSteps}</p>
        <p className="flex items-center gap-2 text-sm text-muted">
          <Clock size={16} />
          {s.live.zelleWaiting.replace('{date}', absoluteTimestamp(order.expiresAt, timeZone))}
        </p>
        <ItemList order={order} slug={tenant.public_slug ?? ''} token={token} />
        <dl className="space-y-1 rounded-xl border border-border bg-card p-4 text-sm">
          <SummaryRow label={s.subtotal} value={formatMoney(order.subtotal)} />
          {order.shippingAmount > 0 ? <SummaryRow label={s.shipping} value={formatMoney(order.shippingAmount)} /> : null}
          <SummaryRow label={s.tax} value={formatMoney(order.taxAmount)} />
          <SummaryRow label={s.total} value={formatMoney(order.total)} strong />
        </dl>
        {cardHref ? (
          <a href={cardHref} className="inline-block text-sm font-semibold text-blue hover:underline">
            {s.live.payByCardInstead}
          </a>
        ) : null}
      </main>
      <StoreFooter tenant={tenant} />
    </>
  )
}

function ItemList({ order, slug, token }: { order: PublicOrder; slug: string; token: string }) {
  return (
    <ul className="divide-y divide-border rounded-xl border border-border bg-card">
      {order.items.map((i) => (
        <li key={i.sku} className="flex items-center gap-3 p-3">
          <OrderLinePhoto slug={slug} token={token} photoId={i.photoId} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-foreground">{i.description}</p>
            <p className="font-mono text-xs text-muted">{i.sku}</p>
          </div>
          <p className="font-mono text-sm text-foreground">{formatMoney(i.unitPrice)}</p>
        </li>
      ))}
    </ul>
  )
}
