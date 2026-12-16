'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import { formatMoney, shortDate, shortDateTime } from '@/lib/format/money'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { isUnassigned } from '@/lib/clienteling/followups'
import { OPEN_STAGES, OPP_LOST_CUSTOMER_DELETED, isOpenStage, mayActOnOpportunity } from '@/lib/clienteling/opportunities'
import { TIMELINE_CHANGED } from '@/lib/clienteling/timeline'
import type { OpportunityLinks, OpportunityView } from '@/lib/clienteling/opportunities-server'
import type { StaffOption } from '@/lib/clienteling/server'
import {
  assignOpportunityAction,
  loadOpportunityLinksAction,
  loseOpportunityAction,
  moveOpportunityAction,
  winOpportunityAction,
} from '@/app/(staff)/clienteling/opportunity-actions'
import { OpportunityForm } from './OpportunityForm'

type Box = 'move' | 'won' | 'lost' | 'give' | 'edit'
type Answer = { ok: true } | { ok: false; error: string }

const btn = 'inline-flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-foreground hover:bg-background disabled:opacity-50'
const input =
  'w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10'
const primary =
  'rounded-xl bg-gold px-3 py-1.5 text-xs font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50'
/** The select's value for "give it to nobody". '' = nothing chosen yet. A staff id is a uuid. */
const NOBODY = 'nobody'

/**
 * One opportunity and everything a person can do to it (patches/0247; rule
 * 68) — on the customer's Sales CRM page and on the Pipeline. Every write
 * sends the stage and owner this card shows; the server refuses when they
 * changed. No <form>: the card sits inside the customer page.
 */
