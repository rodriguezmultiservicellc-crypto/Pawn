'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { formatMoney, shortDate } from '@/lib/format/money'
import { priceChange } from '@/lib/clienteling/wishlist'
import { TIMELINE_CHANGED } from '@/lib/clienteling/timeline'
import type { WishSaleChoice, WishView } from '@/lib/clienteling/wishlist-server'
import { fulfillWishAction, loadWishSalesAction, removeWishAction } from '@/app/(staff)/clienteling/wishlist-actions'

type Answer = { ok: true } | { ok: false; error: string }

const btn =
  'inline-flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-foreground hover:bg-background disabled:opacity-50'
const primary =
  'rounded-xl bg-gold px-3 py-1.5 text-xs font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50'
const input =
  'w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10'

/** One wish: what it is, what is in stock for it, the price then vs now, and Remove / Got it while it is open. */
export function WishRow({ customerId, w, retail }: { customerId: string; w: WishView; retail: boolean }) {
  const { t } = useI18n()
  const c = t.clienteling
  const l = c.wishlist
  const errors = c.errors as Record<string, string>
  const timeZone = useShopTimeZone()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [box, setBox] = useState<'remove' | 'got' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sale, setSale] = useState('')
  const [sales, setSales] = useState<WishSaleChoice[] | 'loading' | 'failed' | null>(null)

  const open = w.removed_at === null && w.fulfilled_at === null

  const run = (act: () => Promise<Answer>) =>
    start(async () => {
      let r: Answer
      try {
        r = await act()
      } catch {
        r = { ok: false, error: 'failed' }
      }
      if (r.ok) {
        setError(null)
        setBox(null)
        window.dispatchEvent(new Event(TIMELINE_CHANGED))
        router.refresh()
      } else {
        setError(errors[r.error] ?? errors.failed)
      }
    })

  const toggleGot = async () => {
    setError(null)
    setSale('')
    if (box === 'got') {
      setBox(null)
      return
    }
    setBox('got')
    // Loaded once, the first time the box opens ('failed' tries again next time).
    if (!retail || (sales !== null && sales !== 'failed')) return
    setSales('loading')
    try {
      const r = await loadWishSalesAction({ customerId })
      setSales(r.ok ? r.sales : 'failed')
    } catch {
      setSales('failed')
    }
  }

  // The price now: the lowest in stock; for a catalog wish with nothing in stock, the supplier's price now.
  const now = w.stock && w.stock.lowest !== null ? w.stock.lowest : w.catalog?.price_now ?? null
  const change = priceChange(w.price_when_added, now)

  return (
    <li className="space-y-1.5 p-3 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="font-semibold text-foreground">{w.description}</span>
        <span className="rounded-full border border-border px-2 py-0.5 text-xs text-text-secondary">{l.kinds[w.kind]}</span>
        {w.occasion ? <span className="rounded-full border border-border px-2 py-0.5 text-xs text-text-secondary">{w.occasion}</span> : null}
        {w.inventory_item_id && w.inventory_sku ? (
          <Link href={`/inventory/${w.inventory_item_id}`} className="font-mono text-xs text-blue hover:underline">
            {w.inventory_sku}
          </Link>
        ) : null}
        {w.catalog ? <span className="font-mono text-xs text-muted">{w.catalog.style}</span> : null}
        {w.from_website || w.from_store ? (
          <span className="rounded-full bg-info/10 px-2 py-0.5 text-xs font-semibold text-info">{w.from_store ? l.storeTag : l.websiteTag}</span>
        ) : null}
      </div>
      <p className="text-xs text-muted">
        {w.from_store
          ? l.addedOnStore.replace('{date}', shortDate(w.created_at, timeZone))
          : w.from_website
          ? l.addedOnWebsite.replace('{date}', shortDate(w.created_at, timeZone))
          : l.addedBy.replace('{date}', shortDate(w.created_at, timeZone)).replace('{name}', w.added_by_name ?? '—')}
      </p>

      {/* Price then vs now */}
      {w.price_when_added !== null ? (
        <p className="text-xs text-text-secondary">
          <span className="font-mono">{l.priceThen.replace('{price}', formatMoney(w.price_when_added))}</span>
          {open && now !== null ? (
            <>
              {' · '}
              <span className="font-mono">{l.priceNow.replace('{price}', formatMoney(now))}</span>
              {change === 'lower' ? <span className="ml-1 text-success">({l.lower})</span> : null}
              {change === 'higher' ? <span className="ml-1 text-warning">({l.higher})</span> : null}
            </>
          ) : null}
        </p>
      ) : null}

      {/* What is in stock now */}
      {open ? (
        w.item_key === null ? (
          <p className="text-xs text-muted">{l.typedNoMatch}</p>
        ) : w.stock && w.stock.count > 0 ? (
          <div className="text-xs">
            <span className="font-semibold text-success">{l.inStock.replace('{n}', String(w.stock.count))}</span>
            {w.stock.available.map((p) => (
              <Link key={p.id} href={`/inventory/${p.id}`} className="ml-2 font-mono text-blue hover:underline">
                {p.sku}
                {p.price !== null ? ` ${formatMoney(p.price)}` : ''}
              </Link>
            ))}
            {w.stock.cameIn > 0 ? <span className="ml-2 text-text-secondary">· {l.cameIn.replace('{n}', String(w.stock.cameIn))}</span> : null}
            {w.stock.cheaper > 0 ? <span className="ml-2 text-text-secondary">· {l.cheaper.replace('{n}', String(w.stock.cheaper))}</span> : null}
          </div>
        ) : (
          <p className="text-xs text-muted">{l.notInStock}</p>
        )
      ) : null}
      {open && w.catalog ? (
        <p className="text-xs text-text-secondary">
          {w.catalog.price_now !== null ? <span className="font-mono">{l.supplierPrice.replace('{price}', formatMoney(w.catalog.price_now))}</span> : null}
          {w.catalog.discontinued ? <span className="ml-2 text-warning">{l.discontinued}</span> : null}
        </p>
      ) : null}

      {/* How it ended */}
      {w.removed_at ? (
        <p className="text-xs text-muted">
          {w.removed_on_website
            ? (w.from_store ? l.removedOnStore : l.removedOnWebsite).replace('{date}', shortDate(w.removed_at, timeZone))
            : l.removedBy.replace('{date}', shortDate(w.removed_at, timeZone)).replace('{name}', w.removed_by_name ?? '—')}
        </p>
      ) : null}
      {w.fulfilled_at ? (
        <p className="text-xs text-muted">
          {l.gotBy.replace('{date}', shortDate(w.fulfilled_at, timeZone)).replace('{name}', w.fulfilled_by_name ?? '—')}
          {w.fulfilled_sale ? (
            <Link href={`/pos/sales/${w.fulfilled_sale.id}`} className="ml-2 text-blue hover:underline">
              {l.saleLabel.replace('{n}', w.fulfilled_sale.number)}
            </Link>
          ) : null}
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
          {error}
        </p>
      ) : null}

      {open ? (
        <div className="flex flex-wrap gap-2 pt-1">
          <button type="button" className={btn} disabled={pending} onClick={toggleGot}>
            {l.gotIt}
          </button>
          <button
            type="button"
            className={btn}
            disabled={pending}
            onClick={() => {
              setError(null)
              setBox(box === 'remove' ? null : 'remove')
            }}
          >
            {l.remove}
          </button>
        </div>
      ) : null}

      {open && box === 'remove' ? (
        <div className="flex flex-wrap gap-2 rounded-xl border border-border bg-background p-3">
          <button type="button" className={primary} disabled={pending} onClick={() => run(() => removeWishAction({ wishId: w.id }))}>
            {l.removeConfirm}
          </button>
          <button type="button" className={btn} disabled={pending} onClick={() => setBox(null)}>
            {l.keep}
          </button>
        </div>
      ) : null}

      {open && box === 'got' ? (
        <div className="space-y-2 rounded-xl border border-border bg-background p-3">
          {retail ? (
            sales === null || sales === 'loading' ? (
              <p className="text-xs text-muted">{l.salesLoading}</p>
            ) : sales === 'failed' ? (
              <p className="text-xs text-warning">{l.salesFailed}</p>
            ) : sales.length > 0 ? (
              <label className="block text-xs font-semibold text-text-secondary">
                {l.gotItHelp}
                <select className={`${input} mt-1`} value={sale} onChange={(e) => setSale(e.target.value)}>
                  <option value="">{l.saleNone}</option>
                  {sales.map((s) => (
                    <option key={s.id} value={s.id}>
                      {(s.layaway ? l.layawayLabel : l.saleLabel).replace('{n}', s.number)}
                      {s.amount !== null ? ` · ${formatMoney(s.amount)}` : ''}
                    </option>
                  ))}
                </select>
              </label>
            ) : null
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={primary}
              disabled={pending || sales === 'loading'}
              onClick={() => run(() => fulfillWishAction({ wishId: w.id, saleId: sale === '' ? null : sale }))}
            >
              {l.confirmGotIt}
            </button>
            <button type="button" className={btn} disabled={pending} onClick={() => setBox(null)}>
              {l.cancel}
            </button>
          </div>
        </div>
      ) : null}
    </li>
  )
}
