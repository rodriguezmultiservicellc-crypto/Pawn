'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CheckCircle, Heart, UserPlus, Link as LinkIcon, X } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { formatMoney, shortDate } from '@/lib/format/money'
import { OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import CustomerPicker from '@/components/customers/CustomerPicker'
import QuickCustomerModal from '@/components/customers/QuickCustomerModal'
import type { PickerCustomerResult } from '@/lib/customers/picker-search'
import type { SavedHeart, WaitingWish } from '@/lib/clienteling/website-wishes-server'
import { WAITING_SHOWN, phoneShown, splitShopperName } from '@/lib/clienteling/website-wishes'
import { dismissWaitingWishAction, linkWaitingWishAction, type WaitingWishResult } from '../website-wishes-actions'

export type MovedWish = { leadId: string; description: string; customerId: string; customerName: string }

export default function WebsiteWishesContent({
  rows,
  total,
  saved,
}: {
  rows: WaitingWish[] | null
  total: number
  saved: { rows: SavedHeart[]; total: number } | null
}) {
  const { t } = useI18n()
  const w = t.clienteling.websiteWishes
  // Wishes put on a customer from this page: the card leaves the list, so say
  // where the piece went (Eddy, 2026-12-16: "it disappeared and now I don't
  // know what happened to it"). Kept until the page is left.
  const [moved, setMoved] = useState<MovedWish[]>([])
  const onMoved = (m: MovedWish) => setMoved((list) => [m, ...list.filter((x) => x.leadId !== m.leadId)])
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div>
        <Link href="/clienteling" className="text-sm text-blue hover:underline">
          ← {w.back}
        </Link>
        <h1 className="mt-1 font-display text-2xl font-bold">{w.title}</h1>
        <p className="text-sm text-muted">{w.subtitle}</p>
      </div>
      {moved.length > 0 ? (
        <ul className="space-y-2" role="status">
          {moved.map((m) => (
            <li key={m.leadId} className="flex flex-wrap items-center gap-2 rounded-xl border border-success/40 bg-success/10 px-4 py-3 text-sm text-foreground">
              <CheckCircle size={18} weight="fill" className="shrink-0 text-success" />
              <span className="min-w-0 flex-1">
                {w.moved.replace('{piece}', m.description).replace('{customer}', m.customerName)}
              </span>
              <Link href={`/customers/${m.customerId}/sales-crm`} className="shrink-0 font-semibold text-blue hover:underline">
                {w.movedOpen}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      <h2 className="pt-2 text-lg font-semibold text-foreground">{w.waitingHeading}</h2>
      {rows === null ? (
        <p className="rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">{w.loadFailed}</p>
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-border bg-card px-4 py-6 text-center text-sm text-muted">{w.empty}</p>
      ) : (
        <>
          {total > WAITING_SHOWN ? (
            <p className="text-xs text-muted">{w.showing.replace('{shown}', String(rows.length)).replace('{total}', String(total))}</p>
          ) : null}
          <ul className="space-y-3">
            {rows.map((r) => (
              <WaitingRow key={r.id} row={r} onMoved={onMoved} />
            ))}
          </ul>
        </>
      )}
      <SavedHearts saved={saved} />
    </div>
  )
}

/**
 * Every heart that is on a customer's wish list, newest first, whatever
 * happened to it since (Eddy, 2026-12-16: "it should stay in the CRM").
 */
function SavedHearts({ saved }: { saved: { rows: SavedHeart[]; total: number } | null }) {
  const { t } = useI18n()
  const w = t.clienteling.websiteWishes
  const s = w.saved
  const timeZone = useShopTimeZone()
  return (
    <section className="space-y-2 pt-4">
      <h2 className="text-lg font-semibold text-foreground">{s.heading}</h2>
      <p className="text-sm text-muted">{s.hint}</p>
      {saved === null ? (
        <p className="rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">{s.loadFailed}</p>
      ) : saved.rows.length === 0 ? (
        <p className="rounded-xl border border-border bg-card px-4 py-6 text-center text-sm text-muted">{s.empty}</p>
      ) : (
        <>
          {saved.total > saved.rows.length ? (
            <p className="text-xs text-muted">{w.showing.replace('{shown}', String(saved.rows.length)).replace('{total}', String(saved.total))}</p>
          ) : null}
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {saved.rows.map((r) => (
              <li key={r.wishId} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-sm">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Heart size={14} weight="fill" className={r.status === 'open' ? 'text-danger' : 'text-muted'} />
                    <Link href={`/customers/${r.customerId}/sales-crm`} className="font-semibold text-blue hover:underline">
                      {r.customerName}
                    </Link>
                    <span className="rounded-full border border-border px-2 py-0.5 text-xs text-muted">{s.status[r.status]}</span>
                  </div>
                  <div className="text-xs text-muted">
                    {w.hearted
                      .replace('{date}', shortDate(r.at, timeZone))
                      .replace('{site}', r.fromStore ? w.onlineStore : r.siteName ?? w.unnamedSite)}
                    {' · '}
                    {r.byStaff ? s.byStaff : s.matched}
                  </div>
                </div>
                <div className="text-right">
                  {r.inventoryItemId && r.sku ? (
                    <Link href={`/inventory/${r.inventoryItemId}`} className="font-mono text-xs text-blue hover:underline">
                      {r.sku}
                    </Link>
                  ) : null}
                  <div className="text-foreground">{r.description}</div>
                  {r.price !== null ? <div className="font-mono text-xs text-text-secondary">{formatMoney(r.price)}</div> : null}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

function WaitingRow({ row, onMoved }: { row: WaitingWish; onMoved: (m: MovedWish) => void }) {
  const { t } = useI18n()
  const w = t.clienteling.websiteWishes
  const timeZone = useShopTimeZone()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [mode, setMode] = useState<'idle' | 'link' | 'new'>('idle')
  const [picked, setPicked] = useState<PickerCustomerResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  const say = (r: WaitingWishResult) => {
    if (r.ok) {
      router.refresh()
      return
    }
    // Closed meanwhile (linked by someone else, or dismissed): just refresh.
    if (r.error === 'closed') {
      router.refresh()
      return
    }
    setError(w.errors[r.error])
  }
  const link = (customer: PickerCustomerResult, fromNew: boolean) =>
    start(async () => {
      setError(null)
      const r = await linkWaitingWishAction(row.id, customer.id)
      // A new customer with the shopper's email or phone takes the wish by
      // itself as it is saved (the customers trigger), so 'closed' right
      // after New customer means it went to THIS customer.
      if (r.ok || (fromNew && r.error === 'closed')) {
        onMoved({
          leadId: row.id,
          description: row.description,
          customerId: customer.id,
          customerName: customer.label.split(' · ')[0],
        })
        router.refresh()
        return
      }
      say(r)
    })
  const dismiss = () => {
    if (!window.confirm(w.dismissConfirm)) return
    start(async () => {
      setError(null)
      say(await dismissWaitingWishAction(row.id))
    })
  }
  const contact = { ...splitShopperName(row.name), phone: phoneShown(row.phone), email: row.email ?? '' }

  return (
    <li className="space-y-3 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 font-semibold text-foreground">
            <Heart size={16} weight="fill" className="text-danger" />
            {row.name ?? w.noName}
            {row.language ? <span className="rounded-full border border-border px-2 py-0.5 text-xs text-muted">{row.language.toUpperCase()}</span> : null}
          </div>
          <div className="text-sm text-text-secondary">
            {[row.email, phoneShown(row.phone)].filter(Boolean).join(' · ')}
          </div>
        </div>
        <div className="text-right text-sm">
          {row.inventoryItemId ? (
            <Link href={`/inventory/${row.inventoryItemId}`} className="font-mono text-xs text-blue hover:underline">
              {row.sku}
            </Link>
          ) : (
            <span className="font-mono text-xs text-muted">{row.sku}</span>
          )}
          <div className="text-foreground">{row.description}</div>
          {row.price !== null ? <div className="font-mono text-xs text-text-secondary">{formatMoney(row.price)}</div> : null}
        </div>
      </div>
      <p className="text-xs text-muted">
        {w.hearted
          .replace('{date}', shortDate(row.lastHeart, timeZone))
          .replace('{site}', row.fromStore ? w.onlineStore : row.siteName ?? w.unnamedSite)}
      </p>

      {mode === 'link' ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-64 flex-1">
            <CustomerPicker name={`customer_${row.id}`} onChange={setPicked} autoFocus />
          </div>
          <button type="button" disabled={!picked || pending} onClick={() => picked && link(picked, false)} className={`h-11 ${PRIMARY_BTN}`}>
            {w.linkConfirm}
          </button>
          <button type="button" onClick={() => setMode('idle')} className={OUTLINE_BTN}>
            {t.common.cancel}
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={pending} onClick={() => setMode('link')} className={OUTLINE_BTN}>
            <LinkIcon size={16} />
            {w.link}
          </button>
          <button type="button" disabled={pending} onClick={() => setMode('new')} className={OUTLINE_BTN}>
            <UserPlus size={16} />
            {w.newCustomer}
          </button>
          <button type="button" disabled={pending} onClick={dismiss} className={`${OUTLINE_BTN} text-danger`}>
            <X size={16} />
            {w.dismiss}
          </button>
        </div>
      )}
      {error ? <p className="text-sm text-danger">{error}</p> : null}

      <QuickCustomerModal
        open={mode === 'new'}
        onClose={() => setMode('idle')}
        onCreated={(c) => link(c, true)}
        contact={contact}
        addressRequired={false}
      />
    </li>
  )
}
