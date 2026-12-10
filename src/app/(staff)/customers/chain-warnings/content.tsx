'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import type { ChainFlagView } from '@/lib/customers/chain-flags-server'
import {
  decideChainFlagReviewAction,
  reviewChainFlagAction,
  revokeChainFlagAction,
  type ChainFlagError,
} from '../chain-flag-actions'

export type ReviewFlag = ChainFlagView & { id_number: string | null; phone: string | null; email: string | null }
export type ReviewRequest = { id: string; flag_id: string; store: string; notes: string; created_at: string }

export default function ChainWarningsReview({ flags, requests }: { flags: ReviewFlag[]; requests: ReviewRequest[] }) {
  const { t, lang } = useI18n()
  const cf = t.common.chainFlags
  const timeZone = useShopTimeZone()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)

  const fmt = (iso: string) =>
    new Intl.DateTimeFormat(lang === 'es' ? 'es-US' : 'en-US', { dateStyle: 'medium', timeZone }).format(new Date(iso))
  const errText = (e: ChainFlagError) =>
    e === 'not_allowed' ? cf.errNotAllowed : e === 'wrong_status' ? cf.errWrongStatus : e === 'not_found' ? cf.errNotFound : cf.errGeneric

  function run(fn: () => Promise<{ ok: true } | { ok: false; error: ChainFlagError }>) {
    setError(null)
    start(async () => {
      const r = await fn()
      if (!r.ok) setError(errText(r.error))
      else router.refresh()
    })
  }

  const byId = new Map(flags.map((f) => [f.id, f]))
  const pendingFlags = flags.filter((f) => f.status === 'pending')
  const approved = flags.filter((f) => f.status === 'approved')

  const notesBox = (key: string) => (
    <input
      value={notes[key] ?? ''}
      onChange={(e) => setNotes((n) => ({ ...n, [key]: e.target.value }))}
      maxLength={1000}
      placeholder={cf.notesLabel}
      aria-label={cf.notesLabel}
      className="min-w-0 flex-1 rounded-xl border-2 border-border bg-background px-3 py-1.5 text-sm outline-none focus:border-blue"
    />
  )
  const btn = 'rounded-xl px-3 py-1.5 text-xs font-bold disabled:opacity-50'

  const card = (f: ReviewFlag, actions: React.ReactNode) => (
    <li key={f.id} className="rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-semibold text-foreground">{f.full_name}</span>
        <span className="text-xs text-muted">
          {cf.filedBy.replace('{name}', f.flagged_by_name ?? '—').replace('{store}', f.source_store).replace('{date}', fmt(f.created_at))}
        </span>
      </div>
      <p className="mt-1 whitespace-pre-line text-sm text-foreground">{f.reason}</p>
      <p className="mt-1 text-xs text-text-secondary">
        {cf.identity}:{' '}
        {[
          f.id_number ? `${cf.idNumber} ${f.id_number}` : null,
          f.phone ? `${cf.phone} ${f.phone}` : null,
          f.email ? `${cf.email} ${f.email}` : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">{actions}</div>
    </li>
  )

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">{cf.pageTitle}</h1>
        <p className="mt-1 text-sm text-text-secondary">{cf.pageHelp}</p>
      </div>
      {error ? <p className="text-sm text-danger">{error}</p> : null}

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-foreground">{cf.pendingTitle}</h2>
        {pendingFlags.length === 0 ? <p className="text-sm text-muted">{cf.none}</p> : null}
        <ul className="space-y-2">
          {pendingFlags.map((f) =>
            card(
              f,
              <>
                {notesBox(f.id)}
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => run(() => reviewChainFlagAction({ flagId: f.id, approve: false, notes: notes[f.id] ?? '' }))}
                  className={`${btn} border border-border bg-card text-foreground hover:bg-background`}
                >
                  {cf.reject}
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => run(() => reviewChainFlagAction({ flagId: f.id, approve: true, notes: notes[f.id] ?? '' }))}
                  className={`${btn} bg-danger text-white hover:opacity-90`}
                >
                  {cf.approve}
                </button>
              </>,
            ),
          )}
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-foreground">{cf.reviewsTitle}</h2>
        {requests.length === 0 ? <p className="text-sm text-muted">{cf.none}</p> : null}
        <ul className="space-y-2">
          {requests.map((r) => {
            const f = byId.get(r.flag_id)
            if (!f) return null
            return card(
              f,
              <>
                <div className="w-full rounded-lg border border-warning/30 bg-warning/5 px-3 py-2 text-sm">
                  <div className="text-xs font-semibold text-text-secondary">
                    {cf.askedBy.replace('{store}', r.store).replace('{date}', fmt(r.created_at))}
                  </div>
                  <p className="whitespace-pre-line text-foreground">{r.notes}</p>
                </div>
                {notesBox(`r:${r.id}`)}
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => run(() => decideChainFlagReviewAction({ reviewId: r.id, accept: false, notes: notes[`r:${r.id}`] ?? '' }))}
                  className={`${btn} border border-border bg-card text-foreground hover:bg-background`}
                >
                  {cf.rejectReview}
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => run(() => decideChainFlagReviewAction({ reviewId: r.id, accept: true, notes: notes[`r:${r.id}`] ?? '' }))}
                  className={`${btn} bg-gold text-navy hover:bg-gold-2`}
                >
                  {cf.acceptReview}
                </button>
              </>,
            )
          })}
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-foreground">{cf.approvedTitle}</h2>
        {approved.length === 0 ? <p className="text-sm text-muted">{cf.none}</p> : null}
        <ul className="space-y-2">
          {approved.map((f) =>
            card(
              f,
              <>
                {notesBox(`v:${f.id}`)}
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => run(() => revokeChainFlagAction({ flagId: f.id, notes: notes[`v:${f.id}`] ?? '' }))}
                  className={`${btn} border border-border bg-card text-foreground hover:bg-background`}
                >
                  {cf.revoke}
                </button>
              </>,
            ),
          )}
        </ul>
      </section>
    </div>
  )
}
