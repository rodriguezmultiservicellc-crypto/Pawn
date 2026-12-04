'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, CashRegister, MagnifyingGlass, Plus, X } from '@phosphor-icons/react'
import { LayawayPayTogetherDialog } from '@/components/pos/LayawayPayTogetherDialog'
import type { PaymentType } from '@/lib/pos/payment-types'
import { LAYAWAY_PAY_TOGETHER_MAX } from '@/lib/validations/pos'
import { useI18n } from '@/lib/i18n/context'
import { LayawayStatusBadge } from '@/components/pos/Badges'
import type { LayawayStatus } from '@/types/database-aliases'

export type LayawayListRow = {
  id: string
  layaway_number: string
  /** The shop's envelope / tracking number (patches/0181), or null. */
  tracking_number: string | null
  customer_id: string | null
  customer_name: string
  status: LayawayStatus
  total_due: number
  paid_total: number
  balance_remaining: number
  first_payment_due: string | null
  final_due_date: string | null
  created_at: string
  /** The layaway, or the sale of one finished in Lightspeed (no plan here). */
  href: string
  customer_href: string | null
  /** Finished in Lightspeed, imported as a sale (rule 40). */
  imported: boolean
  /** Moved from Lightspeed (patches/0148): its receipt there. */
  lightspeed_receipt: string | null
}

