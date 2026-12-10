'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Eye, Megaphone, Prohibit } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { CHAIN_FLAG_REASON_MAX } from '@/lib/customers/chain-flags'
import type { ChainFlagView } from '@/lib/customers/chain-flags-server'
import {
  acknowledgeChainFlagAction,
  fileChainFlagAction,
  requestChainFlagReviewAction,
  type ChainFlagError,
} from '@/app/(staff)/customers/chain-flag-actions'

/**
 * Chain warnings on the customer page (patches/0224). Only for a store of a
 * chain. Approved warnings that match this customer (they also come up as
 * blocking alerts), the warnings this store filed that are pending or were
 * turned down, and "Warn the other stores" ('customers.chain_flag').
 * Outside any form: no field has a name, every button is type="button".
 */
export default function ChainWarningsSection({
  customerId,
  approved,
  filedHere,
  canFlag,
  timeZone,
}: {
  customerId: string
  approved: ChainFlagView[]
  filedHere: ChainFlagView[]
  canFlag: boolean
  timeZone: string
}) {
  const { t, lang } = useI18n()
  const cf = t.common.chainFlags
  const router = useRouter()
  const [pending, start] = useTransition()
  const [filing, setFiling] = useState(false)
  const [reason, setReason] = useState('')
  const [reviewFor, setReviewFor] = useState<string | null>(null)
  const [reviewNotes, setReviewNotes] = useState('')
  const [error, setError] = useState<string | null>(null)

  const fmt = (iso: string) =>
    new Intl.DateTimeFormat(lang === 'es' ? 'es-US' : 'en-US', { dateStyle: 'medium', timeZone }).format(new Date(iso))
  const errText = (e: ChainFlagError) =>
    ({
      validation_failed: cf.errValidation,
      not_found: cf.errNotFound,
      not_in_chain: cf.errNotInChain,
      no_identity: cf.errNoIdentity,
      already_flagged: cf.errAlreadyFlagged,
      not_allowed: cf.errNotAllowed,
      wrong_status: cf.errWrongStatus,
      already_requested: cf.errAlreadyRequested,
      generic: cf.errGeneric,
    })[e]

  function run(fn: () => Promise<{ ok: true } | { ok: false; error: ChainFlagError }>, after?: () => void) {
    setError(null)
    start(async () => {
      const r = await fn()
      if (!r.ok) setError(errText(r.error))
      else {
        after?.()
        router.refresh()
      }
    })
  }

  // One open warning per customer: the server refuses a second (already_flagged).
  const canFile = canFlag && !filedHere.some((f) => f.status === 'pending')
  if (approved.length === 0 && filedHere.length === 0 && !canFlag) return null

  const by = (f: ChainFlagView) =>
    cf.filedBy.replace('{name}', f.flagged_by_name ?? '—').replace('{store}', f.source_store).replace('{date}', fmt(f.created_at))

  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
          <Megaphone size={16} weight="bold" className="text-danger" />
          {t.common.chainFlags.pageTitle}
        </h2>
        {canFile && !filing ? (
          <button
            type="button"
            onClick={() => setFiling(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:border-danger/40 hover:bg-danger/5 hover:text-danger"
          >
            <Megaphone size={12} weight="bold" />
            {cf.warnOthers}
          </button>
        ) : null}
      </div>

      {approved.length || filedHere.length ? (
        <ul className="mt-3 flex flex-col gap-2">
          {approved.map((f) => (
            <li key={f.id} className="rounded-lg border border-danger/30 bg-danger/5 px-3 py-2">
              <div className="flex items-start gap-3">
                <Prohibit size={16} weight="bold" className="mt-0.5 text-danger" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-danger">{cf.badge.replace('{store}', f.source_store)}</div>
                  <p className="mt-0.5 whitespace-pre-line text-sm text-foreground">{f.reason}</p>
                  <p className="mt-1 text-xs text-muted">{by(f)}</p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  {f.acknowledged ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-success">
                      <Eye size={12} weight="bold" />
                      {cf.seen}
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => run(() => acknowledgeChainFlagAction({ flagId: f.id, customerId }))}
                      className="rounded-md border border-border bg-card px-2 py-1 text-xs font-semibold text-foreground hover:bg-background disabled:opacity-50"
                    >
                      {cf.markSeen}
                    </button>
                  )}
                  {canFlag ? (
                    f.review_requested ? (
                      <span className="text-xs text-muted">{cf.reviewAsked}</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setReviewFor(f.id)
                          setReviewNotes('')
                        }}
                        className="text-xs font-semibold text-blue hover:underline"
                      >
                        {cf.askReview}
                      </button>
                    )
                  ) : null}
                </div>
              </div>
              {reviewFor === f.id ? (
                <div className="mt-2 flex flex-col gap-2 border-t border-danger/20 pt-2">
                  <label className="flex flex-col gap-1 text-xs font-semibold text-foreground">
                    {cf.reviewNotesLabel}
                    <textarea
                      value={reviewNotes}
                      onChange={(e) => setReviewNotes(e.target.value)}
                      maxLength={1000}
                      rows={2}
                      className="rounded-xl border-2 border-border bg-card px-3 py-2 text-sm font-normal outline-none focus:border-blue"
                    />
                  </label>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setReviewFor(null)}
                      className="rounded-xl border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-background"
                    >
                      {cf.cancel}
                    </button>
                    <button
                      type="button"
                      disabled={pending || !reviewNotes.trim()}
                      onClick={() =>
                        run(
                          () => requestChainFlagReviewAction({ flagId: f.id, customerId, notes: reviewNotes }),
                          () => setReviewFor(null),
                        )
                      }
                      className="rounded-xl bg-gold px-3 py-1.5 text-xs font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
                    >
                      {cf.sendReview}
                    </button>
                  </div>
                </div>
              ) : null}
            </li>
          ))}
          {filedHere.map((f) => (
            <li key={f.id} className="rounded-lg border border-border bg-background px-3 py-2">
              <div className="text-xs font-bold text-text-secondary">
                {f.status === 'pending' ? cf.pending : cf.rejected}
              </div>
              <p className="mt-0.5 whitespace-pre-line text-sm text-foreground">{f.reason}</p>
              {f.review_notes ? <p className="mt-1 text-xs italic text-muted">{f.review_notes}</p> : null}
              <p className="mt-1 text-xs text-muted">{by(f)}</p>
            </li>
          ))}
        </ul>
      ) : null}

      {filing ? (
        <div className="mt-3 flex flex-col gap-3 rounded-lg border border-border bg-background p-3">
          <p className="text-xs text-text-secondary">{cf.warnHelp}</p>
          <label className="flex flex-col gap-1 text-sm font-semibold text-foreground">
            {cf.reasonLabel}
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={CHAIN_FLAG_REASON_MAX}
              rows={3}
              placeholder={cf.reasonPlaceholder}
              autoFocus
              className="rounded-xl border-2 border-border bg-card px-3 py-2 text-sm font-normal outline-none focus:border-blue"
            />
          </label>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setFiling(false)}
              className="rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-background"
            >
              {cf.cancel}
            </button>
            <button
              type="button"
              disabled={pending || !reason.trim()}
              onClick={() =>
                run(
                  () => fileChainFlagAction({ customerId, reason }),
                  () => {
                    setFiling(false)
                    setReason('')
                  },
                )
              }
              className="rounded-xl bg-danger px-4 py-2 text-sm font-bold text-white hover:opacity-90 disabled:opacity-50"
            >
              {pending ? cf.sending : cf.send}
            </button>
          </div>
        </div>
      ) : null}

      {error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
    </section>
  )
}
