'use client'

/**
 * The header search: one box for the whole program (Eddy, 2026-11-28). Type
 * two letters or more ("eddy") and a panel opens under it with a tab per
 * area — POS, Pawns, Repairs, Customers, Inventory — each with its matches.
 * The search itself is globalSearchAction (src/lib/search/global-search.ts).
 *
 * Ctrl+K / ⌘K focuses it; Esc or a click outside closes the panel; a result
 * opens its record. Enter on the pickup QR of a ready-for-pickup email (a
 * scanner types its address) or a WO- number opens that online order
 * (parseScan → resolveScanAction, src/lib/store/pickup-code.ts).
 */

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { MagnifyingGlass, X } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { FOCUS } from '@/lib/ui/ledger'
import { formatMoney, shortDate } from '@/lib/format/money'
import { inventoryStatusLabel } from '@/lib/inventory/labels'
import { StatusBadge } from '@/components/repair/StatusBadge'
import { SaleStatusBadge } from '@/components/pos/Badges'
import { globalSearchAction, type GlobalSearchResult } from '@/lib/search/global-search'
import type { LoanStatus } from '@/types/database-aliases'
import { saleHref } from '@/lib/pos/sale-href'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { useRouter } from 'next/navigation'
import { parseScan } from '@/lib/labels/scan'
import { resolveScanAction } from '@/app/(staff)/scan-actions'

type Tab = 'pos' | 'pawns' | 'repairs' | 'customers' | 'inventory'
/** The order Eddy drew them in. */
const TABS: Tab[] = ['pos', 'pawns', 'repairs', 'customers', 'inventory']
const DEBOUNCE_MS = 250

export function GlobalSearch() {
  const { t } = useI18n()
  const ts = t.search
  const [q, setQ] = useState('')
  const [result, setResult] = useState<GlobalSearchResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<Tab | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  // Only the newest request may fill the panel.
  const seq = useRef(0)
  const router = useRouter()

  // A pickup code (QR address or WO- number) + Enter: open the order.
  async function openPickupCode(): Promise<void> {
    const code = q.trim()
    if (parseScan(code).kind !== 'online_order') return
    const hit = await resolveScanAction(code)
    if (hit.kind === 'online_order') {
      setQ('')
      setResult(null)
      setOpen(false)
      router.push(hit.href)
    }
  }

  // Search as the clerk types (debounced).
  useEffect(() => {
    const query = q.trim()
    if (query.length < 2) return
    const id = ++seq.current
    const timer = setTimeout(async () => {
      setLoading(true)
      try {
        const res = await globalSearchAction(query)
        if (id === seq.current) setResult(res)
      } catch {
        if (id === seq.current) setResult(null)
      } finally {
        if (id === seq.current) setLoading(false)
      }
    }, DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [q])

  // Ctrl+K / ⌘K focuses the box; a click outside closes the panel.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        inputRef.current?.focus()
        inputRef.current?.select()
        setOpen(true)
      }
    }
    function onDown(e: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mousedown', onDown)
    }
  }, [])

  const show = open && q.trim().length >= 2
  const current = result && result.query === q.trim() ? result : null
  const tabs = current ? TABS.filter((k) => current[k] != null) : []
  const count = (k: Tab) => current?.[k]?.rows.length ?? 0
  // The tab the clerk picked, else the first one with matches.
  const active: Tab | null =
    picked && tabs.includes(picked) ? picked : (tabs.find((k) => count(k) > 0) ?? tabs[0] ?? null)
  const total = tabs.reduce((n, k) => n + count(k), 0)

  function close() {
    setOpen(false)
  }

  function clear() {
    setQ('')
    setResult(null)
    setPicked(null)
    inputRef.current?.focus()
  }

  return (
    <div ref={boxRef} className="relative min-w-0 max-w-xl flex-1">
      <div className="relative">
        <MagnifyingGlass
          size={16}
          weight="bold"
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary"
        />
        <input
          ref={inputRef}
          type="search"
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setPicked(null)
            setOpen(true)
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setOpen(false)
              inputRef.current?.blur()
            } else if (e.key === 'Enter') {
              void openPickupCode()
            }
          }}
          placeholder={ts.placeholder}
          aria-label={ts.label}
          autoComplete="off"
          spellCheck={false}
          className={`h-10 w-full rounded-xl border border-border bg-background pl-9 pr-9 text-sm text-foreground outline-none placeholder:text-text-secondary focus:border-blue focus:bg-card [&::-webkit-search-cancel-button]:hidden ${FOCUS}`}
        />
        {q ? (
          <button
            type="button"
            onClick={clear}
            aria-label={ts.clear}
            title={ts.clear}
            className={`absolute right-2 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-text-secondary hover:text-foreground ${FOCUS}`}
          >
            <X size={14} weight="bold" />
          </button>
        ) : null}
      </div>

      {show ? (
        <div
          role="dialog"
          aria-label={ts.label}
          className="absolute left-0 top-full z-50 mt-2 w-[min(44rem,calc(100vw-1.5rem))] overflow-hidden rounded-xl border border-border bg-card shadow-lg"
        >
          {!current ? (
            <p className="px-4 py-5 text-sm text-text-secondary">{ts.searching}</p>
          ) : (
            <>
              <div role="tablist" className="flex overflow-x-auto border-b border-border">
                {tabs.map((k) => {
                  const on = k === active
                  const area = current[k]
                  return (
                    <button
                      key={k}
                      type="button"
                      role="tab"
                      aria-selected={on}
                      onClick={() => setPicked(k)}
                      className={`flex shrink-0 items-center gap-1.5 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors ${FOCUS} ${
                        on ? 'border-gold text-foreground' : 'border-transparent text-text-secondary hover:text-foreground'
                      }`}
                    >
                      {ts.tabs[k]}
                      <span
                        className={`rounded-full px-1.5 font-mono text-[11px] ${
                          count(k) > 0 ? 'bg-navy text-white' : 'bg-background text-text-secondary'
                        }`}
                      >
                        {count(k)}
                        {area?.more ? '+' : ''}
                      </span>
                    </button>
                  )
                })}
                {loading ? <span className="ml-auto self-center px-3 text-xs text-text-secondary">{ts.searching}</span> : null}
              </div>

              <div className="max-h-[60vh] overflow-y-auto">
                {total === 0 ? (
                  <p className="px-4 py-5 text-sm text-text-secondary">
                    {ts.nothing.replace('{q}', current.query)}
                  </p>
                ) : active ? (
                  <Results tab={active} result={current} onPick={close} />
                ) : null}
              </div>
            </>
          )}
        </div>
      ) : null}
    </div>
  )
}

