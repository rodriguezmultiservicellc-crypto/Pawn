'use client'

import { useState } from 'react'
import Link from 'next/link'
import {
  CashRegister,
  Plus,
  ShoppingBag,
  ArrowsClockwise,
  Receipt,
} from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import {
  RegisterStatusBadge,
  SaleStatusBadge,
} from '@/components/pos/Badges'
import { OpenRegisterDialog } from '@/components/pos/OpenRegisterDialog'
import { DrawerCashBreakdown } from '@/components/pos/DrawerCashBreakdown'
import type { DrawerCashLines, DrawerTender } from '@/lib/pos/drawer-cash-lines'
import type { CashSource } from '@/lib/pos/registers'
import { openRegisterAction } from './actions'
import type { SaleKind, SaleStatus } from '@/types/database-aliases'
import { saleHref } from '@/lib/pos/sale-href'
import { shopDateTime } from '@/lib/pos/receipt-thermal'

/** One register on the POS page (patches/0189). */
export type PosRegisterCard = {
  id: string
  name: string
  sources: CashSource[]
  open: {
    session_id: string
    opened_at: string
    opening_cash: number
    /** Its cash lines since it opened (its sources only). */
    cash: DrawerCashLines
    expected: Record<DrawerTender, number>
  } | null
  /** The float its last close left in the drawer: tomorrow's opening. */
  last_float: number
}

export type PosRecentClose = {
  session_id: string
  register_name: string
  closure_number: number | null
  closed_at: string | null
  variance: number | null
}

export type PosHomeRecentSale = {
  id: string
  layaway_id: string | null
  sale_number: string
  sale_kind: SaleKind
  status: SaleStatus
  total: number
  paid_total: number
  completed_at: string | null
  created_at: string
  customer_id: string | null
  customer_name: string | null
}

export default function PosHomeContent({
  registers,
  recentCloses,
  recentSales,
  timezone,
}: {
  registers: PosRegisterCard[]
  recentCloses: PosRecentClose[]
  recentSales: PosHomeRecentSale[]
  timezone: string
}) {
  const { t } = useI18n()
  const [opening, setOpening] = useState<PosRegisterCard | null>(null)
  // A sale needs the drawer that takes POS money.
  const posOpen = registers.some((r) => r.sources.includes('pos') && r.open)

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">{t.pos.title}</h1>
          <p className="text-sm text-muted">{t.pos.subtitle}</p>
        </div>
        <div className="flex items-center gap-2">
          {posOpen ? (
            <Link
              href="/pos/sales/new"
              className="inline-flex items-center gap-1 rounded-md bg-gold px-3 py-2 text-sm font-medium text-navy hover:bg-gold-2"
            >
              <Plus size={14} weight="bold" />
              {t.pos.register.newSale}
            </Link>
          ) : null}
          <Link
            href="/pos/layaways"
            className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-background hover:text-foreground"
          >
            <ShoppingBag size={14} weight="bold" />
            {t.pos.layaway.list}
          </Link>
        </div>
      </header>

      <div className={`grid grid-cols-1 gap-4 ${registers.length > 1 ? 'xl:grid-cols-2' : ''}`}>
        {registers.map((r) => (
          <RegisterPanel key={r.id} register={r} timezone={timezone} onOpen={() => setOpening(r)} />
        ))}
      </div>

      {recentCloses.length > 0 ? <RecentClosesPanel rows={recentCloses} timezone={timezone} /> : null}

      <RecentSalesPanel rows={recentSales} />

      {opening ? (
        <OpenRegisterDialog
          registerId={opening.id}
          registerName={opening.name}
          defaultOpeningCash={opening.last_float}
          onClose={() => setOpening(null)}
          onSubmit={openRegisterAction}
        />
      ) : null}
    </div>
  )
}

