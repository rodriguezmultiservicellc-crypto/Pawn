'use client'

import { useActionState, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
  ArrowClockwise,
  ArrowLeft,
  CheckCircle,
  Eye,
  EyeSlash,
  XCircle,
} from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { formatMoney, shortDateTime } from '@/lib/format/money'
import StalePriceBanner from '@/components/inventory/StalePriceBanner'
import type { SpotFreshness } from '@/lib/spot-prices/staleness'
import { pctLabel } from '@/components/buy/EntryModeToggle'
import {
  refreshSpotPricesAction,
  saveDashboardDisplayPctAction,
  saveSpotOverrideAction,
  type DisplayPctState,
  saveSpotSellRateAction,
  type RefreshNowState,
  type SaveOverrideState,
} from './actions'
import type {
  MetalPurity,
  MetalType,
  SpotPriceFetchRow,
} from '@/types/database-aliases'
import { useShopTimeZone } from '@/lib/format/shop-time-context'

const HIDDEN_KEY = 'pawn.spot-prices.hidden'

function cardKey(metal: MetalType, purity: MetalPurity): string {
  return `${metal}::${purity}`
}

function readPersistedHidden(): string[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(HIDDEN_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as string[]) : []
  } catch {
    return []
  }
}

export type SpotPriceCard = {
  metal_type: MetalType
  purity: MetalPurity
  /** Strings come back from supabase numeric columns. */
  price_per_gram: string | null
  price_per_troy_oz: string | null
  currency: string
  source: string | null
  fetched_at: string | null
  /** Tenant pay-rate multiplier, default '1.0000'. */
  multiplier: string
  /** Tenant sell-rate multiplier (patches/0065); null = not configured. */
  sell_multiplier: string | null
}

export type SpotPriceHistoryPoint = {
  metal_type: MetalType
  purity: MetalPurity
  fetched_at: string
  price_per_gram: string
}

export type SpotPriceOverrideTuple = {
  metal_type: MetalType
  purity: MetalPurity
  multiplier: string
  sell_multiplier: string | null
}

/**
 * What the shop actually pays per gram for a card: spot × its pay-rate
 * override. Returned alongside the raw spot so the card can show BOTH —
 * the 0.6000 badge on 18k used to sit next to the unadjusted spot price,
 * which read as if the price itself were wrong.
 */
function payRate(card: SpotPriceCard): {
  spotPerGram: number | null
  multiplier: number
  overrideActive: boolean
  payPerGram: number | null
  /** Sell side (brief Phase 3): null until a sell rate is configured. */
  sellMultiplier: number | null
  sellPerGram: number | null
} {
  const spotPerGram = card.price_per_gram ? Number(card.price_per_gram) : null
  const m = Number(card.multiplier)
  const multiplier = Number.isFinite(m) ? m : 1
  const overrideActive = multiplier !== 1
  const payPerGram =
    spotPerGram == null ? null : Math.round(spotPerGram * multiplier * 10000) / 10000
  const s = card.sell_multiplier == null ? NaN : Number(card.sell_multiplier)
  const sellMultiplier = Number.isFinite(s) ? s : null
  const sellPerGram =
    spotPerGram == null || sellMultiplier == null
      ? null
      : Math.round(spotPerGram * sellMultiplier * 10000) / 10000
  return { spotPerGram, multiplier, overrideActive, payPerGram, sellMultiplier, sellPerGram }
}