/** A layaway's / repair's envelope number on a result row. */
function Envelope({ value, label }: { value: string; label: string }) {
  return (
    <span className="mr-1 rounded-md border border-border px-1.5 py-0.5 font-mono text-xs text-text-secondary">
      {label} {value}
    </span>
  )
}

/** The matches of one tab, each a link to its record. */
function Results({ tab, result, onPick }: { tab: Tab; result: GlobalSearchResult; onPick: () => void }) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  const ts = t.search
  const row = `flex items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-background ${FOCUS}`
  const q = encodeURIComponent(result.query)

  let body: React.ReactNode = null
  let seeAll: string | null = null
  if (tab === 'customers') {
    seeAll = `/customers?q=${q}`
    body = result.customers.rows.map((c) => (
      <Link key={c.id} href={`/customers/${c.id}`} onClick={onPick} className={row}>
        <span className="min-w-0 truncate font-semibold text-foreground">{c.name}</span>
        <span className="shrink-0 text-text-secondary">{[c.phone, c.email].filter(Boolean).join(' · ')}</span>
      </Link>
    ))
  } else if (tab === 'pawns' && result.pawns) {
    seeAll = `/pawn?q=${q}&status=all`
    body = result.pawns.rows.map((p) => (
      <Link key={p.id} href={`/pawn/${p.id}`} onClick={onPick} className={row}>
        <span className="min-w-0 truncate">
          <span className="font-mono font-bold text-foreground">{p.ticket_number}</span>{' '}
          <span className="text-foreground">{p.customer ?? '—'}</span>
        </span>
        <span className="flex shrink-0 items-center gap-3 text-text-secondary">
          <span className="font-mono text-foreground">{formatMoney(p.principal)}</span>
          <span>{loanStatusText(p.status, t)}</span>
          <span>{shortDate(p.created_at, timeZone)}</span>
        </span>
      </Link>
    ))
  } else if (tab === 'repairs' && result.repairs) {
    // Every status, and every technician's tickets (a repair tech's list
    // otherwise opens on their own) — the same tickets the panel searched.
    seeAll = `/repair?q=${q}&status=all&showAll=1`
    body = result.repairs.rows.map((r) => (
      <Link key={r.id} href={`/repair/${r.id}`} onClick={onPick} className={row}>
        <span className="min-w-0 truncate">
          <span className="font-mono font-bold text-foreground">{r.ticket_number}</span>{' '}
          {r.envelope ? <Envelope value={r.envelope} label={ts.envelope} /> : null}
          <span className="text-foreground">{r.customer ?? '—'}</span>{' '}
          <span className="text-text-secondary">· {r.title}</span>
        </span>
        <span className="flex shrink-0 items-center gap-3 text-text-secondary">
          <StatusBadge status={r.status} />
          <span>{shortDate(r.created_at, timeZone)}</span>
        </span>
      </Link>
    ))
  } else if (tab === 'pos' && result.pos) {
    // Sale history does not search envelope numbers; the Layaways list does.
    const needle = result.query.toLowerCase()
    const byEnvelope = result.pos.rows.some((s) => s.envelope?.toLowerCase().includes(needle))
    seeAll = byEnvelope ? `/pos/layaways?q=${q}&status=all` : `/pos/sales?q=${q}`
    body = result.pos.rows.map((s) => (
      <Link key={s.id} href={saleHref(s)} onClick={onPick} className={row}>
        <span className="min-w-0 truncate">
          <span className="font-mono font-bold text-foreground">{s.sale_number}</span>{' '}
          {s.envelope ? <Envelope value={s.envelope} label={ts.envelope} /> : null}
          <span className="text-foreground">{s.customer ?? ts.walkIn}</span>
        </span>
        <span className="flex shrink-0 items-center gap-3 text-text-secondary">
          <span className="font-mono text-foreground">{formatMoney(s.total)}</span>
          <SaleStatusBadge status={s.status} />
          <span>{shortDate(s.created_at, timeZone)}</span>
        </span>
      </Link>
    ))
  } else if (tab === 'inventory') {
    seeAll = `/inventory?q=${q}`
    body = result.inventory.rows.map((i) => (
      <Link key={i.id} href={`/inventory/${i.id}`} onClick={onPick} className={row}>
        <span className="min-w-0 truncate">
          <span className="font-mono font-bold text-foreground">{i.sku}</span>{' '}
          <span className="text-foreground">{i.description}</span>
        </span>
        <span className="flex shrink-0 items-center gap-3 text-text-secondary">
          {i.list_price != null ? <span className="font-mono text-foreground">{formatMoney(i.list_price)}</span> : null}
          <span>{inventoryStatusLabel(i.status as Parameters<typeof inventoryStatusLabel>[0], t)}</span>
        </span>
      </Link>
    ))
  }

  const area = result[tab]
  const empty = !area || area.rows.length === 0
  return (
    <div className="divide-y divide-border">
      {empty ? (
        <p className="px-4 py-5 text-sm text-text-secondary">
          {ts.nothingHere.replace('{q}', result.query).replace('{area}', ts.tabs[tab])}
        </p>
      ) : (
        body
      )}
      {!empty && seeAll ? (
        <Link href={seeAll} onClick={onPick} className={`block px-4 py-2.5 text-sm font-bold text-blue hover:underline ${FOCUS}`}>
          {ts.seeAll.replace('{area}', ts.tabs[tab])}
        </Link>
      ) : null}
    </div>
  )
}

/** A loan's state in the words of the Pawns list filters. */
function loanStatusText(s: LoanStatus, t: ReturnType<typeof useI18n>['t']): string {
  switch (s) {
    case 'redeemed':
      return t.pawn.list.filterRedeemed
    case 'forfeited':
      return t.pawn.list.filterForfeited
    case 'voided':
      return t.pawn.list.filterVoided
    default:
      return t.pawn.list.filterActive
  }
}
