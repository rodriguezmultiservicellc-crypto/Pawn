'use client'

import { useState } from 'react'
import { Heart, Plus } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import type { CustomerWishlist } from '@/lib/clienteling/wishlist-server'
import { WishAddForm } from './WishAddForm'
import { WishRow } from './WishRow'

/** The wish list card when its data could not be read: the rest of the page still shows. */
export function CustomerWishlistUnavailable() {
  const { t } = useI18n()
  const l = t.clienteling.wishlist
  return (
    <section id="crm-wishlist" className="rounded-xl border border-border bg-card p-5">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-navy">
        <Heart size={16} weight="bold" />
        {l.title}
      </h3>
      <p role="alert" className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
        {l.loadFailed}
      </p>
    </section>
  )
}

/** The customer's wish list on their Sales CRM page: open wishes with what is in stock, the add form, the latest removed / got. */
export function CustomerWishlistCard({ customerId, data }: { customerId: string; data: CustomerWishlist }) {
  const { t } = useI18n()
  const l = t.clienteling.wishlist
  const [adding, setAdding] = useState(false)
  return (
    <section id="crm-wishlist" className="rounded-xl border border-border bg-card p-5">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-navy">
        <Heart size={16} weight="bold" />
        {l.title}
      </h3>
      <p className="mb-3 text-xs text-muted">{l.help}</p>
      <div className="space-y-3">
        {data.open.length > 0 ? (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {data.open.map((w) => (
              <WishRow key={w.id} customerId={customerId} w={w} retail={data.retail} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">{l.empty}</p>
        )}
        {adding ? (
          <WishAddForm customerId={customerId} catalogOffered={data.catalogOffered} onDone={() => setAdding(false)} />
        ) : (
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-background"
            onClick={() => setAdding(true)}
          >
            <Plus size={14} weight="bold" />
            {l.add}
          </button>
        )}
        {data.closed.length > 0 ? (
          <details className="text-sm">
            <summary className="cursor-pointer text-xs font-semibold text-blue">{l.finished}</summary>
            <ul className="mt-2 divide-y divide-border rounded-xl border border-border">
              {data.closed.map((w) => (
                <WishRow key={w.id} customerId={customerId} w={w} retail={data.retail} />
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    </section>
  )
}
