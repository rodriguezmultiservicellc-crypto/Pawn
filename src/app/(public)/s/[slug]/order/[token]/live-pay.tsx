'use client'

import { useState } from 'react'
import { Clock } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { formatMoney } from '@/lib/format/money'
import { absoluteTimestamp } from '@/lib/format/datetime'
import type { PublicStore, PublicTenant } from '@/lib/tenant-resolver'
import type { PublicOrder } from '@/lib/store/orders'
import { StoreFooter, StoreHeader } from '@/components/store/StoreChrome'
import { CheckoutForm, SummaryRow, shippingFor } from '@/components/store/CheckoutForm'

/**
 * A live-sale hold the buyer has not paid yet (patches/0152): the pieces
 * held for them, and the store's checkout form. Tax is figured when they
 * press Pay (live_order_checkout) and shown on Stripe's page.
 */
export default function LivePayContent({
  tenant,
  store,
  order,
  token,
}: {
  tenant: PublicTenant
  store: PublicStore
  order: PublicOrder
  token: string
}) {
  const { t } = useI18n()
  const s = t.store
  const slug = tenant.public_slug ?? ''
  const [fulfillment, setFulfillment] = useState<'pickup' | 'ship'>(store.pickupEnabled ? 'pickup' : 'ship')
  const subtotal = order.items.reduce((acc, i) => acc + i.unitPrice, 0)
  const shipping = shippingFor(store, fulfillment, subtotal)

  return (
    <>
      <StoreHeader tenant={tenant} />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">
        <h1 className="font-display text-2xl font-bold text-foreground">{s.orderTitle.replace('{number}', order.orderNumber)}</h1>
        <p className="mt-1 flex items-center gap-2 text-sm text-muted">
          <Clock size={16} />
          {s.live.heldFor.replace('{handle}', order.liveHandle ?? '').replace('{date}', absoluteTimestamp(order.expiresAt))}
        </p>
        <p className="mt-2 text-sm text-foreground">{s.live.intro}</p>
        {order.inCheckout ? (
          <p className="mt-3 rounded-xl border border-warning/30 bg-warning/5 px-3 py-2 text-sm text-warning">{s.live.inCheckout}</p>
        ) : null}

        <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-5">
          <section className="space-y-3 lg:col-span-2">
            <ul className="divide-y divide-border rounded-xl border border-border bg-card">
              {order.items.map((i) => (
                <li key={i.sku} className="flex items-center gap-3 p-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">{i.description}</p>
                    <p className="font-mono text-xs text-muted">{i.sku}</p>
                  </div>
                  <p className="font-mono text-sm text-foreground">{formatMoney(i.unitPrice)}</p>
                </li>
              ))}
            </ul>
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
            fulfillment={fulfillment}
            onFulfillment={setFulfillment}
            className="lg:col-span-3"
          />
        </div>
      </main>
      <StoreFooter tenant={tenant} />
    </>
  )
}