export default function SpotPricesContent({
  cards,
  history,
  overrides,
  canRefresh,
  canEditRates,
  freshness,
  fetchLog,
  displayPct,
  canEditDisplay,
}: {
  cards: SpotPriceCard[]
  history: SpotPriceHistoryPoint[]
  overrides: SpotPriceOverrideTuple[]
  canRefresh: boolean
  /** 'inventory.spot_rates': without it the rates are shown, not edited. */
  canEditRates: boolean
  freshness: SpotFreshness
  fetchLog: SpotPriceFetchRow[]
  /** Dashboard strip display fraction (0083); 1 = spot. */
  displayPct: number
  canEditDisplay: boolean
}) {
  const { t } = useI18n()

  // Hidden card list, persisted in localStorage so each operator can
  // tailor what they want to see without it being stored server-side.
  const [hidden, setHidden] = useState<Set<string>>(
    () => new Set(readPersistedHidden()),
  )

  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      window.localStorage.setItem(HIDDEN_KEY, JSON.stringify(Array.from(hidden)))
    } catch {
      // ignore — quota / private mode etc.
    }
  }, [hidden])

  const toggleHidden = (key: string) => {
    setHidden((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const showAll = () => setHidden(new Set())

  // Featured "headline" — 24K pure gold per oz. Always rendered if we have
  // a row for it, regardless of the hidden set (it's the anchor price).
  const headline =
    cards.find(
      (c) => c.metal_type === 'gold' && c.purity === 'pure_24k',
    ) ?? null

  const visibleCards = cards.filter(
    (c) => !hidden.has(cardKey(c.metal_type, c.purity)),
  )
  const hiddenCards = cards.filter((c) =>
    hidden.has(cardKey(c.metal_type, c.purity)),
  )

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <Link
          href="/inventory"
          className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground"
        >
          <ArrowLeft size={14} weight="bold" />
          {t.spotPrices.backToInventory}
        </Link>
        {canRefresh ? <RefreshNowButton /> : null}
      </div>

      <div>
        <h1 className="font-display text-2xl font-bold">{t.spotPrices.title}</h1>
        <p className="mt-1 text-sm text-muted">{t.spotPrices.subtitle}</p>
      </div>

      <StalePriceBanner freshness={freshness} showOpenLink={false} />

      {headline ? <HeadlinePanel card={headline} /> : null}

      <SpotGrid
        cards={visibleCards}
        history={history}
        hidden={hidden}
        onToggleHidden={toggleHidden}
      />

      {hiddenCards.length > 0 ? (
        <HiddenPanel
          cards={hiddenCards}
          onUnhide={toggleHidden}
          onShowAll={showAll}
        />
      ) : null}

      <OverridesPanel overrides={overrides} canEdit={canEditRates} />

      {canEditDisplay ? <DashboardDisplayPanel initial={displayPct} /> : null}

      <FetchLogPanel rows={fetchLog} />
    </div>
  )
}

/**
 * Featured 24K-gold-per-oz panel rendered above the per-purity grid.
 * The "anchor price" most operators glance at first thing in the
 * morning to decide pawn buy rates. Always visible — not part of the
 * hidden-cards toggle.
 */
function HeadlinePanel({ card }: { card: SpotPriceCard }) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  const perOz = card.price_per_troy_oz ? Number(card.price_per_troy_oz) : null
  const { spotPerGram, multiplier, overrideActive, payPerGram } = payRate(card)

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-gradient-to-br from-canvas to-cloud/40 p-6">
      <div className="flex flex-col items-center text-center">
        <div className="text-xs font-bold uppercase tracking-widest text-muted">
          {t.spotPrices.metals.gold}
          {' · '}
          {t.spotPrices.purities.pure_24k}
        </div>
        <div className="mt-2 font-mono text-5xl font-bold tabular-nums text-foreground md:text-6xl">
          {perOz == null ? '—' : formatMoney(perOz)}
        </div>
        <div className="mt-1 text-sm text-muted">
          {t.spotPrices.perOz}
          {spotPerGram != null ? (
            <span className="ml-3 font-mono text-xs">
              ({formatMoney(spotPerGram)} {t.spotPrices.perGram})
            </span>
          ) : null}
        </div>
        {overrideActive && payPerGram != null ? (
          <div className="mt-2 text-sm">
            <span className="text-muted">{t.spotPrices.youPay}: </span>
            <span className="font-mono font-bold text-foreground">
              {formatMoney(payPerGram)} {t.spotPrices.perGram}
            </span>
            <PayRateBadge multiplier={multiplier} />
          </div>
        ) : null}
        <div className="mt-2 flex items-center gap-2 text-[11px] text-muted">
          {card.fetched_at ? (
            <span>
              {t.spotPrices.lastFetched}: {shortDateTime(card.fetched_at, timeZone)}
            </span>
          ) : (
            <span>{t.spotPrices.neverFetched}</span>
          )}
          {card.source ? (
            <span className="font-mono text-muted/80">({card.source})</span>
          ) : null}
        </div>
      </div>
    </div>
  )
}

