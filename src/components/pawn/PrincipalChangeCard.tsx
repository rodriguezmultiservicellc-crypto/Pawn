'use client'

/**
 * Change a pawn's principal the same day (patches/0278). Shown on the ticket
 * page: the button only while the database allows it (and the person holds
 * 'pawn.change_principal'), the changes made, and — after a change — the
 * reminder to print the ticket again and have the customer sign it.
 */

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CurrencyDollar, Printer, Warning } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { formatMoney, shortDate } from '@/lib/format/money'
import { OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { parsePrincipal } from '@/lib/pawn/principal-change'
import type { PrincipalChangeView } from '@/lib/pawn/principal-change-server'
import { changePrincipalAction, type PrincipalChangeResult } from '@/app/(staff)/pawn/[id]/principal-actions'

export function PrincipalChangeCard({
  loanId,
  principal,
  view,
}: {
  loanId: string
  principal: number
  view: PrincipalChangeView
}) {
  const { t } = useI18n()
  const p = t.pawn.principalChange
  const timeZone = useShopTimeZone()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  if (!view.allowed && view.history.length === 0) return null

  const next = parsePrincipal(amount)
  const diff = next === null ? null : Math.round((next - principal) * 100) / 100

  const errText = (r: Extract<PrincipalChangeResult, { ok: false }>): string => {
    if (r.error === 'register_closed') {
      const name = r.detail?.split(':')[1]
      return name ? p.errors.register_closed_named.replace('{name}', name) : p.errors.register_closed
    }
    if (r.error === 'below_min') return p.errors.below_min.replace('{amount}', formatMoney(Number(r.detail ?? 0)))
    if (r.error === 'rate_cap') return p.errors.rate_cap.replace('{rate}', `${(Number(r.detail ?? 0) * 100).toFixed(2)}%`)
    return p.errors[r.error]
  }

  const save = () =>
    start(async () => {
      setError(null)
      const r = await changePrincipalAction(loanId, amount, reason)
      if (!r.ok) {
        setError(errText(r))
        return
      }
      setOpen(false)
      setAmount('')
      setReason('')
      router.refresh()
    })

  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-4">
      {view.reprintNeeded ? (
        <div className="flex items-start gap-2 rounded-md border border-warning/30 bg-warning/5 px-3 py-2 text-sm text-warning">
          <Printer size={18} weight="bold" className="mt-0.5 shrink-0" />
          <span>{p.reprint}</span>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-semibold text-foreground">{p.title}</div>
        {view.allowed && !open ? (
          <button type="button" onClick={() => setOpen(true)} className={OUTLINE_BTN}>
            <CurrencyDollar size={16} />
            {p.open}
          </button>
        ) : null}
      </div>
      {view.allowed && !open ? <p className="text-xs text-muted">{p.help}</p> : null}

      {open ? (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-sm">
              <span className="font-semibold text-text-secondary">{p.current}</span>
              <div className="font-mono text-foreground">{formatMoney(principal)}</div>
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-semibold text-text-secondary">{p.newAmount}</span>
              <input
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                inputMode="decimal"
                autoFocus
                className="h-11 w-full rounded-md border border-border bg-background px-3 font-mono"
              />
            </label>
          </div>
          {diff !== null && diff !== 0 ? (
            <p className={`text-sm font-semibold ${diff > 0 ? 'text-danger' : 'text-success'}`}>
              {(diff > 0 ? p.giveMore : p.takeBack).replace('{amount}', formatMoney(Math.abs(diff)))}
            </p>
          ) : null}
          <label className="block space-y-1 text-sm">
            <span className="font-semibold text-text-secondary">{p.reason}</span>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              placeholder={p.reasonPlaceholder}
              className="h-11 w-full rounded-md border border-border bg-background px-3"
            />
          </label>
          <p className="flex items-start gap-1.5 text-xs text-muted">
            <Warning size={14} className="mt-0.5 shrink-0" />
            {p.warning}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={pending || next === null || diff === 0 || reason.trim().length < 3}
              onClick={save}
              className={`h-11 ${PRIMARY_BTN}`}
            >
              {p.save}
            </button>
            <button type="button" onClick={() => setOpen(false)} className={OUTLINE_BTN}>
              {t.common.cancel}
            </button>
          </div>
        </div>
      ) : null}
      {error ? <p className="text-sm text-danger">{error}</p> : null}

      {view.history.length > 0 ? (
        <ul className="space-y-1 border-t border-border pt-2 text-xs text-text-secondary">
          {view.history.map((h) => (
            <li key={h.id}>
              {p.historyLine
                .replace('{old}', formatMoney(h.old))
                .replace('{new}', formatMoney(h.next))
                .replace('{date}', shortDate(h.at, timeZone))
                .replace('{name}', h.by ?? '—')}
              {' — '}
              <span className="italic">{h.reason}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