export default function LayawayListContent({
  rows,
  statusFilter,
  dueWindow,
  customerFilter,
  search,
  counterReader = { reader: null, testMode: false },
  paymentTypes = [],
}: {
  /** The shop's card reader, for Pay selected (patches/0185). */
  counterReader?: { reader: { label: string | null } | null; testMode: boolean }
  /** The shop's active payment types (patches/0196). */
  paymentTypes?: PaymentType[]
  rows: LayawayListRow[]
  statusFilter: string
  dueWindow: string
  customerFilter: string
  /** The search box (customer name / phone / layaway #). */
  search: string
}) {
  const { t } = useI18n()
  const tl = t.pos.layaway
  const router = useRouter()
  const [query, setQuery] = useState(search)

  // Several layaways of ONE customer can be paid together (patches/0163).
  const [selected, setSelected] = useState<string[]>([])
  // What the dialog pays, fixed when it opens (the list refreshes under it).
  const [paying, setPaying] = useState<{ customerId: string; name: string; layaways: Array<{ id: string; layaway_number: string; balance_remaining: number }> } | null>(null)
  const payable = (r: LayawayListRow) => r.status === 'active' && !r.imported && !!r.customer_id && r.balance_remaining > 0
  const chosen = rows.filter((r) => selected.includes(r.id))
  const chosenCustomer = chosen[0]?.customer_id ?? null
  const chosenBalance = chosen.reduce((s, r) => s + Math.round(r.balance_remaining * 100), 0) / 100
  function toggle(r: LayawayListRow) {
    setSelected((cur) => (cur.includes(r.id) ? cur.filter((id) => id !== r.id) : [...cur, r.id]))
  }

  // "Due soon" is a view of its own: while it is on, no status tab is lit,
  // and clicking any status tab leaves it.
  const dueSoon = dueWindow === 'dueSoon7'
  const filterChips: Array<{ key: string; label: string; active: boolean }> = [
    {
      key: 'all',
      label: t.pos.layaway.filtersAll,
      active: !dueSoon && statusFilter === 'all',
    },
    {
      key: 'active',
      label: t.pos.layaway.filtersActive,
      active: !dueSoon && statusFilter === 'active',
    },
    {
      key: 'completed',
      label: t.pos.layaway.filtersCompleted,
      active: !dueSoon && statusFilter === 'completed',
    },
    {
      key: 'cancelled',
      label: t.pos.layaway.filtersCancelled,
      active: !dueSoon && statusFilter === 'cancelled',
    },
    {
      key: 'defaulted',
      label: t.pos.layaway.filtersDefaulted,
      active: !dueSoon && statusFilter === 'defaulted',
    },
  ]

  function buildHref(opts: {
    status?: string
    due?: string
    q?: string
  }): string {
    const params = new URLSearchParams()
    if (opts.status && opts.status !== 'active')
      params.set('status', opts.status)
    if (opts.due && opts.due !== 'all') params.set('due', opts.due)
    if (customerFilter) params.set('customer', customerFilter)
    const q = opts.q ?? search
    if (q) params.set('q', q)
    const qs = params.toString()
    return `/pos/layaways${qs ? `?${qs}` : ''}`
  }

  return (
    <div className="space-y-5">
      {/* Same header as Sale history (Eddy, 2026-12-01: "make them the same"). */}
      <div className="flex items-center gap-3">
        <Link
          href="/sessions"
          className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground"
        >
          <ArrowLeft size={14} weight="bold" />
          {t.pos.backToList}
        </Link>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold">{t.pos.layaway.title}</h1>
        <Link
          href="/pos/sales/new"
          className="inline-flex items-center gap-1 rounded-xl bg-gold px-4 py-2 font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg"
        >
          <Plus size={16} weight="bold" />
          {t.nav.newSale}
        </Link>
      </div>

      <div className="flex flex-wrap gap-2">
        {filterChips.map((chip) => (
          <Link
            key={chip.key}
            href={buildHref({ status: chip.key })}
            aria-current={chip.active ? 'page' : undefined}
            className={`rounded-full border px-3 py-1 text-xs ${
              chip.active
                ? 'border-gold bg-gold text-navy'
                : 'border-border bg-card text-foreground hover:bg-background hover:text-foreground'
            }`}
          >
            {chip.label}
          </Link>
        ))}
        <Link
          // Click again to switch it off (back to Active).
          href={buildHref({ status: 'active', due: dueSoon ? 'all' : 'dueSoon7' })}
          aria-current={dueSoon ? 'page' : undefined}
          className={`rounded-full border px-3 py-1 text-xs ${
            dueSoon
              ? 'border-warning bg-warning/10 text-warning'
              : 'border-border bg-card text-foreground hover:bg-background hover:text-foreground'
          }`}
        >
          {t.pos.layaway.filtersDueSoon}
        </Link>
      </div>

      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault()
          setSelected([])
          router.push(buildHref({ status: statusFilter, due: dueWindow, q: query.trim() }))
        }}
        className="flex flex-wrap items-center gap-2"
      >
        <label className="relative block w-full max-w-md">
          <span className="sr-only">{tl.searchPlaceholder}</span>
          <MagnifyingGlass size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tl.searchPlaceholder}
            className="block w-full rounded-xl border border-border bg-card py-2 pl-9 pr-3 text-sm text-foreground outline-none focus:border-blue"
          />
        </label>
        <button type="submit" className="rounded-xl bg-navy px-4 py-2 text-sm font-semibold text-white hover:brightness-110">
          {tl.search}
        </button>
        {search ? (
          <Link
            href={buildHref({ status: statusFilter, due: dueWindow, q: '' })}
            onClick={() => { setQuery(''); setSelected([]) }}
            className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground"
          >
            <X size={14} weight="bold" />
            {tl.clearSearch}
          </Link>
        ) : null}
      </form>

      {chosen.length > 0 ? (
        <div className="sticky top-2 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gold/50 bg-card px-4 py-3 shadow-lg">
          <span className="text-sm text-foreground">
            {tl.selectedBar
              .replace('{n}', String(chosen.length))
              .replace('{name}', chosen[0].customer_name)
              .replace('{amount}', fmtMoney(chosenBalance))}
          </span>
          <span className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelected([])}
              className="rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-background"
            >
              {tl.clearSelection}
            </button>
            <button
              type="button"
              onClick={() =>
                chosenCustomer &&
                setPaying({
                  customerId: chosenCustomer,
                  name: chosen[0].customer_name,
                  layaways: chosen.map((r) => ({ id: r.id, layaway_number: r.layaway_number, balance_remaining: r.balance_remaining })),
                })
              }
              className="inline-flex items-center gap-1 rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg"
            >
              <CashRegister size={16} weight="bold" />
              {tl.paySelected}
            </button>
          </span>
        </div>
      ) : null}

      {rows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-background/40 p-12 text-center text-sm text-muted">
          {statusFilter === 'all' && dueWindow === 'all'
            ? t.pos.layaway.empty
            : t.pos.layaway.emptyForFilter}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted">
                <th className="w-8 px-3 py-2"><span className="sr-only">{tl.selectToPay}</span></th>
                <th className="px-3 py-2">{t.pos.layaway.layawayNumber}</th>
                <th className="px-3 py-2">{t.envelope.column}</th>
                <th className="px-3 py-2">{t.pos.sale.customer}</th>
                <th className="px-3 py-2 text-right">{t.pos.sale.total}</th>
                <th className="px-3 py-2 text-right">
                  {t.pos.layaway.paidTotal}
                </th>
                <th className="px-3 py-2 text-right">
                  {t.pos.layaway.balanceRemaining}
                </th>
                <th className="px-3 py-2">{t.pos.layaway.nextDue}</th>
                <th className="px-3 py-2">{t.repair.list.status}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={`border-b border-border/60 ${selected.includes(r.id) ? 'bg-gold/5' : ''}`}>
                  <td className="px-3 py-2">
                    {payable(r) ? (
                      <input
                        type="checkbox"
                        checked={selected.includes(r.id)}
                        disabled={
                          !selected.includes(r.id) &&
                          ((chosenCustomer != null && chosenCustomer !== r.customer_id) || selected.length >= LAYAWAY_PAY_TOGETHER_MAX)
                        }
                        title={chosenCustomer != null && chosenCustomer !== r.customer_id ? tl.otherCustomer : undefined}
                        aria-label={tl.selectOne.replace('{n}', r.layaway_number)}
                        onChange={() => toggle(r)}
                        className="h-4 w-4 accent-gold disabled:opacity-30"
                      />
                    ) : null}
                  </td>
                  <td className="px-3 py-2 font-mono text-xs text-foreground">
                    <Link
                      href={r.href}
                      className="hover:underline"
                    >
                      {r.layaway_number}
                    </Link>
                    {r.imported ? (
                      <span className="ml-1 font-sans text-[11px] text-muted">· {t.pos.layaway.fromLightspeed}</span>
                    ) : null}
                    {r.lightspeed_receipt ? (
                      <span className="block font-sans text-[11px] text-muted">
                        {t.pos.layaway.lightspeedShort.replace('{n}', r.lightspeed_receipt)}
                      </span>
                    ) : null}
                  </td>
                  {/* The envelope / tracking number (patches/0181), big enough to read across the counter. */}
                  <td className="whitespace-nowrap px-3 py-2">
                    {r.tracking_number ? (
                      <Link href={r.href} className="font-mono text-lg font-bold text-foreground hover:underline">
                        {r.tracking_number}
                      </Link>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 text-foreground">
                    {r.customer_href ? (
                      <Link
                        href={r.customer_href}
                        className="hover:underline"
                      >
                        {r.customer_name}
                      </Link>
                    ) : (
                      <span className="text-text-secondary">{r.customer_name}</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-foreground">
                    {fmtMoney(r.total_due)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-foreground">
                    {fmtMoney(r.paid_total)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-foreground">
                    {fmtMoney(r.balance_remaining)}
                  </td>
                  <td className="px-3 py-2 font-mono text-xs text-muted">
                    {r.first_payment_due ?? '—'}
                  </td>
                  <td className="px-3 py-2">
                    <LayawayStatusBadge status={r.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {paying ? (
        <LayawayPayTogetherDialog
          customerId={paying.customerId}
          customerName={paying.name}
          layaways={paying.layaways}
          onClose={() => setPaying(null)}
          onPaid={() => { setSelected([]); router.refresh() }}
          reader={counterReader.reader}
          testMode={counterReader.testMode}
          paymentTypes={paymentTypes}
        />
      ) : null}
    </div>
  )
}

function fmtMoney(v: number): string {
  if (!isFinite(v)) return '—'
  return v.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
  })
}
