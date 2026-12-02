'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { ArrowRight, Storefront } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { formatMoney, formatNumber } from '@/lib/format/money'
import { switchTenantAction } from '@/lib/tenant-switch-action'
import type { StoreSnapshot } from '@/lib/portfolio/server'

type Totals = Pick<
  StoreSnapshot,
  'salesToday' | 'salesMonth' | 'salesYear' | 'principalOut' | 'openLoans' | 'interestMonth' | 'pawnsMonth' | 'pawnsMonthPrincipal'
>

export default function AllStoresContent({
  stores,
  activeTenantId,
}: {
  stores: StoreSnapshot[]
  activeTenantId: string | null
}) {
  const { t } = useI18n()
  const a = t.allStores
  const [opening, setOpening] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [, start] = useTransition()

  const total = stores.reduce<Totals>(
    (acc, s) => ({
      salesToday: acc.salesToday + s.salesToday,
      salesMonth: acc.salesMonth + s.salesMonth,
      salesYear: acc.salesYear + s.salesYear,
      principalOut: acc.principalOut + s.principalOut,
      openLoans: acc.openLoans + s.openLoans,
      interestMonth: acc.interestMonth + s.interestMonth,
      pawnsMonth: acc.pawnsMonth + s.pawnsMonth,
      pawnsMonthPrincipal: acc.pawnsMonthPrincipal + s.pawnsMonthPrincipal,
    }),
    { salesToday: 0, salesMonth: 0, salesYear: 0, principalOut: 0, openLoans: 0, interestMonth: 0, pawnsMonth: 0, pawnsMonthPrincipal: 0 },
  )
  const someManaged = stores.some((s) => s.access === 'manager')

  function open(id: string) {
    setError(null)
    setOpening(id)
    start(async () => {
      const res = await switchTenantAction(id)
      if (!res.ok) {
        setOpening(null)
        setError(a.switchFailed)
        return
      }
      // Full navigation so every server read runs against the new store.
      window.location.href = '/dashboard'
    })
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl font-bold text-foreground">{a.title}</h1>
        <p className="mt-1 text-sm text-muted">{a.subtitle}</p>
        {someManaged ? <p className="mt-1 text-xs text-muted">{a.managerNote}</p> : null}
        <Link href="/reports/cross-shop" className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-blue hover:underline">
          {t.reports.crossShop.title} <ArrowRight size={12} weight="bold" />
        </Link>
      </header>

      {error ? <div className="rounded-xl border border-danger/30 bg-danger/5 p-3 text-sm text-danger">{error}</div> : null}

      {/* Totals across stores */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label={a.salesToday} value={formatMoney(total.salesToday)} />
        <Tile label={a.salesMonth} value={formatMoney(total.salesMonth)} sub={`${a.salesYear}: ${formatMoney(total.salesYear)}`} />
        <Tile label={a.principalOut} value={formatMoney(total.principalOut)} sub={a.openLoans.replace('{n}', formatNumber(total.openLoans))} />
        <Tile
          label={a.interestMonth}
          value={formatMoney(total.interestMonth)}
          sub={`${a.pawnsMonth}: ${a.pawnsMonthLine.replace('{n}', formatNumber(total.pawnsMonth)).replace('{amount}', formatMoney(total.pawnsMonthPrincipal))}`}
        />
      </div>

      {/* One card per store */}
      <div className="grid gap-4 lg:grid-cols-2">
        {stores.map((s) => {
          const here = s.id === activeTenantId
          return (
            <section key={s.id} className="rounded-xl border border-border bg-card p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="flex items-center gap-2 truncate text-base font-bold text-foreground">
                    <Storefront size={18} className="shrink-0 text-navy" /> {s.name}
                  </h2>
                  <p className="mt-0.5 text-xs text-muted">
                    {s.access === 'owner' ? a.accessOwner : a.accessManager} · {a.asOf.replace('{date}', s.today)}
                  </p>
                </div>
                {here ? (
                  <span className="shrink-0 rounded-md bg-success/10 px-2 py-1 text-xs font-semibold text-success">{a.current}</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => open(s.id)}
                    disabled={opening !== null}
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-gold px-3 py-1.5 text-xs font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50"
                  >
                    {opening === s.id ? a.opening : a.open} <ArrowRight size={12} weight="bold" />
                  </button>
                )}
              </div>

              <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
                <Metric label={a.salesToday} value={formatMoney(s.salesToday)} />
                <Metric label={a.salesMonth} value={formatMoney(s.salesMonth)} sub={a.salesCount.replace('{n}', formatNumber(s.salesCountMonth))} />
                <Metric label={a.principalOut} value={formatMoney(s.principalOut)} sub={a.openLoans.replace('{n}', formatNumber(s.openLoans))} />
                <Metric label={a.interestMonth} value={formatMoney(s.interestMonth)} />
                <Metric
                  label={a.pawnsMonth}
                  value={a.pawnsMonthLine.replace('{n}', formatNumber(s.pawnsMonth)).replace('{amount}', formatMoney(s.pawnsMonthPrincipal))}
                />
                <Metric
                  label={a.layaways}
                  value={a.layawayLine.replace('{n}', formatNumber(s.activeLayaways)).replace('{amount}', formatMoney(s.layawayBalance))}
                />
                <Metric label={a.openRepairs} value={formatNumber(s.openRepairs)} />
                <Metric label={a.available} value={formatNumber(s.availableItems)} />
              </dl>
            </section>
          )
        })}
      </div>
    </div>
  )
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="text-sm font-semibold text-text-secondary">{label}</div>
      <div className="mt-2 font-mono text-2xl font-bold text-foreground">{value}</div>
      {sub ? <div className="mt-1 text-xs text-muted">{sub}</div> : null}
    </div>
  )
}

function Metric({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="font-mono font-semibold text-foreground">{value}</dd>
      {sub ? <dd className="text-[11px] text-muted">{sub}</dd> : null}
    </div>
  )
}