export function OpportunityCard({
  o,
  userId,
  canManage,
  staff,
  showCustomer,
  showStage,
}: {
  o: OpportunityView
  userId: string
  /** 'clienteling.manage' */
  canManage: boolean
  /** The people who can hold an opportunity (also: who is still "active"). */
  staff: StaffOption[]
  /** The Pipeline shows the customer on each card; the customer's own Sales CRM page does not. */
  showCustomer: boolean
  /** The Pipeline's columns already say the stage. */
  showStage: boolean
}) {
  const { t } = useI18n()
  const timeZone = useShopTimeZone()
  const c = t.clienteling
  const p = c.opportunities
  const errors = c.errors as Record<string, string>
  const router = useRouter()
  const [pending, start] = useTransition()
  const [box, setBox] = useState<Box | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [to, setTo] = useState('')
  const [reason, setReason] = useState('')
  const [giveTo, setGiveTo] = useState('')
  /** '' = no link; else 'sale:<id>' | 'layaway:<id>' | 'quote:<id>'. */
  const [link, setLink] = useState('')
  const [links, setLinks] = useState<OpportunityLinks | 'loading' | 'failed' | null>(null)

  const activeStaff = new Set(staff.map((s) => s.id))
  const open = isOpenStage(o.stage)
  const mayAct = open && mayActOnOpportunity({ ownerId: o.owner_id, userId, canManage, activeStaff })
  const unowned = isUnassigned(o.owner_id, activeStaff)
  /** What this page shows: the server refuses when it is no longer true. */
  const expected = { opportunityId: o.id, expectedStage: o.stage, expectedOwnerId: o.owner_id }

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
        setError(r.error === 'not_allowed' ? p.notYours : errors[r.error] ?? errors.failed)
      }
    })

  const loadLinks = async () => {
    setLinks('loading')
    try {
      const r = await loadOpportunityLinksAction({ customerId: o.customer_id })
      setLinks(r.ok ? r.links : 'failed')
    } catch {
      setLinks('failed')
    }
  }

  /** Opens a box (or closes the one that is open). Nothing typed carries over. */
  const show = (b: Box) => {
    setError(null)
    setLink('')
    setTo('')
    setReason('')
    setGiveTo('')
    setBox(box === b ? null : b)
    // Read the first time a form that offers a link is opened, and again after a failed read.
    if ((b === 'won' || b === 'move') && (links === null || links === 'failed')) void loadLinks()
  }

  /** The picked link, only of the kinds `allowed` — a sale or layaway is never sent as a quote. */
  const linkValue = (allowed: ReadonlyArray<'sale' | 'layaway' | 'quote'>): { kind: 'sale' | 'layaway' | 'quote'; id: string } | null => {
    const [kind, id] = link.split(':')
    return (kind === 'sale' || kind === 'layaway' || kind === 'quote') && allowed.includes(kind) && id ? { kind, id } : null
  }
  const money = (n: number | null) => (n == null ? '' : ` · ${formatMoney(n)}`)

  /** The link picker. `only` = just the custom quotes (moving to Quote given). */
  const linkPicker = (label: string, only: 'quotes' | 'all') => {
    if (links === null || links === 'loading') return <p className="text-xs text-muted">{p.linksLoading}</p>
    if (links === 'failed') return <p className="text-xs text-warning">{p.linksFailed}</p>
    const sales = only === 'all' ? links.sales : []
    const layaways = only === 'all' ? links.layaways : []
    if (sales.length + layaways.length + links.quotes.length === 0) return null
    return (
      <label className="block text-xs font-semibold text-text-secondary">
        {label}
        <select className={`${input} mt-1`} value={link} onChange={(e) => setLink(e.target.value)}>
          <option value="">{p.linkNone}</option>
          {sales.map((s) => (
            <option key={s.id} value={`sale:${s.id}`}>
              {p.linkSale.replace('{n}', s.number)}
              {money(s.amount)}
            </option>
          ))}
          {layaways.map((l) => (
            <option key={l.id} value={`layaway:${l.id}`}>
              {p.linkLayaway.replace('{n}', l.number)}
              {money(l.amount)}
            </option>
          ))}
          {links.quotes.map((q) => (
            <option key={q.id} value={`quote:${q.id}`}>
              {p.linkQuote.replace('{n}', q.number)}
              {money(q.amount)}
            </option>
          ))}
        </select>
      </label>
    )
  }

  const lostWords = o.lost_reason === OPP_LOST_CUSTOMER_DELETED ? p.lostCustomerDeleted : o.lost_reason

  if (box === 'edit') {
    return (
      <li className="p-3">
        <OpportunityForm
          customerId={o.customer_id}
          userId={userId}
          canManage={canManage}
          customerSalesperson={null}
          staff={staff}
          editing={o}
          onDone={() => setBox(null)}
        />
      </li>
    )
  }

  return (
    <li className="space-y-2 p-3 text-sm">
      {showCustomer ? (
        <Link href={`/customers/${o.customer_id}/sales-crm`} className="block font-semibold text-blue hover:underline">
          {o.customer_name}
        </Link>
      ) : null}
      <p className="font-medium text-foreground">{o.title}</p>
      <p className="flex flex-wrap gap-x-2 text-xs text-text-secondary">
        {showStage ? <span className="font-semibold text-navy">{p.stages[o.stage]}</span> : null}
        {o.from_heart ? <span className="font-semibold">♥ {p.fromHeart}</span> : null}
        <span>{p.kinds[o.kind]}</span>
        {o.estimated_value != null ? <span className="font-mono">{formatMoney(o.estimated_value)}</span> : null}
        {o.expected_on ? <span>{p.expected.replace('{date}', shortDate(o.expected_on, timeZone))}</span> : null}
        <span>{unowned ? p.unowned : o.owner_name}</span>
        {!open && o.closed_at ? <span className="font-mono">{shortDateTime(o.closed_at, timeZone)}</span> : null}
      </p>
      {open ? (
        <p className={`text-xs ${o.next_followup_on ? 'text-text-secondary' : 'text-warning'}`}>
          {o.next_followup_on ? p.nextFollowup.replace('{date}', shortDate(o.next_followup_on, timeZone)) : p.noNextStep}
        </p>
      ) : o.stage === 'lost' && lostWords ? (
        <p className="text-xs text-text-secondary">{p.lostBecause.replace('{reason}', lostWords)}</p>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
          {error}
        </p>
      ) : null}

      {mayAct ? (
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={btn} disabled={pending} onClick={() => show('move')}>
            {p.moveTo}
          </button>
          <button type="button" className={btn} disabled={pending} onClick={() => show('won')}>
            {p.won}
          </button>
          <button type="button" className={btn} disabled={pending} onClick={() => show('lost')}>
            {p.lost}
          </button>
          <button type="button" className={btn} disabled={pending} onClick={() => show('edit')}>
            {p.edit}
          </button>
          {o.owner_id !== userId ? (
            <button type="button" className={btn} disabled={pending} onClick={() => run(() => assignOpportunityAction({ ...expected, toUserId: userId }))}>
              {p.takeIt}
            </button>
          ) : null}
          {canManage ? (
            <button type="button" className={btn} disabled={pending} onClick={() => show('give')}>
              {p.give}
            </button>
          ) : null}
        </div>
      ) : null}

      {mayAct && box === 'move' ? (
        <div className="space-y-2 rounded-md border border-border bg-background p-2">
          <label className="block text-xs font-semibold text-text-secondary">
            {p.moveTo}
            <select className={`${input} mt-1`} value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="">—</option>
              {OPEN_STAGES.filter((s) => s !== o.stage).map((s) => (
                <option key={s} value={s}>
                  {p.stages[s]}
                </option>
              ))}
            </select>
          </label>
          {to === 'quoted' ? linkPicker(p.quoteLink, 'quotes') : null}
          <button
            type="button"
            className={primary}
            disabled={pending || to === ''}
            onClick={() => run(() => moveOpportunityAction({ ...expected, to, quoteId: to === 'quoted' ? linkValue(['quote'])?.id ?? null : null }))}
          >
            {pending ? p.saving : p.move}
          </button>
        </div>
      ) : null}

      {mayAct && box === 'won' ? (
        <div className="space-y-2 rounded-md border border-border bg-background p-2">
          {linkPicker(p.wonLink, 'all')}
          <button
            type="button"
            className={primary}
            disabled={pending}
            onClick={() => run(() => winOpportunityAction({ ...expected, link: linkValue(['sale', 'layaway', 'quote']) }))}
          >
            {pending ? p.saving : p.confirmWon}
          </button>
        </div>
      ) : null}

      {mayAct && box === 'lost' ? (
        <div className="space-y-2 rounded-md border border-border bg-background p-2">
          <label className="block text-xs font-semibold text-text-secondary">
            {p.lostReason}
            <textarea
              className={`${input} mt-1`}
              rows={2}
              maxLength={300}
              value={reason}
              placeholder={p.lostReasonPlaceholder}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <button
            type="button"
            className={primary}
            disabled={pending || reason.trim() === ''}
            onClick={() => run(() => loseOpportunityAction({ ...expected, reason }))}
          >
            {pending ? p.saving : p.confirmLost}
          </button>
        </div>
      ) : null}

      {mayAct && canManage && box === 'give' ? (
        <div className="space-y-2 rounded-md border border-border bg-background p-2">
          <label className="block text-xs font-semibold text-text-secondary">
            {p.giveTo}
            <select className={`${input} mt-1`} value={giveTo} onChange={(e) => setGiveTo(e.target.value)}>
              <option value="">—</option>
              {o.owner_id !== null ? <option value={NOBODY}>{p.nobody}</option> : null}
              {staff
                .filter((s) => s.id !== o.owner_id)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </select>
          </label>
          <button
            type="button"
            className={primary}
            disabled={pending || giveTo === ''}
            onClick={() => run(() => assignOpportunityAction({ ...expected, toUserId: giveTo === NOBODY ? null : giveTo }))}
          >
            {pending ? p.saving : p.confirmGive}
          </button>
        </div>
      ) : null}
    </li>
  )
}
