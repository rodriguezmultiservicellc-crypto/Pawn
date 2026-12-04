'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useI18n } from '@/lib/i18n/context'
import { formatMoney, shortDateTime } from '@/lib/format/money'
import { inventorySourceLabel } from '@/lib/inventory/source-label'
import type { CartItemInfo } from '@/lib/pos/item-info'
import { cartItemInfoAction } from '@/app/(staff)/pos/sales/new/item-info-actions'
import { Modal } from './Modal'
import { useShopTimeZone } from '@/lib/format/shop-time-context'

/**
 * The magnifier on a New sale line (Eddy, 2026-12-03): description, cost
 * (owner / manager only), when it was put in the system, vendor, whether this
 * piece sold before, and how many of the same product are in stock.
 */
export function CartItemInfoDialog({ itemId, onClose }: { itemId: string; onClose: () => void }) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  const ti = t.pos.itemInfo
  const [info, setInfo] = useState<CartItemInfo | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let live = true
    cartItemInfoAction(itemId)
      .then((r) => {
        if (!live) return
        if ('error' in r) setFailed(true)
        else setInfo(r)
      })
      .catch(() => live && setFailed(true))
    return () => {
      live = false
    }
  }, [itemId])

  const row = (label: string, value: React.ReactNode) => (
    <div className="flex justify-between gap-4 border-b border-border py-2 last:border-b-0">
      <dt className="text-sm font-semibold text-muted">{label}</dt>
      <dd className="text-right text-sm text-foreground">{value}</dd>
    </div>
  )

  return (
    <Modal title={info ? `${ti.title} · ${info.sku}` : ti.title} onClose={onClose}>
      {failed ? (
        <p className="text-sm text-danger">{ti.notFound}</p>
      ) : !info ? (
        <p className="text-sm text-muted">{ti.loading}</p>
      ) : (
        <div className="space-y-4">
          <dl>
            {row(ti.description, <span className="font-semibold">{info.description}</span>)}
            {info.cost != null ? row(ti.cost, <span className="font-mono">{formatMoney(info.cost)}</span>) : null}
            {info.listPrice != null ? row(ti.price, <span className="font-mono">{formatMoney(info.listPrice)}</span>) : null}
            {row(ti.added, shortDateTime(info.addedAt, timeZone))}
            {row(ti.source, inventorySourceLabel(info.source, t))}
            {row(ti.vendor, info.vendor ?? '—')}
            {row(ti.inStock, <span className="font-mono">{info.inStock}</span>)}
          </dl>
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-[0.08em] text-muted">{ti.soldBefore}</h4>
            {info.sales.length === 0 ? (
              <p className="mt-1 text-sm text-foreground">{ti.neverSold}</p>
            ) : (
              <ul className="mt-1 space-y-1 text-sm">
                {info.sales.map((s) => (
                  <li key={s.saleId} className="flex flex-wrap items-center justify-between gap-2">
                    <Link href={`/pos/sales/${s.saleId}`} className="font-mono text-blue hover:underline">
                      {s.saleNumber || '—'}
                    </Link>
                    <span className="text-muted">{shortDateTime(s.at, timeZone)}</span>
                    <span className="font-mono">{formatMoney(s.price)}</span>
                    <span className="text-xs text-muted">
                      {s.status === 'voided' ? ti.voided : s.returned ? ti.returned : s.status === 'open' ? ti.openSale : ti.sold}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Modal>
  )
}