function RegisterPanel({
  register,
  timezone,
  onOpen,
}: {
  register: PosRegisterCard
  timezone: string
  onOpen: () => void
}) {
  const { t } = useI18n()
  const tr = t.registers
  const o = register.open
  return (
    <section
      className={`rounded-xl border p-4 ${o ? 'border-border bg-card' : 'border-warning/30 bg-warning/5'}`}
    >
      <header className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
          <CashRegister size={18} weight="regular" />
          {register.name}
        </h2>
        <RegisterStatusBadge status={o ? 'open' : 'closed'} />
      </header>
      <p className="mb-3 text-xs text-muted">
        {tr.takes}: {register.sources.map((s) => tr.sources[s]).join(' · ')}
      </p>
      {o ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label={t.pos.register.openedAt} value={shopDateTime(o.opened_at, timezone)} />
            <Stat label={t.pos.register.openingCash} value={fmtMoney(o.opening_cash)} />
            <Stat label={tr.tenders.card} value={fmtMoney(o.expected.card)} />
            <Stat label={tr.expectedCash} value={fmtMoney(o.expected.cash)} />
          </div>
          <div className="mt-4 max-w-xl">
            <DrawerCashBreakdown cash={o.cash} />
          </div>
          <div className="mt-4">
            <Link
              href={`/pos/registers/${o.session_id}`}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-3 py-2 text-sm font-medium text-foreground hover:bg-background"
            >
              <CashRegister size={14} weight="bold" />
              {tr.closeRegister}
            </Link>
          </div>
        </>
      ) : (
        <div className="text-center">
          <p className="text-sm text-muted">{t.pos.register.notOpenBody}</p>
          <button
            type="button"
            onClick={onOpen}
            className="mt-3 inline-flex items-center gap-1 rounded-md bg-gold px-4 py-2 text-sm font-medium text-navy hover:bg-gold-2"
          >
            <CashRegister size={14} weight="bold" />
            {tr.openRegister}
          </button>
        </div>
      )}
    </section>
  )
}

function RecentClosesPanel({ rows, timezone }: { rows: PosRecentClose[]; timezone: string }) {
  const { t } = useI18n()
  const tr = t.registers
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card">
      <header className="flex items-center gap-2 border-b border-border px-3 py-2 text-sm font-semibold text-foreground">
        <Receipt size={14} weight="regular" />
        {tr.recentCloses}
      </header>
      <ul className="divide-y divide-border">
        {rows.map((r) => (
          <li key={r.session_id}>
            <Link
              href={`/pos/registers/${r.session_id}`}
              className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-background"
            >
              <span className="font-mono text-xs text-foreground">#{r.closure_number ?? '—'}</span>
              <span className="font-medium text-foreground">{r.register_name}</span>
              <span className="min-w-0 flex-1 truncate text-xs text-muted">
                {r.closed_at ? shopDateTime(r.closed_at, timezone) : ''}
              </span>
              {r.variance != null ? (
                <span
                  className={`font-mono text-xs ${Math.abs(r.variance) < 0.005 ? 'text-success' : 'text-danger'}`}
                >
                  {fmtMoney(r.variance)}
                </span>
              ) : null}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

function RecentSalesPanel({ rows }: { rows: PosHomeRecentSale[] }) {
  const { t } = useI18n()
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card">
      <header className="flex items-center justify-between border-b border-border px-3 py-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <ArrowsClockwise size={14} weight="regular" />
          {t.pos.register.todaySales}
        </h2>
        <Link href="/pos/sales" className="text-xs text-blue hover:underline">
          {t.nav.saleHistory}
        </Link>
      </header>
      {rows.length === 0 ? (
        <div className="px-3 py-6 text-center text-sm text-muted">
          {t.dashboard.none}
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((r) => (
            <li key={r.id}>
              <Link
                href={saleHref(r)}
                className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-background"
              >
                <div className="font-mono text-xs text-foreground">{r.sale_number}</div>
                <div className="min-w-0 flex-1 truncate text-xs text-muted">
                  {r.customer_name ?? t.pos.sale.anonymous}
                </div>
                <div className="font-mono text-xs text-foreground">
                  {fmtMoney(r.total)}
                </div>
                <SaleStatusBadge status={r.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs uppercase tracking-wide text-muted">{label}</div>
      <div className="font-mono text-sm text-foreground">{value}</div>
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
