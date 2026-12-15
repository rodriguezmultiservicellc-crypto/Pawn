'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { MagnifyingGlass } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { formatMoney } from '@/lib/format/money'
import { inventoryStatusLabel } from '@/lib/inventory/labels'
import { TIMELINE_CHANGED } from '@/lib/clienteling/timeline'
import { WISH_DESCRIPTION_MAX, WISH_OCCASION_MAX, type WishCatalogHit, type WishInventoryHit, type WishKind } from '@/lib/clienteling/wishlist'
import { addWishAction, searchWishCatalogAction, searchWishInventoryAction } from '@/app/(staff)/clienteling/wishlist-actions'

const input =
  'w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10'
const tabBtn = 'rounded-md border px-3 py-1.5 text-xs font-semibold'
const primary =
  'rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50'
const secondary = 'rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-background disabled:opacity-50'

type Answer = { ok: true } | { ok: false; error: string }
type Picked = { id: string; label: string }
type InventoryStatus = Parameters<typeof inventoryStatusLabel>[0]

/** Add a wish three ways: a piece from stock, an item of the supplier catalog, or typed words. */
export function WishAddForm({
  customerId,
  catalogOffered,
  onDone,
}: {
  customerId: string
  /** The person may search the supplier catalog here (the key + an active connection). */
  catalogOffered: boolean
  /** Saved or cancelled: the caller closes the form. */
  onDone: () => void
}) {
  const { t } = useI18n()
  const c = t.clienteling
  const w = c.wishlist
  const errors = c.errors as Record<string, string>
  const router = useRouter()
  const [pending, start] = useTransition()
  const [searching, startSearch] = useTransition()
  const [kind, setKind] = useState<WishKind>('inventory')
  const [q, setQ] = useState('')
  const [stockHits, setStockHits] = useState<WishInventoryHit[] | null>(null)
  const [catalogHits, setCatalogHits] = useState<WishCatalogHit[] | null>(null)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [picked, setPicked] = useState<Picked | null>(null)
  const [description, setDescription] = useState('')
  const [occasion, setOccasion] = useState('')
  const [error, setError] = useState<string | null>(null)

  const choose = (k: WishKind) => {
    setKind(k)
    setQ('')
    setStockHits(null)
    setCatalogHits(null)
    setSearchError(null)
    setPicked(null)
    setError(null)
  }

  // 'failed' is a save error's words in errors; a search that failed says so.
  const searchErrorText = (code: string) => (code === 'failed' ? w.searchFailed : errors[code] ?? w.searchFailed)

  const search = () =>
    startSearch(async () => {
      setSearchError(null)
      try {
        if (kind === 'inventory') {
          const r = await searchWishInventoryAction({ q })
          if (r.ok) setStockHits(r.hits)
          else setSearchError(searchErrorText(r.error))
        } else {
          const r = await searchWishCatalogAction({ q })
          if (r.ok) setCatalogHits(r.hits)
          else setSearchError(r.error === 'not_allowed' ? w.catalogNotAllowed : searchErrorText(r.error))
        }
      } catch {
        setSearchError(w.searchFailed)
      }
    })

  const save = () =>
    start(async () => {
      let r: Answer
      try {
        r = await addWishAction({
          customerId,
          kind,
          inventoryItemId: kind === 'inventory' ? picked?.id ?? null : null,
          catalogItemId: kind === 'catalog' ? picked?.id ?? null : null,
          description,
          occasion,
        })
      } catch {
        r = { ok: false, error: 'failed' }
      }
      if (r.ok) {
        setError(null)
        window.dispatchEvent(new Event(TIMELINE_CHANGED))
        router.refresh()
        onDone()
      } else {
        setError(r.error === 'not_allowed' ? w.catalogNotAllowed : errors[r.error] ?? errors.failed)
      }
    })

  const ready = kind === 'note' ? description.trim() !== '' : picked !== null
  const modes: { k: WishKind; label: string }[] = [
    { k: 'inventory', label: w.fromStock },
    ...(catalogOffered ? [{ k: 'catalog' as const, label: w.fromCatalog }] : []),
    { k: 'note', label: w.typed },
  ]

  return (
    <div className="@container rounded-xl border border-border bg-background p-3">
      {error ? (
        <p role="alert" className="mb-2 rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
      <div className="mb-3 flex flex-wrap gap-2">
        {modes.map((m) => (
          <button
            key={m.k}
            type="button"
            aria-pressed={kind === m.k}
            className={`${tabBtn} ${kind === m.k ? 'border-navy bg-navy text-white' : 'border-border bg-card text-foreground hover:bg-background'}`}
            onClick={() => choose(m.k)}
          >
            {m.label}
          </button>
        ))}
      </div>

      {kind === 'note' ? (
        <label className="block text-xs font-semibold text-text-secondary">
          {w.describe}
          <input
            className={`${input} mt-1`}
            value={description}
            maxLength={WISH_DESCRIPTION_MAX}
            placeholder={w.describePlaceholder}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-col gap-2 @sm:flex-row">
            <input
              type="search"
              className={input}
              value={q}
              placeholder={kind === 'inventory' ? w.searchStockPlaceholder : w.searchCatalogPlaceholder}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  if (q.trim() !== '') search()
                }
              }}
            />
            <button
              type="button"
              className={`${secondary} inline-flex shrink-0 items-center justify-center gap-1.5`}
              disabled={searching || q.trim() === ''}
              onClick={search}
            >
              <MagnifyingGlass size={14} weight="bold" />
              {searching ? w.searching : w.search}
            </button>
          </div>
          {searchError ? <p className="text-xs text-danger">{searchError}</p> : null}
          {picked ? <p className="text-sm font-semibold text-navy">{w.chosen.replace('{what}', picked.label)}</p> : null}
          {kind === 'inventory' && stockHits ? (
            stockHits.length === 0 ? (
              <p className="text-xs text-muted">{w.noHits}</p>
            ) : (
              <ul className="max-h-72 divide-y divide-border overflow-auto rounded-md border border-border bg-card">
                {stockHits.map((h) => (
                  <li key={h.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-foreground">{h.description}</div>
                      <div className="truncate font-mono text-xs text-muted">
                        {h.sku} · {inventoryStatusLabel(h.status as InventoryStatus, t)}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-sm">{h.price == null ? '—' : formatMoney(h.price)}</span>
                    <button
                      type="button"
                      className={`${secondary} shrink-0`}
                      onClick={() => setPicked({ id: h.id, label: `${h.sku} · ${h.description}` })}
                    >
                      {w.choose}
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : null}
          {kind === 'catalog' && catalogHits ? (
            catalogHits.length === 0 ? (
              <p className="text-xs text-muted">{w.noHits}</p>
            ) : (
              <ul className="max-h-72 divide-y divide-border overflow-auto rounded-md border border-border bg-card">
                {catalogHits.map((h) => (
                  <li key={h.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-foreground">{h.description ?? h.style}</div>
                      <div className="truncate font-mono text-xs text-muted">
                        {h.style}
                        {h.discontinued ? ` · ${w.discontinued}` : ''}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-sm">{h.price == null ? '—' : formatMoney(h.price)}</span>
                    <button
                      type="button"
                      className={`${secondary} shrink-0`}
                      onClick={() => setPicked({ id: h.id, label: h.description ? `${h.style} · ${h.description}` : h.style })}
                    >
                      {w.choose}
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : null}
        </div>
      )}

      <label className="mt-3 block text-xs font-semibold text-text-secondary">
        {w.occasion}
        <input
          className={`${input} mt-1`}
          value={occasion}
          maxLength={WISH_OCCASION_MAX}
          placeholder={w.occasionPlaceholder}
          onChange={(e) => setOccasion(e.target.value)}
        />
      </label>
      <div className="mt-3 flex gap-2">
        <button type="button" className={primary} disabled={pending || !ready} onClick={save}>
          {pending ? w.saving : w.save}
        </button>
        <button type="button" className={secondary} disabled={pending} onClick={onDone}>
          {w.cancel}
        </button>
      </div>
    </div>
  )
}