/** "Pay rate 60%" — what the override badge means, said plainly. */
function PayRateBadge({ multiplier }: { multiplier: number }) {
  const { t } = useI18n()
  return (
    <span className="ml-2 rounded-md bg-warning/10 px-2 py-0.5 font-mono text-xs text-warning">
      {t.spotPrices.payRateBadge.replace('{pct}', pctLabel(multiplier))}
    </span>
  )
}

/** "Sell rate 105%" — the counter's selling price as a share of spot. */
function SellRateBadge({ multiplier }: { multiplier: number }) {
  const { t } = useI18n()
  return (
    <span className="ml-2 rounded-md bg-info/10 px-2 py-0.5 font-mono text-xs text-info">
      {t.spotPrices.sellRateBadge.replace('{pct}', pctLabel(multiplier))}
    </span>
  )
}

function HiddenPanel({
  cards,
  onUnhide,
  onShowAll,
}: {
  cards: SpotPriceCard[]
  onUnhide: (key: string) => void
  onShowAll: () => void
}) {
  const { t } = useI18n()
  return (
    <div className="rounded-lg border border-dashed border-border bg-card/60 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs text-muted">
          {t.spotPrices.hiddenCount.replace('{count}', String(cards.length))}{' '}
          <span className="text-muted/60">{t.spotPrices.hiddenClickToShow}</span>
        </div>
        <button
          type="button"
          onClick={onShowAll}
          className="text-xs font-medium text-gold hover:underline"
        >
          {t.spotPrices.showAll}
        </button>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {cards.map((c) => {
          const key = cardKey(c.metal_type, c.purity)
          return (
            <button
              key={key}
              type="button"
              onClick={() => onUnhide(key)}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2 py-0.5 text-[11px] text-foreground hover:bg-background"
              title={t.spotPrices.showCard}
            >
              <Eye size={10} weight="bold" className="text-muted" />
              {t.spotPrices.metals[c.metal_type] ?? c.metal_type}
              {' · '}
              {t.spotPrices.purities[c.purity] ?? c.purity}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function RefreshNowButton() {
  const { t } = useI18n()
  const [state, action, pending] = useActionState<RefreshNowState, FormData>(
    refreshSpotPricesAction,
    {},
  )
  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <button
        type="submit"
        disabled={pending}
        className="inline-flex items-center gap-2 rounded-md bg-gold px-3 py-1.5 text-sm text-navy font-medium hover:bg-gold-2 disabled:opacity-50"
      >
        <ArrowClockwise size={14} weight="bold" />
        {pending ? t.spotPrices.refreshing : t.spotPrices.refreshNow}
      </button>
      {state.summary ? (
        <span
          className={`max-w-md text-right font-mono text-xs ${
            state.summary.ok ? 'text-muted' : 'text-danger'
          }`}
        >
          {state.summary.ok
            ? t.spotPrices.refreshOk
                .replace('{source}', state.summary.source ?? '—')
                .replace('{inserted}', String(state.summary.inserted))
            : (state.error ?? t.spotPrices.refreshFailed)}
        </span>
      ) : null}
    </form>
  )
}

function SpotGrid({
  cards,
  history,
  hidden,
  onToggleHidden,
}: {
  cards: SpotPriceCard[]
  history: SpotPriceHistoryPoint[]
  hidden: Set<string>
  onToggleHidden: (key: string) => void
}) {
  const { t } = useI18n()
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {cards.map((card) => (
        <SpotCard
          key={`${card.metal_type}::${card.purity}`}
          card={card}
          history={history}
          isHidden={hidden.has(cardKey(card.metal_type, card.purity))}
          onToggleHidden={() =>
            onToggleHidden(cardKey(card.metal_type, card.purity))
          }
        />
      ))}
      {cards.length === 0 ? (
        <div className="col-span-full rounded-xl border border-border bg-card p-6 text-center text-sm text-muted">
          {t.spotPrices.noPrices}
        </div>
      ) : null}
    </div>
  )
}

function SpotCard({
  card,
  history,
  isHidden,
  onToggleHidden,
}: {
  card: SpotPriceCard
  history: SpotPriceHistoryPoint[]
  isHidden: boolean
  onToggleHidden: () => void
}) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  const points = useMemo(
    () =>
      history.filter(
        (h) => h.metal_type === card.metal_type && h.purity === card.purity,
      ),
    [history, card.metal_type, card.purity],
  )

  const perOz = card.price_per_troy_oz ? Number(card.price_per_troy_oz) : null
  const { spotPerGram, multiplier, overrideActive, payPerGram, sellMultiplier, sellPerGram } =
    payRate(card)
  const toggleLabel = isHidden ? t.spotPrices.showCard : t.spotPrices.hideCard

  return (
    <div className="group relative rounded-xl border border-border bg-card p-4">
      <button
        type="button"
        onClick={onToggleHidden}
        className="absolute right-2 top-2 inline-flex h-6 w-6 items-center justify-center rounded-md text-muted/50 opacity-0 transition hover:bg-background hover:text-foreground focus:opacity-100 group-hover:opacity-100"
        title={toggleLabel}
        aria-label={toggleLabel}
      >
        {isHidden ? (
          <Eye size={12} weight="bold" />
        ) : (
          <EyeSlash size={12} weight="bold" />
        )}
      </button>

      <div className="flex items-baseline justify-between pr-6">
        <div>
          <div className="text-xs uppercase tracking-wide text-muted">
            {t.spotPrices.metals[card.metal_type] ?? card.metal_type}
          </div>
          <div className="text-base font-semibold text-foreground">
            {t.spotPrices.purities[card.purity] ?? card.purity}
          </div>
        </div>
        {overrideActive ? <PayRateBadge multiplier={multiplier} /> : null}
      </div>

      <div className="mt-3">
        {overrideActive ? (
          <>
            {/* Override active: lead with what the shop PAYS, keep spot
                visible underneath so the two never get confused again. */}
            <div className="text-[10px] uppercase tracking-wide text-muted">
              {t.spotPrices.youPay}
            </div>
            <div className="font-mono text-2xl font-semibold text-foreground">
              {payPerGram == null ? '—' : formatMoney(payPerGram)}
              <span className="ml-1 text-xs font-normal text-muted">
                {t.spotPrices.perGram}
              </span>
            </div>
            <div className="font-mono text-xs text-muted">
              {t.spotPrices.spotLabel}{' '}
              {spotPerGram == null ? '—' : formatMoney(spotPerGram)} {t.spotPrices.perGram}
              {' · '}
              {perOz == null ? '—' : formatMoney(perOz)} {t.spotPrices.perOz}
            </div>
          </>
        ) : (
          <>
            <div className="font-mono text-2xl font-semibold text-foreground">
              {spotPerGram == null ? '—' : formatMoney(spotPerGram)}
              <span className="ml-1 text-xs font-normal text-muted">
                {t.spotPrices.perGram}
              </span>
            </div>
            <div className="font-mono text-xs text-muted">
              {perOz == null ? '—' : formatMoney(perOz)} {t.spotPrices.perOz}
            </div>
          </>
        )}
        {sellMultiplier != null && sellPerGram != null ? (
          <div className="mt-1 text-xs">
            <span className="text-muted">{t.spotPrices.youSell}: </span>
            <span className="font-mono font-semibold text-foreground">
              {formatMoney(sellPerGram)} {t.spotPrices.perGram}
            </span>
            <SellRateBadge multiplier={sellMultiplier} />
          </div>
        ) : null}
      </div>

      <Sparkline points={points} label={t.spotPrices.trendLabel} />

      <div className="mt-2 text-xs text-muted">
        {card.fetched_at
          ? `${t.spotPrices.lastFetched}: ${shortDateTime(card.fetched_at, timeZone)}`
          : t.spotPrices.neverFetched}
        {card.source ? (
          <span className="ml-2 font-mono text-muted/80">({card.source})</span>
        ) : null}
      </div>
    </div>
  )
}

/**
 * Tiny inline sparkline. SVG; no chart library required. We render
 * relative bands to fit the card, falling back to a flat hairline when
 * there aren't enough points.
 */
function Sparkline({
  points,
  label,
}: {
  points: SpotPriceHistoryPoint[]
  label: string
}) {
  if (points.length < 2) {
    return (
      <div className="mt-3 h-8 rounded border border-border bg-background" />
    )
  }
  const values = points.map((p) => Number(p.price_per_gram))
  const min = Math.min(...values)
  const max = Math.max(...values)
  const range = Math.max(0.0001, max - min)
  const W = 200
  const H = 32
  const path = points
    .map((p, i) => {
      const x = (i / (points.length - 1)) * W
      const y = H - ((Number(p.price_per_gram) - min) / range) * H
      return `${i === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`
    })
    .join(' ')

  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${W} ${H}`}
      className="mt-3 h-8 w-full"
    >
      <path
        d={path}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        className="text-gold"
      />
    </svg>
  )
}

function OverridesPanel({
  overrides,
  canEdit,
}: {
  overrides: SpotPriceOverrideTuple[]
  canEdit: boolean
}) {
  const { t } = useI18n()
  return (
    <fieldset className="rounded-xl border border-border bg-card p-4">
      <legend className="px-1 text-sm font-semibold text-foreground">
        {t.spotPrices.overridesTitle}
      </legend>
      <p className="mt-1 text-xs text-muted">{t.spotPrices.overridesHelp}</p>
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {overrides.map((o) => (
          <OverrideRow
            key={`${o.metal_type}::${o.purity}`}
            metalType={o.metal_type}
            purity={o.purity}
            initialMultiplier={o.multiplier}
            initialSellMultiplier={o.sell_multiplier}
            canEdit={canEdit}
          />
        ))}
      </div>
    </fieldset>
  )
}

/**
 * One (metal, purity) card with its two rates. Each rate is its own form
 * so saving one never touches the other — the sell upsert sends only
 * sell_multiplier, the pay upsert only multiplier.
 */
function OverrideRow({
  metalType,
  purity,
  initialMultiplier,
  initialSellMultiplier,
  canEdit,
}: {
  metalType: MetalType
  purity: MetalPurity
  initialMultiplier: string
  initialSellMultiplier: string | null
  canEdit: boolean
}) {
  const { t } = useI18n()
  return (
    <div className="rounded-md border border-border bg-background/40 p-3">
      <div className="mb-2 text-xs text-muted">
        <span className="font-medium text-foreground">
          {t.spotPrices.metals[metalType] ?? metalType}
        </span>
        {' · '}
        {t.spotPrices.purities[purity] ?? purity}
      </div>
      <RateForm
        action={saveSpotOverrideAction}
        metalType={metalType}
        purity={purity}
        field="multiplier_pct"
        label={t.spotPrices.multiplierLabel}
        initial={toPct(initialMultiplier) ?? '100'}
        max={200}
        canEdit={canEdit}
      />
      <RateForm
        action={saveSpotSellRateAction}
        metalType={metalType}
        purity={purity}
        field="sell_multiplier_pct"
        label={t.spotPrices.sellRateLabel}
        initial={toPct(initialSellMultiplier) ?? ''}
        placeholder={t.spotPrices.sellRateUnset}
        max={500}
        clearable
        canEdit={canEdit}
      />
    </div>
  )
}

function toPct(multiplier: string | null): string | null {
  if (multiplier == null) return null
  const m = Number(multiplier)
  return Number.isFinite(m) ? (m * 100).toFixed(2) : null
}

function RateForm({
  action,
  metalType,
  purity,
  field,
  label,
  initial,
  placeholder,
  max,
  clearable,
  canEdit,
}: {
  action: (prev: SaveOverrideState, fd: FormData) => Promise<SaveOverrideState>
  metalType: MetalType
  purity: MetalPurity
  field: string
  label: string
  initial: string
  placeholder?: string
  max: number
  /** Blank is a legal value (= not configured) — offer a clear button. */
  clearable?: boolean
  /** False = the rate is shown, never edited ('inventory.spot_rates'). */
  canEdit: boolean
}) {
  const { t } = useI18n()
  const [state, formAction, pending] = useActionState<SaveOverrideState, FormData>(action, {})
  const [pct, setPct] = useState(initial)

  if (!canEdit) {
    return (
      <div className="mt-1 flex items-center gap-2 first:mt-0">
        <span className="w-24 shrink-0 text-[11px] text-muted">{label}</span>
        <span className="font-mono text-sm text-foreground">{initial === '' ? (placeholder ?? '—') : `${initial}%`}</span>
      </div>
    )
  }

  return (
    <form action={formAction} className="mt-1 first:mt-0">
      <input type="hidden" name="metal_type" value={metalType} />
      <input type="hidden" name="purity" value={purity} />
      <div className="flex items-center gap-2">
        <span className="w-24 shrink-0 text-[11px] text-muted">{label}</span>
        <input
          name={field}
          type="number"
          inputMode="decimal"
          step="0.01"
          min="0"
          max={max}
          value={pct}
          placeholder={placeholder}
          onChange={(e) => setPct(e.target.value)}
          className="h-8 w-20 rounded-md border border-border bg-card px-2 font-mono text-sm text-foreground placeholder:text-[10px] placeholder:font-sans focus:border-blue focus:outline-none"
          aria-label={label}
        />
        <span className="text-xs text-muted">%</span>
        {clearable && pct !== '' ? (
          <button
            type="button"
            onClick={() => setPct('')}
            className="text-[11px] text-muted hover:text-foreground hover:underline"
          >
            {t.spotPrices.clearRate}
          </button>
        ) : null}
        <button
          type="submit"
          disabled={pending}
          className="ml-auto rounded-md border border-border bg-card px-3 py-1 text-xs font-medium text-foreground hover:bg-background disabled:opacity-50"
        >
          {pending ? t.common.saving : t.common.save}
        </button>
      </div>
      {state.error ? <div className="mt-1 text-xs text-danger">{state.error}</div> : null}
      {state.ok ? <div className="mt-1 text-xs text-success">{t.common.save} ✓</div> : null}
    </form>
  )
}

/** Dashboard "Live metals" display percent (0083). Display only. */
function DashboardDisplayPanel({ initial }: { initial: number }) {
  const { t } = useI18n()
  const s = t.spotPrices
  const [state, formAction, pending] = useActionState<DisplayPctState, FormData>(
    saveDashboardDisplayPctAction,
    {},
  )
  const [pct, setPct] = useState(String(Math.round(initial * 10000) / 100))

  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <h2 className="text-sm font-semibold text-foreground">{s.displayPctTitle}</h2>
      <p className="mt-1 text-xs text-muted">{s.displayPctHelp}</p>
      <form action={formAction} className="mt-3 flex flex-wrap items-center gap-2">
        <input
          name="display_pct"
          type="number"
          inputMode="decimal"
          step="0.01"
          min="0.01"
          max="200"
          required
          value={pct}
          onChange={(e) => setPct(e.target.value)}
          aria-label={s.displayPctTitle}
          className="h-11 w-28 rounded-xl border border-border bg-card px-3 text-right font-mono text-sm text-foreground focus:border-blue focus:outline-none"
        />
        <span className="text-sm text-muted">%</span>
        <button
          type="submit"
          disabled={pending}
          className="h-11 rounded-xl bg-gold px-5 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50"
        >
          {pending ? t.common.saving : t.common.save}
        </button>
        {state.ok ? <span className="text-xs text-success">{s.displayPctSaved}</span> : null}
        {state.error ? (
          <span className="text-xs text-danger">
            {state.error === 'invalid' ? s.displayPctInvalid : s.displayPctError}
          </span>
        ) : null}
      </form>
    </section>
  )
}

/**
 * Refresh history — one row per cron / manual attempt (patches/0058).
 * A failed row lists the provider trail so "why is the price old?" is
 * answerable from this screen instead of from server logs.
 */
function FetchLogPanel({ rows }: { rows: SpotPriceFetchRow[] }) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <h2 className="text-sm font-semibold text-foreground">{t.spotPrices.fetchLogTitle}</h2>
      <p className="mt-1 text-xs text-muted">{t.spotPrices.fetchLogHelp}</p>
      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-muted">{t.spotPrices.fetchLogEmpty}</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border text-[10px] uppercase tracking-wide text-muted">
                <th className="py-1.5 pr-3 font-semibold">{t.spotPrices.fetchLogWhen}</th>
                <th className="py-1.5 pr-3 font-semibold">{t.spotPrices.fetchLogTrigger}</th>
                <th className="py-1.5 pr-3 font-semibold">{t.spotPrices.fetchLogResult}</th>
                <th className="py-1.5 pr-3 font-semibold">{t.spotPrices.fetchLogSource}</th>
                <th className="py-1.5 pr-3 text-right font-semibold">{t.spotPrices.fetchLogRows}</th>
                <th className="py-1.5 font-semibold">{t.spotPrices.fetchLogDetail}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-border/60 align-top">
                  <td className="whitespace-nowrap py-1.5 pr-3 font-mono text-foreground">
                    {shortDateTime(r.started_at, timeZone)}
                  </td>
                  <td className="py-1.5 pr-3 text-foreground">
                    {r.trigger === 'cron' ? t.spotPrices.triggerCron : t.spotPrices.triggerManual}
                  </td>
                  <td className="py-1.5 pr-3">
                    {r.ok ? (
                      <span className="inline-flex items-center gap-1 text-success">
                        <CheckCircle size={12} weight="fill" />
                        {t.spotPrices.resultOk}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-danger">
                        <XCircle size={12} weight="fill" />
                        {t.spotPrices.resultFailed}
                      </span>
                    )}
                  </td>
                  <td className="py-1.5 pr-3 font-mono text-foreground">{r.source ?? '—'}</td>
                  <td className="py-1.5 pr-3 text-right font-mono tabular-nums text-foreground">
                    {r.inserted}/{r.attempted}
                  </td>
                  <td className="py-1.5 font-mono text-[11px] text-muted">
                    {r.attempts.length > 0
                      ? r.attempts
                          .map(
                            (a) =>
                              `${a.source} ${a.ok ? '✓' : '✗'}${a.error ? ` (${a.error})` : ''} ${a.ms}ms`,
                          )
                          .join(' → ')
                      : r.error ?? ''}
                    {r.attempts.length > 0 && r.error ? (
                      <div className="text-danger">{r.error}</div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
