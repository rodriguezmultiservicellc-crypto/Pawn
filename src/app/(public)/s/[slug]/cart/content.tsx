'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Storefront, Trash } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { formatMoney } from '@/lib/format/money'
import type { PublicStore, PublicTenant } from '@/lib/tenant-resolver'
import { keepOnly, removeFromCart, useCart, type CartLine } from '@/components/store/cart'
import { StoreFooter, StoreHeader } from '@/components/store/StoreChrome'
import { CheckoutForm, PayWithChoice, SummaryRow, shippingFor } from '@/components/store/CheckoutForm'

type Fresh = Pick<CartLine, 'id' | 'sku' | 'description' | 'price' | 'photoUrl'>

export default function CartContent({
  tenant,
  store,
  zelleOn,
}: {
  tenant: PublicTenant
  store: PublicStore
  /** The shop takes Zelle (patches/0172): the shopper may pick it instead of card. */
  zelleOn: boolean
}) {
  const { t } = useI18n()
  const s = t.store
  const slug = tenant.public_slug ?? ''
  const lines = useCart(slug)

  // Re-check the cart against the live catalog once per visit: sold or
  // reserved pieces drop out, and prices / photos come from the server.
  const [fresh, setFresh] = useState<Map<string, Fresh> | null>(null)
  const [removedSome, setRemovedSome] = useState(false)
  const ids = lines.map((l) => l.id).join(',')
  useEffect(() => {
    if (!ids) return
    let live = true
    fetch(`/api/store/${slug}/cart`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemIds: ids.split(',') }),
    })
      .then((r) => r.json() as Promise<{ items: Fresh[] }>)
      .then(({ items }) => {
        if (!live) return
        const m = new Map(items.map((i) => [i.id, i]))
        setFresh(m)
        if (m.size < ids.split(',').length) {
          setRemovedSome(true)
          keepOnly(slug, new Set(m.keys()))
        }
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [ids, slug])

  const shown = lines.map((l) => fresh?.get(l.id) ?? l)
  const subtotal = shown.reduce((acc, l) => acc + l.price, 0)

  const [fulfillment, setFulfillment] = useState<'pickup' | 'ship'>(store.pickupEnabled ? 'pickup' : 'ship')
  const shipping = shippingFor(store, fulfillment, subtotal)
  const [payWith, setPayWith] = useState<'card' | 'zelle'>('card')

  return (
    <>
      <StoreHeader tenant={tenant} />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">
        <h1 className="font-display text-2xl font-bold text-foreground">{s.cartTitle}</h1>
        {removedSome ? <p className="mt-3 rounded-xl border border-warning/30 bg-warning/5 px-3 py-2 text-sm text-warning">{s.removedGone}</p> : null}

        {lines.length === 0 ? (
          <div className="mt-6 space-y-4">
            <p className="text-sm text-muted">{s.cartEmpty}</p>
            <Link href={`/s/${slug}/catalog`} className="text-sm font-semibold text-blue hover:text-blue-2">
              {s.keepShopping} →
            </Link>
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-5">
            <section className="space-y-3 lg:col-span-2">
              <ul className="divide-y divide-border rounded-xl border border-border bg-card">
                {shown.map((l) => (
                  <li key={l.id} className="flex items-center gap-3 p-3">
                    <div className="h-16 w-16 flex-shrink-0 overflow-hidden rounded-md bg-background">
                      {l.photoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={l.photoUrl} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-muted">
                          <Storefront size={20} />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-foreground">{l.description}</p>
                      <p className="font-mono text-xs text-muted">{l.sku}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono text-sm text-foreground">{formatMoney(l.price)}</p>
                      <button
                        type="button"
                        onClick={() => removeFromCart(slug, l.id)}
                        className="inline-flex items-center gap-1 text-xs text-muted hover:text-danger"
                      >
                        <Trash size={12} /> {s.remove}
                      </button>
                    </div>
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
              <p className="text-xs text-muted">{s.oneOfAKind}</p>
            </section>

            <CheckoutForm
              store={store}
              endpoint={`/api/store/${slug}/checkout`}
              extraBody={{ itemIds: lines.map((l) => l.id), pay_with: payWith }}
              fulfillment={fulfillment}
              onFulfillment={setFulfillment}
              className="lg:col-span-3"
              submitLabel={payWith === 'zelle' ? s.live.continueZelle : undefined}
              beforeSubmit={zelleOn ? <PayWithChoice value={payWith} onChange={setPayWith} /> : null}
            />
          </div>
        )}
      </main>
      <StoreFooter tenant={tenant} />
    </>
  )
}
