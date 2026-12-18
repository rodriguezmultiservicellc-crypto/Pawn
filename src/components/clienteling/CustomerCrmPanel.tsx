'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CalendarBlank, Handshake, Trash, UserSwitch } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import {
  DATE_KINDS,
  PREFERENCE_METALS,
  dateText,
  mayChangeSalesperson,
  type PreferencesInput,
} from '@/lib/clienteling/model'
import type { CustomerCrm, StaffOption } from '@/lib/clienteling/server'
import { TIMELINE_CHANGED } from '@/lib/clienteling/timeline'
import {
  addDateAction,
  removeDateAction,
  savePreferencesAction,
  setSalespersonAction,
} from '@/app/(staff)/customers/[id]/clienteling-actions'

const card = 'rounded-xl border border-border bg-card p-5'
const input =
  'w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10'
const primary =
  'rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50'
const secondary =
  'rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-background disabled:opacity-50'

function shortDate(iso: string | null, timeZone: string, lang: string): string {
  if (!iso) return ''
  return new Date(iso).toLocaleDateString(lang === 'es' ? 'es-US' : 'en-US', { timeZone, month: 'short', day: 'numeric', year: 'numeric' })
}

/** Shown in place of the Sales CRM when its data could not be read. */
export function CustomerCrmUnavailable() {
  const { t } = useI18n()
  return (
    <p role="alert" className="rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">
      {t.clienteling.errors.loadFailed}
    </p>
  )
}

