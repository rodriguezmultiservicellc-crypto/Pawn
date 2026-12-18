'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowsClockwise, Check, Gift, WarningCircle } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { shortDateTime } from '@/lib/format/money'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { centsForInterval, formatAddonCents, parseAdminAmount } from '@/lib/saas/addon-money'
import type { AdminPrice, AdminShop, WebsitesAdminView } from '@/lib/saas/addon-admin'
import type { CatalogHealth } from '@/lib/storefront/style-catalog'
import { FOCUS, INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { moveAddonSubscribersAction, refreshStyleCatalogAction, saveAddonPriceAction, setWebsiteCompAction } from './actions'

export type CatalogRow = {
  version: string
  fetched_at: string | null
  checked_at: string | null
  source_url: string | null
  last_error: string | null
  last_error_at: string | null
}
export type StoreOption = { id: string; name: string; comp: boolean }

const CARD = 'rounded-xl border border-border bg-card p-5'
const TH = 'px-3 py-2 text-left text-xs font-semibold uppercase tracking-[0.08em] text-muted'

/** Dollars text for an input: 2000 → "20.00", null → "". */
const amountText = (cents: number | null) => (cents === null ? '' : (cents / 100).toFixed(2))

/** Admin > Websites billing (patches/0257). */
export default function WebsitesBillingContent({
  view,
  catalog,
  health,
  configured,
  stores,
}: {
  view: WebsitesAdminView | null
  catalog: CatalogRow | null
  health: CatalogHealth
  configured: boolean
  stores: StoreOption[]
}) {
  const { t } = useI18n()
  const w = t.adminWebsites

  return (
    <div className="space-y-6">
      <header>
        <div className="text-sm">
          <Link href="/admin/billing" className={`text-blue hover:underline ${FOCUS}`}>
            ← {t.adminNav.billing}
          </Link>
        </div>
        <h1 className="mt-1 font-display text-2xl font-bold text-foreground">{w.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">{w.subtitle}</p>
      </header>

      {!view ? (
        <div role="alert" className="rounded-xl border border-danger/40 bg-danger/10 p-4 text-sm text-danger">
          {w.readFailed}
        </div>
      ) : (
        <>
          <PricesCard view={view} />
          <CatalogCard catalog={catalog} health={health} configured={configured} />
          <ShopsCard shops={view.shops} stores={stores} />
        </>
      )}
    </div>
  )
}

// ── Prices ──────────────────────────────────────────────────────────────

function PricesCard({ view }: { view: WebsitesAdminView }) {
  const { t } = useI18n()
  const w = t.adminWebsites
  const router = useRouter()
  const [pending, start] = useTransition()
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)

  const move = () => {
    if (!window.confirm(w.moveConfirm.replace('{n}', String(view.olderPriceItems)))) return
    setNote(null)
    start(async () => {
      const r = await moveAddonSubscribersAction()
      setNote(
        r.ok
          ? { ok: r.failed === 0 && r.notReady === 0, text: w.moveDone.replace('{applied}', String(r.applied)).replace('{checked}', String(r.checked)).replace('{failed}', String(r.failed + r.notReady)) }
          : { ok: false, text: w.errors[r.error] },
      )
      router.refresh()
    })
  }

  return (
    <section className={CARD} aria-labelledby="prices-h">
      <h2 id="prices-h" className="text-lg font-bold text-foreground">{w.pricesTitle}</h2>
      <p className="mt-1 max-w-3xl text-sm text-muted">{w.pricesHelp}</p>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="border-b border-border">
              <th className={TH}>{w.cols.item}</th>
              <th className={TH}>{w.cols.sites}</th>
              <th className={TH}>{w.cols.monthly}</th>
              <th className={TH}>{w.cols.state}</th>
            </tr>
          </thead>
          <tbody>
            <PriceRow label={w.websitePrice} sub={w.websitePriceHelp} price={view.website} sites={null} />
            <PriceRow label={w.channelPrice} sub={w.channelPriceHelp} price={view.channel} sites={view.channel.channels} />
            <PriceRow label={w.extraUserPrice} sub={w.extraUserPriceHelp} price={view.extraUser} sites={view.extraUser.users} />
            <PriceRow label={w.extraLocationPrice} sub={w.extraLocationPriceHelp} price={view.extraLocation} sites={view.extraLocation.locations} />
            <PriceRow label={w.twoWayPrice} sub={w.twoWayPriceHelp} price={view.twoWay} sites={view.twoWay.stores} />
            <PriceRow label={w.voicePrice} sub={w.voicePriceHelp} price={view.voice} sites={view.voice.stores} />
            {view.styles.map((s) => (
              <PriceRow
                key={s.slug}
                label={s.name}
                sub={[s.slug, s.removed ? w.removed : null, s.premiumHint ? w.premiumHint : null].filter(Boolean).join(' · ')}
                price={s}
                sites={s.sites}
                notOffered={!s.offered && !s.removed}
              />
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-border pt-4">
        <p className="text-sm text-muted">
          {view.olderPriceItems > 0 ? w.olderPrice.replace('{n}', String(view.olderPriceItems)) : w.noOlderPrice}
        </p>
        <button type="button" className={OUTLINE_BTN} onClick={move} disabled={pending || view.olderPriceItems === 0}>
          <ArrowsClockwise size={16} /> {pending ? w.working : w.move}
        </button>
        {note ? (
          <span role="status" className={`text-sm ${note.ok ? 'text-success' : 'text-danger'}`}>
            {note.text}
          </span>
        ) : null}
      </div>
    </section>
  )
}

function PriceRow({
  label,
  sub,
  price,
  sites,
  notOffered = false,
}: {
  label: string
  sub: string
  price: AdminPrice
  sites: number | null
  notOffered?: boolean
}) {
  const { t } = useI18n()
  const w = t.adminWebsites
  const router = useRouter()
  const [text, setText] = useState(amountText(price.cents))
  const [pending, start] = useTransition()
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const parsed = parseAdminAmount(text)
  const changed = parsed.ok ? parsed.cents !== (price.cents ?? 0) : text.trim() !== amountText(price.cents)

  const save = () => {
    if (!parsed.ok) {
      setNote({ ok: false, text: w.errors[parsed.error] })
      return
    }
    // Pricing a style websites already use bills them from their next bill.
    if (sites && parsed.cents > 0 && (price.cents ?? 0) === 0) {
      if (!window.confirm(w.confirmNewCharge.replace('{n}', String(sites)).replace('{amount}', formatAddonCents(parsed.cents)))) return
    } else if (!window.confirm(w.confirmSave.replace('{amount}', parsed.cents === 0 ? w.free : formatAddonCents(parsed.cents)))) {
      return
    }
    setNote(null)
    start(async () => {
      const r = await saveAddonPriceAction(price.code, text)
      if (r.ok) {
        setNote({ ok: true, text: r.changed ? w.saved : w.unchanged })
        setText(amountText(r.cents))
        router.refresh()
      } else setNote({ ok: false, text: w.errors[r.error] })
    })
  }

  return (
    <tr className="border-b border-border align-top last:border-0">
      <td className="px-3 py-3">
        <div className="font-semibold text-foreground">{label}</div>
        {sub ? <div className="text-xs text-muted">{sub}</div> : null}
      </td>
      <td className="px-3 py-3 font-mono">{sites ?? '—'}</td>
      <td className="px-3 py-3">
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <span className="text-muted">$</span>
          <div className="w-32">
            <input
              className={`${INPUT} font-mono`}
              inputMode="decimal"
              value={text}
              onChange={(e) => setText(e.target.value)}
              aria-label={w.monthlyFor.replace('{item}', label)}
              placeholder="0.00"
              disabled={pending}
            />
          </div>
          <button type="submit" className={`${PRIMARY_BTN} h-11`} disabled={pending || !changed}>
            {pending ? w.working : w.save}
          </button>
        </form>
        <div className="mt-1 text-xs text-muted">
          {parsed.ok && parsed.cents > 0
            ? w.yearly.replace('{amount}', formatAddonCents(centsForInterval(parsed.cents, 'year')))
            : null}
        </div>
        {note ? (
          <div role="status" className={`mt-1 text-xs ${note.ok ? 'text-success' : 'text-danger'}`}>
            {note.text}
          </div>
        ) : null}
      </td>
      <td className="px-3 py-3 text-xs">
        <div className="flex flex-col gap-1">
          {price.cents === null || price.cents === 0 ? (
            <span className="text-muted">{notOffered ? w.notOffered : w.included}</span>
          ) : (
            <span className="font-mono text-foreground">{w.perMonth.replace('{amount}', formatAddonCents(price.cents))}</span>
          )}
          {price.cents !== null && price.cents > 0 && !price.onStripe ? (
            <span className="inline-flex items-center gap-1 text-warning">
              <WarningCircle size={14} /> {w.notOnStripe}
            </span>
          ) : null}
          {price.cents !== null && price.cents > 0 && price.onStripe ? (
            <span className="inline-flex items-center gap-1 text-success">
              <Check size={14} /> {w.onStripe}
            </span>
          ) : null}
          {price.olderPriceShops > 0 ? (
            <span className="text-warning">{w.olderPriceShops.replace('{n}', String(price.olderPriceShops))}</span>
          ) : null}
        </div>
      </td>
    </tr>
  )
}

// ── Catalog ─────────────────────────────────────────────────────────────

function CatalogCard({ catalog, health, configured }: { catalog: CatalogRow | null; health: CatalogHealth; configured: boolean }) {
  const { t } = useI18n()
  const w = t.adminWebsites
  const h = t.adminHealth
  const timeZone = useShopTimeZone()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const when = (iso: string | null) => (iso ? shortDateTime(iso, timeZone) : w.never)

  const refresh = () => {
    setNote(null)
    start(async () => {
      const r = await refreshStyleCatalogAction()
      if (!r.ok) setNote({ ok: false, text: w.refreshFailed.replace('{error}', r.error) })
      else if (r.status === 'not_configured') setNote({ ok: false, text: h.styleCatalog.not_set_up })
      else if (r.status === 'not_modified') setNote({ ok: true, text: w.refreshSame.replace('{version}', r.version ?? '') })
      else
        setNote({
          ok: true,
          text: w.refreshApplied
            .replace('{version}', r.version ?? '')
            .replace('{added}', String(r.added ?? 0))
            .replace('{removed}', String(r.removed ?? 0)),
        })
      router.refresh()
    })
  }

  return (
    <section className={CARD} aria-labelledby="catalog-h">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="catalog-h" className="text-lg font-bold text-foreground">{w.catalogTitle}</h2>
          <p className="mt-1 max-w-3xl text-sm text-muted">{w.catalogHelp}</p>
        </div>
        <button type="button" className={`${PRIMARY_BTN} h-11`} onClick={refresh} disabled={pending || !configured}>
          <ArrowsClockwise size={16} /> {pending ? w.working : w.refresh}
        </button>
      </div>
      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className={LABEL}>{w.catalogVersion}</dt>
          <dd className="font-mono">{catalog?.version ?? '—'}</dd>
        </div>
        <div>
          <dt className={LABEL}>{w.catalogApplied}</dt>
          <dd>{when(catalog?.fetched_at ?? null)}</dd>
        </div>
        <div>
          <dt className={LABEL}>{w.catalogChecked}</dt>
          <dd>{when(catalog?.checked_at ?? null)}</dd>
        </div>
        <div>
          <dt className={LABEL}>{w.catalogState}</dt>
          <dd className={health.status === 'ok' ? 'text-success' : health.status === 'warning' ? 'text-warning' : 'text-muted'}>
            {h.styleCatalog[health.detail].replace('{note}', health.note ?? '')}
          </dd>
        </div>
      </dl>
      {catalog?.last_error ? (
        <p className="mt-3 text-sm text-danger">
          {w.lastError.replace('{when}', when(catalog.last_error_at)).replace('{error}', catalog.last_error)}
        </p>
      ) : null}
      {note ? (
        <p role="status" className={`mt-3 text-sm ${note.ok ? 'text-success' : 'text-danger'}`}>
          {note.text}
        </p>
      ) : null}
    </section>
  )
}

// ── Shops ───────────────────────────────────────────────────────────────

function ShopsCard({ shops, stores }: { shops: AdminShop[]; stores: StoreOption[] }) {
  const { t } = useI18n()
  const w = t.adminWebsites
  const [compFor, setCompFor] = useState<string>('')
  const notComp = stores.filter((s) => !s.comp)

  return (
    <section className={CARD} aria-labelledby="shops-h">
      <h2 id="shops-h" className="text-lg font-bold text-foreground">{w.shopsTitle}</h2>
      <p className="mt-1 max-w-3xl text-sm text-muted">{w.shopsHelp}</p>

      {shops.length === 0 ? (
        <p className="mt-4 text-sm text-muted">{w.noShops}</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead>
              <tr className="border-b border-border">
                <th className={TH}>{w.cols.store}</th>
                <th className={TH}>{w.cols.sites}</th>
                <th className={TH}>{w.cols.styles}</th>
                <th className={TH}>{w.cols.subscription}</th>
                <th className={TH}>{w.cols.pays}</th>
                <th className={TH}>{w.cols.comp}</th>
              </tr>
            </thead>
            <tbody>
              {shops.map((s) => (
                <ShopRow key={s.tenantId} shop={s} />
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-5 border-t border-border pt-4">
        <h3 className="text-sm font-bold text-foreground">{w.addCompTitle}</h3>
        <p className="mt-1 text-xs text-muted">{w.addCompHelp}</p>
        <div className="mt-2 flex flex-wrap items-end gap-3">
          <label className="block w-72">
            <span className={LABEL}>{w.cols.store}</span>
            <select className={`${INPUT} mt-1`} value={compFor} onChange={(e) => setCompFor(e.target.value)}>
              <option value="">{w.pickStore}</option>
              {notComp.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          {compFor ? <CompForm tenantId={compFor} turnOn onDone={() => setCompFor('')} /> : null}
        </div>
      </div>
    </section>
  )
}

function ShopRow({ shop }: { shop: AdminShop }) {
  const { t } = useI18n()
  const w = t.adminWebsites
  const subs = t.adminDash.subStatus as Record<string, string>
  const timeZone = useShopTimeZone()
  const [editing, setEditing] = useState(false)
  const per = shop.interval === 'year' ? w.perYear : w.perMonth

  return (
    <tr className="border-b border-border align-top last:border-0">
      <td className="px-3 py-3">
        <Link href={`/admin/tenants/${shop.tenantId}?tab=billing`} className={`font-semibold text-blue hover:underline ${FOCUS}`}>
          {shop.name}
        </Link>
        {shop.suspended > 0 ? (
          <div className="mt-1 text-xs font-semibold text-danger">{w.suspended.replace('{n}', String(shop.suspended))}</div>
        ) : null}
        {shop.notApproved > 0 ? (
          <div className="mt-1 text-xs text-muted">
            <Link href="/admin/website-approvals" className={`text-blue hover:underline ${FOCUS}`}>
              {w.notApproved.replace('{n}', String(shop.notApproved))}
            </Link>
          </div>
        ) : null}
      </td>
      <td className="px-3 py-3 font-mono">
        {shop.sites}
        {shop.extraUsers > 0 ? (
          <div className="font-sans text-xs text-muted">
            {w.shopExtraUsers.replace('{n}', String(shop.extraUsers)).replace('{users}', String(shop.users))}
          </div>
        ) : null}
        {shop.extraLocations > 0 ? (
          <div className="font-sans text-xs text-muted">
            {w.shopExtraLocations.replace('{n}', String(shop.extraLocations)).replace('{locations}', String(shop.locations))}
          </div>
        ) : null}
        {shop.channels > 0 ? (
          <div className="font-sans text-xs text-muted">{w.shopChannels.replace('{n}', String(shop.channels))}</div>
        ) : null}
        {shop.twoWay ? <div className="font-sans text-xs text-muted">{w.shopTwoWay}</div> : null}
        {shop.voice ? <div className="font-sans text-xs text-muted">{w.shopVoice}</div> : null}
      </td>
      <td className="px-3 py-3 text-xs">
        {shop.styles.length ? shop.styles.map((s) => `${s.slug} × ${s.count}`).join(', ') : '—'}
      </td>
      <td className="px-3 py-3 text-xs">
        <div>{shop.status ? (subs[shop.status] ?? shop.status) : w.noSubscription}</div>
        <div className="text-muted">{w.billing[shop.billing]}</div>
      </td>
      <td className="px-3 py-3 text-xs">
        {shop.billing === 'comp' ? (
          <span className="text-success">{w.included}</span>
        ) : shop.perBillCents === null ? (
          <span className="text-danger">{w.priceUnreadable}</span>
        ) : (
          <span className="font-mono">{per.replace('{amount}', formatAddonCents(shop.perBillCents))}</span>
        )}
        {shop.billing === 'refused' && (shop.perBillCents ?? 0) > 0 ? <div className="text-warning">{w.notBilled}</div> : null}
        {shop.outOfStep ? <div className="text-warning">{w.outOfStep}</div> : null}
        {shop.olderPrice ? <div className="text-warning">{w.onOlderPrice}</div> : null}
      </td>
      <td className="px-3 py-3 text-xs">
        {shop.comp ? (
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1 font-semibold text-success">
              <Gift size={14} /> {w.compOn}
            </span>
            {shop.compReason ? <div className="text-muted">{shop.compReason}</div> : null}
            {shop.compAt ? <div className="text-muted">{shortDateTime(shop.compAt, timeZone)}</div> : null}
          </div>
        ) : (
          <span className="text-muted">{w.compOff}</span>
        )}
        {editing ? (
          <div className="mt-2">
            <CompForm tenantId={shop.tenantId} turnOn={!shop.comp} onDone={() => setEditing(false)} />
          </div>
        ) : (
          <button type="button" className={`mt-2 text-blue hover:underline ${FOCUS}`} onClick={() => setEditing(true)}>
            {shop.comp ? w.turnCompOff : w.turnCompOn}
          </button>
        )}
      </td>
    </tr>
  )
}

function CompForm({ tenantId, turnOn, onDone }: { tenantId: string; turnOn: boolean; onDone: () => void }) {
  const { t } = useI18n()
  const w = t.adminWebsites
  const router = useRouter()
  const [reason, setReason] = useState('')
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const ready = reason.trim().length >= 3

  const submit = () => {
    if (!window.confirm(turnOn ? w.confirmCompOn : w.confirmCompOff)) return
    setError(null)
    start(async () => {
      const r = await setWebsiteCompAction(tenantId, turnOn, reason)
      if (!r.ok) {
        setError(w.errors[r.error])
        return
      }
      if (r.billing === 'stripe_not_set_up') window.alert(w.compStripeNotSetUp)
      else if (r.billing === 'failed' || r.billing === 'not_ready') window.alert(w.compBillingLater)
      onDone()
      router.refresh()
    })
  }

  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <label className="block w-72">
        <span className={LABEL}>{w.reason}</span>
        <input
          className={`${INPUT} mt-1`}
          value={reason}
          maxLength={500}
          onChange={(e) => setReason(e.target.value)}
          placeholder={w.reasonPlaceholder}
          disabled={pending}
        />
      </label>
      <button type="submit" className={`${PRIMARY_BTN} h-11`} disabled={pending || !ready}>
        {pending ? w.working : turnOn ? w.turnCompOn : w.turnCompOff}
      </button>
      <button type="button" className={OUTLINE_BTN} onClick={onDone} disabled={pending}>
        {w.cancel}
      </button>
      {error ? <span className="text-xs text-danger">{error}</span> : null}
    </form>
  )
}
