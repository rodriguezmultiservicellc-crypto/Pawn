'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { createPortal } from 'react-dom'
import { Prohibit, Warning, ShieldCheck } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import type { AlertKind } from '@/lib/customers/alerts'
import {
  overrideCustomerAlertsAction,
  type OverrideResult,
  type PickedCustomerAlerts,
} from '@/app/(staff)/customers/alert-actions'

/**
 * What comes up when a customer with alerts is picked (patches/0222).
 * Warnings: read and continue. Blocked (a blocking alert or the ban): the
 * clerk picks another customer, or the transaction is overridden — by the
 * person signed in when they hold 'customers.alert_override', or by someone
 * who holds it typing their PIN here. The server writes the override; the
 * transaction's own action finds it (customerAlertGate).
 */
export default function CustomerAlertDialog({
  customerId,
  customerLabel,
  kinds,
  info,
  onContinue,
  onPickAnother,
}: {
  customerId: string
  customerLabel: string
  kinds: AlertKind[]
  info: PickedCustomerAlerts
  /** Closed: warnings read, or the override was approved (its approver's name). */
  onContinue: (override: { approvedBy: string | null } | null) => void
  onPickAnother: () => void
}) {
  const { t } = useI18n()
  const ca = t.common.customerAlerts
  const [reason, setReason] = useState('')
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const firstRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    firstRef.current?.focus()
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      if (info.blocked) onPickAnother()
      else onContinue(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [info.blocked, onContinue, onPickAnother])

  const errText = (r: Extract<OverrideResult, { ok: false }>['error']) =>
    r === 'pin_wrong'
      ? ca.errPinWrong
      : r === 'pin_locked'
        ? ca.errPinLocked
        : r === 'pin_off'
          ? ca.errPinOff
          : r === 'not_allowed'
            ? ca.errNotAllowed
            : r === 'not_blocked'
              ? ca.errNotBlocked
              : r === 'not_found'
                ? ca.errNotFound
                : ca.errGeneric

  function override(withPin: boolean) {
    setError(null)
    start(async () => {
      const r = await overrideCustomerAlertsAction({
        customerId,
        kinds,
        reason,
        pin: withPin ? pin : undefined,
      })
      if (r.ok) onContinue({ approvedBy: r.approvedBy })
      else {
        if (r.error === 'not_blocked') onContinue(null)
        setError(errText(r.error))
        setPin('')
      }
    })
  }

  const blocked = info.blocked
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy/40 p-4">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="customer-alert-title"
        className="w-full max-w-lg rounded-xl border border-border bg-card p-5 shadow-lg"
      >
        <div className="flex items-start gap-3">
          <span
            className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${
              blocked ? 'bg-danger/10 text-danger' : 'bg-warning/10 text-warning'
            }`}
          >
            {blocked ? <Prohibit size={20} weight="bold" /> : <Warning size={20} weight="bold" />}
          </span>
          <div className="min-w-0">
            <h2 id="customer-alert-title" className="font-display text-lg font-bold text-foreground">
              {blocked ? ca.dialogBlockedTitle : ca.dialogTitle}
            </h2>
            <p className="mt-0.5 truncate text-sm font-semibold text-text-secondary">{customerLabel}</p>
          </div>
        </div>

        <ul className="mt-4 flex max-h-72 flex-col gap-2 overflow-y-auto">
          {info.banned ? (
            <li className="rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-sm">
              <span className="mr-2 rounded-full bg-danger px-2 py-0.5 text-xs font-bold text-white">{ca.banned}</span>
              <span className="whitespace-pre-line text-foreground">{info.bannedReason || ca.bannedNoReason}</span>
            </li>
          ) : null}
          {info.alerts.map((a) => (
            <li
              key={a.id}
              className={`rounded-lg border px-3 py-2 text-sm ${
                a.blocks ? 'border-danger/30 bg-danger/5' : 'border-warning/30 bg-warning/5'
              }`}
            >
              <span
                className={`mr-2 rounded-full px-2 py-0.5 text-xs font-bold ${
                  a.blocks ? 'bg-danger text-white' : 'bg-warning text-navy'
                }`}
              >
                {a.chain
                  ? t.common.chainFlags.badge.replace('{store}', a.chain.store)
                  : a.blocks
                    ? ca.blocking
                    : ca.warning}
              </span>
              <span className="whitespace-pre-line text-foreground">{a.body}</span>
            </li>
          ))}
        </ul>

        {blocked ? (
          <div className="mt-4 flex flex-col gap-3">
            <p className="text-sm text-text-secondary">{ca.dialogBlockedBody}</p>
            {info.canOverride || info.pinApproval ? (
              <label className="flex flex-col gap-1 text-sm font-semibold text-foreground">
                {ca.reasonLabel}
                <input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  maxLength={500}
                  className="rounded-xl border-2 border-border bg-background px-3 py-2 text-sm font-normal outline-none focus:border-blue"
                />
              </label>
            ) : null}
            {!info.canOverride && info.pinApproval ? (
              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  if (pin.trim()) override(true)
                }}
              >
                <label className="flex flex-1 flex-col gap-1 text-sm font-semibold text-foreground">
                  {ca.pinLabel}
                  <input
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                    className="rounded-xl border-2 border-border bg-background px-3 py-2 font-mono text-sm font-normal outline-none focus:border-blue"
                  />
                </label>
                <button
                  type="submit"
                  disabled={pending || pin.trim().length < 4}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gold px-4 py-2.5 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
                >
                  <ShieldCheck size={16} weight="bold" />
                  {ca.approve}
                </button>
              </form>
            ) : null}
            {!info.canOverride && !info.pinApproval ? (
              <p className="rounded-lg border border-border bg-background px-3 py-2 text-sm text-text-secondary">
                {ca.askSomeone}
              </p>
            ) : null}
            {error ? <p className="text-sm text-danger">{error}</p> : null}
          </div>
        ) : null}

        <div className="mt-5 flex flex-wrap justify-end gap-2">
          {blocked ? (
            <>
              <button
                ref={firstRef}
                type="button"
                onClick={onPickAnother}
                className="rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-background"
              >
                {ca.pickAnother}
              </button>
              {info.canOverride ? (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => override(false)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-danger px-4 py-2.5 text-sm font-bold text-white hover:opacity-90 disabled:opacity-50"
                >
                  <ShieldCheck size={16} weight="bold" />
                  {ca.override}
                </button>
              ) : null}
            </>
          ) : (
            <button
              ref={firstRef}
              type="button"
              onClick={() => onContinue(null)}
              className="rounded-xl bg-gold px-4 py-2.5 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg"
            >
              {ca.ok}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