export function CustomerCrmPanel({
  customerId,
  userId,
  canManage,
  crm,
  staff,
  birthday,
  contact,
  opportunities,
  followups,
  appointments = null,
  wishlist,
  timeline,
  notes,
}: {
  customerId: string
  userId: string
  /** 'clienteling.manage': may change someone else's customer. */
  canManage: boolean
  crm: CustomerCrm
  staff: StaffOption[]
  /** customers.date_of_birth (YYYY-MM-DD) or null. Shown, not edited here. */
  birthday: string | null
  /** The Contact card (log a call or visit, send a text or email), rendered by the page's server wrapper (CustomerCrmTab). */
  contact: React.ReactNode
  /** The opportunities card (what the customer is shopping for), rendered by the page's server wrapper (CustomerCrmTab). */
  opportunities: React.ReactNode
  /** The follow-ups card, rendered by the page's server wrapper (CustomerCrmTab). */
  followups: React.ReactNode
  /** The appointments card (patches/0327), rendered by the page's server wrapper. */
  appointments?: React.ReactNode
  /** The wish list card, rendered by the tab's server wrapper. */
  wishlist: React.ReactNode
  /** The timeline card, rendered by the page's server wrapper (CustomerCrmTab). */
  timeline: React.ReactNode
  /** The staff notes section, rendered on the server. */
  notes: React.ReactNode
}) {
  const { t, lang } = useI18n()
  const timeZone = useShopTimeZone()
  const c = t.clienteling
  const errors = c.errors as Record<string, string>
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const done = (r: { ok: true } | { ok: false; error: string }, after?: () => void) => {
    if (r.ok) {
      setError(null)
      after?.()
      router.refresh()
    } else {
      setError(errors[r.error] ?? errors.failed)
    }
  }

  // ── Salesperson ──────────────────────────────────────────────────────────
  const current = crm.salesperson?.id ?? null
  const mayChange = mayChangeSalesperson({ current, userId, canManage })
  const [handing, setHanding] = useState(false)
  const [to, setTo] = useState('')
  const [reason, setReason] = useState('')
  // With only 'use', a customer may be given to someone else only when it is mine.
  const mayGiveAway = canManage || current === userId
  const closeHandOver = () => {
    setHanding(false)
    setTo('')
    setReason('')
  }
  /** `withReason`: only the hand-over box sends what was typed in it. */
  const setSalesperson = (toUserId: string | null, withReason = false) =>
    start(async () => {
      const r = await setSalespersonAction({ customerId, toUserId, reason: withReason ? reason : '' })
      done(r, closeHandOver)
      // The timeline on this page lists every change of salesperson, and
      // reloads only on this event. Dates and preferences are not on it.
      if (r.ok) window.dispatchEvent(new Event(TIMELINE_CHANGED))
    })

  // ── Dates ────────────────────────────────────────────────────────────────
  const [d, setD] = useState({ kind: 'anniversary', label: '', month: '1', day: '', year: '' })
  const addDate = () =>
    start(async () => {
      done(await addDateAction({ customerId, ...d }), () => setD({ kind: 'anniversary', label: '', month: '1', day: '', year: '' }))
    })
  const birthdayParts = birthday ? birthday.split('-').map(Number) : null

  // ── Preferences ──────────────────────────────────────────────────────────
  const p0 = crm.preferences
  const [p, setP] = useState<PreferencesInput>({
    ring_size: p0.ring_size ?? '',
    partner_name: p0.partner_name ?? '',
    partner_ring_size: p0.partner_ring_size ?? '',
    metals: p0.metals,
    style_notes: p0.style_notes ?? '',
    budget_min: p0.budget_min == null ? '' : String(p0.budget_min),
    budget_max: p0.budget_max == null ? '' : String(p0.budget_max),
    no_followups: p0.no_followups,
  })
  const [saved, setSaved] = useState(false)
  const editP = (next: PreferencesInput) => {
    setSaved(false)
    setP(next)
  }
  const savePrefs = () =>
    start(async () => {
      setSaved(false)
      done(await savePreferencesAction({ customerId, values: p }), () => setSaved(true))
    })
  const toggleMetal = (m: string) =>
    editP({ ...p, metals: p.metals.includes(m) ? p.metals.filter((x) => x !== m) : [...p.metals, m] })

  return (
    <div className="space-y-4">
      {error ? (
        <p role="alert" className="sticky top-2 z-10 rounded-xl border border-danger/30 bg-card px-4 py-2 text-sm text-danger shadow-lg">
          {error}
        </p>
      ) : null}

      {/* Salesperson */}
      <section className={card}>
        <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-navy">
          <Handshake size={16} weight="bold" />
          {c.salesperson.title}
        </h3>
        {crm.salesperson ? (
          <p className="text-sm text-foreground">
            <span className="font-semibold">{crm.salesperson.name}</span>{' '}
            <span className="text-muted">{c.salesperson.since.replace('{date}', shortDate(crm.salesperson.since, timeZone, lang))}</span>
          </p>
        ) : (
          <>
            <p className="text-sm font-semibold text-foreground">{c.salesperson.none}</p>
            <p className="text-xs text-muted">{c.salesperson.noneHelp}</p>
          </>
        )}

        {mayChange ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {current !== userId ? (
              <button type="button" className={primary} disabled={pending} onClick={() => setSalesperson(userId)}>
                {c.salesperson.take}
              </button>
            ) : null}
            {mayGiveAway ? (
              <button type="button" className={secondary} disabled={pending} onClick={() => setHanding(!handing)}>
                <span className="inline-flex items-center gap-1.5">
                  <UserSwitch size={14} weight="bold" />
                  {c.salesperson.handOver}
                </span>
              </button>
            ) : null}
            {current !== null ? (
              <button type="button" className={secondary} disabled={pending} onClick={() => setSalesperson(null)}>
                {c.salesperson.release}
              </button>
            ) : null}
          </div>
        ) : null}

        {handing ? (
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <label className="text-xs font-semibold text-text-secondary">
              {c.salesperson.to}
              <select className={`${input} mt-1`} value={to} onChange={(e) => setTo(e.target.value)}>
                <option value="">{c.salesperson.pick}</option>
                {staff
                  .filter((s) => s.id !== current)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="text-xs font-semibold text-text-secondary">
              {c.salesperson.reason}
              <input className={`${input} mt-1`} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
            </label>
            <div className="flex gap-2 sm:col-span-2">
              <button type="button" className={primary} disabled={pending || to === ''} onClick={() => setSalesperson(to, true)}>
                {pending ? c.salesperson.saving : c.salesperson.save}
              </button>
              <button type="button" className={secondary} disabled={pending} onClick={closeHandOver}>
                {c.salesperson.cancel}
              </button>
            </div>
          </div>
        ) : null}

        {crm.history.length > 0 ? (
          <details className="mt-4 text-sm">
            <summary className="cursor-pointer text-xs font-semibold text-blue">{c.salesperson.history}</summary>
            <ul className="mt-2 space-y-1 text-xs text-text-secondary">
              {crm.history.map((e) => (
                <li key={e.id}>
                  {c.salesperson.historyLine
                    .replace('{date}', shortDate(e.created_at, timeZone, lang))
                    .replace('{from}', e.from ?? c.salesperson.nobody)
                    .replace('{to}', e.to ?? c.salesperson.nobody)}
                  {' · '}
                  {c.salesperson.how[e.how]}
                  {e.by ? ` · ${c.salesperson.by.replace('{name}', e.by)}` : ''}
                  {e.reason ? ` · ${e.reason}` : ''}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>

      {contact}

      {opportunities}

      {followups}
      {appointments}

      {/* Important dates */}
      <section className={card}>
        <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-navy">
          <CalendarBlank size={16} weight="bold" />
          {c.dates.title}
        </h3>
        <ul className="space-y-1.5 text-sm">
          {birthdayParts ? (
            <li className="flex items-center justify-between gap-2">
              <span>
                <span className="font-semibold text-foreground">{c.dates.birthday}</span>{' '}
                <span className="font-mono text-xs text-text-secondary">
                  {dateText({ month: birthdayParts[1], day: birthdayParts[2], year: birthdayParts[0] }, c.months)}
                </span>
              </span>
              <span className="text-xs text-muted">{c.dates.birthdayHelp}</span>
            </li>
          ) : null}
          {crm.dates.map((x) => (
            <li key={x.id} className="flex items-center justify-between gap-2">
              <span>
                <span className="font-semibold text-foreground">{x.label ?? c.dates.kinds[x.kind]}</span>{' '}
                <span className="font-mono text-xs text-text-secondary">{dateText(x, c.months)}</span>
              </span>
              <button
                type="button"
                className="inline-flex items-center gap-1 text-xs text-danger hover:underline disabled:opacity-50"
                disabled={pending}
                onClick={() => start(async () => done(await removeDateAction({ customerId, dateId: x.id })))}
              >
                <Trash size={12} weight="bold" />
                {c.dates.remove}
              </button>
            </li>
          ))}
          {crm.dates.length === 0 ? <li className="text-xs text-muted">{c.dates.empty}</li> : null}
        </ul>

        <div className="mt-4 grid gap-2 sm:grid-cols-6">
          <label className="text-xs font-semibold text-text-secondary sm:col-span-2">
            {c.dates.kind}
            <select className={`${input} mt-1`} value={d.kind} onChange={(e) => setD({ ...d, kind: e.target.value })}>
              {DATE_KINDS.map((k) => (
                <option key={k} value={k}>
                  {c.dates.kinds[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-semibold text-text-secondary">
            {c.dates.label}
            <input
              className={`${input} mt-1`}
              value={d.label}
              maxLength={60}
              placeholder={c.dates.labelPlaceholder}
              onChange={(e) => setD({ ...d, label: e.target.value })}
            />
          </label>
          <label className="text-xs font-semibold text-text-secondary">
            {c.dates.month}
            <select className={`${input} mt-1`} value={d.month} onChange={(e) => setD({ ...d, month: e.target.value })}>
              {c.months.map((m, i) => (
                <option key={m} value={String(i + 1)}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-semibold text-text-secondary">
            {c.dates.day}
            <input className={`${input} mt-1 font-mono`} inputMode="numeric" value={d.day} maxLength={2} onChange={(e) => setD({ ...d, day: e.target.value })} />
          </label>
          <label className="text-xs font-semibold text-text-secondary">
            {c.dates.year}
            <input className={`${input} mt-1 font-mono`} inputMode="numeric" value={d.year} maxLength={4} onChange={(e) => setD({ ...d, year: e.target.value })} />
          </label>
        </div>
        <button type="button" className={`${secondary} mt-3`} disabled={pending || d.day === ''} onClick={addDate}>
          {c.dates.add}
        </button>
      </section>

      {/* Preferences */}
      <section className={card}>
        <h3 className="mb-3 text-sm font-semibold text-navy">{c.preferences.title}</h3>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-xs font-semibold text-text-secondary">
            {c.preferences.ringSize}
            <input className={`${input} mt-1`} value={p.ring_size} maxLength={20} onChange={(e) => editP({ ...p, ring_size: e.target.value })} />
          </label>
          <label className="text-xs font-semibold text-text-secondary">
            {c.preferences.partnerName}
            <input className={`${input} mt-1`} value={p.partner_name} maxLength={120} onChange={(e) => editP({ ...p, partner_name: e.target.value })} />
          </label>
          <label className="text-xs font-semibold text-text-secondary">
            {c.preferences.partnerRingSize}
            <input className={`${input} mt-1`} value={p.partner_ring_size} maxLength={20} onChange={(e) => editP({ ...p, partner_ring_size: e.target.value })} />
          </label>
          <label className="text-xs font-semibold text-text-secondary">
            {c.preferences.budgetMin}
            <input className={`${input} mt-1 font-mono`} inputMode="decimal" value={p.budget_min} onChange={(e) => editP({ ...p, budget_min: e.target.value })} />
          </label>
          <label className="text-xs font-semibold text-text-secondary">
            {c.preferences.budgetMax}
            <input className={`${input} mt-1 font-mono`} inputMode="decimal" value={p.budget_max} onChange={(e) => editP({ ...p, budget_max: e.target.value })} />
          </label>
        </div>
        <fieldset className="mt-3">
          <legend className="text-xs font-semibold text-text-secondary">{c.preferences.metals}</legend>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1.5">
            {PREFERENCE_METALS.map((m) => (
              <label key={m} className="inline-flex items-center gap-1.5 text-sm text-foreground">
                <input type="checkbox" className="h-4 w-4" checked={p.metals.includes(m)} onChange={() => toggleMetal(m)} />
                {c.preferences.metal[m]}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="mt-3 block text-xs font-semibold text-text-secondary">
          {c.preferences.styleNotes}
          <textarea
            className={`${input} mt-1`}
            rows={3}
            maxLength={1000}
            value={p.style_notes}
            placeholder={c.preferences.styleNotesPlaceholder}
            onChange={(e) => editP({ ...p, style_notes: e.target.value })}
          />
        </label>
        <label className="mt-3 flex items-start gap-2 text-sm text-foreground">
          <input type="checkbox" className="mt-0.5 h-4 w-4" checked={p.no_followups} onChange={(e) => editP({ ...p, no_followups: e.target.checked })} />
          <span>
            {c.preferences.noFollowups}
            <span className="block text-xs text-muted">{c.preferences.noFollowupsHelp}</span>
          </span>
        </label>
        <div className="mt-4 flex items-center gap-3">
          <button type="button" className={primary} disabled={pending} onClick={savePrefs}>
            {pending ? c.salesperson.saving : c.preferences.save}
          </button>
          {saved ? <span className="text-sm text-success">{c.preferences.saved}</span> : null}
        </div>
      </section>

      {wishlist}

      {timeline}

      {/* Notes (record_notes, kind 'customer') */}
      {notes}
    </div>
  )
}
