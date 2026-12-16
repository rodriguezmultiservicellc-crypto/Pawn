'use client'

import { useEffect, useState, useTransition } from 'react'
import Link from 'next/link'
import { IdentificationCard, ShieldCheck } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { parseCardIdRefusal } from '@/lib/pos/card-id'
import { cardIdOverrideInfoAction, overrideCardIdAction, type CardIdOverrideInfo } from '@/app/(staff)/pos/card-id-actions'

/**
 * Shown wherever a counter card payment was refused for the store's ID limit
 * (patches/0284): what is missing, a link to the customer, and the manager
 * override (the person signed in, or a manager's counter PIN). After an
 * override the clerk charges again — the payment's own action finds it.
 *
 * Never a <form>: it may sit inside a payment form (nested forms are dropped
 * by the browser, rule 44).
 */
export function CardIdNotice({ code, onApproved }: { code: string; onApproved?: () => void }) {
  const { t } = useI18n()
  const c = t.cardId
  const r = parseCardIdRefusal(code)
  const [info, setInfo] = useState<CardIdOverrideInfo | null>(null)
  const [reason, setReason] = useState('')
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [approved, setApproved] = useState<string | null>(null)
  const [pending, start] = useTransition()

  useEffect(() => {
    let off = false
    cardIdOverrideInfoAction().then((i) => {
      if (!off) setInfo(i)
    })
    return () => {
      off = true
    }
  }, [])

  if (!r) return null
  const amount = (r.cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })

  function approve(withPin: boolean) {
    if (!r) return
    setError(null)
    start(async () => {
      const res = await overrideCardIdAction({ kind: r.kind, cents: r.cents, customerId: r.customerId, reason, pin: withPin ? pin : undefined })
      if (res.ok) {
        setApproved(res.approvedBy ? c.approvedBy.replace('{name}', res.approvedBy) : c.approved)
        setPin('')
        onApproved?.()
      } else {
        setError((c.errors as Record<string, string>)[res.error] ?? c.errors.generic)
      }
    })
  }

  return (
    <div className="rounded-xl border border-danger/30 bg-danger/5 p-3 text-sm" role="alert">
      <div className="flex items-start gap-2">
        <IdentificationCard size={20} weight="bold" className="mt-0.5 shrink-0 text-danger" />
        <div className="min-w-0 space-y-1">
          <p className="font-semibold text-foreground">{c.title.replace('{amount}', amount)}</p>
          <ul className="list-disc pl-5 text-foreground">
            {r.missing.map((m) => (
              <li key={m}>{c.missing[m]}</li>
            ))}
          </ul>
          <p className="text-text-secondary">{r.customerId ? c.fixCustomer : c.addCustomer}</p>
          {r.customerId ? (
            <Link href={`/customers/${r.customerId}`} target="_blank" className="font-semibold text-blue hover:underline">
              {c.openCustomer}
            </Link>
          ) : null}
        </div>
      </div>

      {approved ? (
        <p className="mt-3 rounded-lg border border-success/30 bg-success/5 px-3 py-2 font-semibold text-foreground">{approved}</p>
      ) : info && (info.canOverride || info.pinApproval) ? (
        <div className="mt-3 space-y-2 border-t border-danger/20 pt-3">
          <p className="font-semibold text-foreground">{c.overrideTitle}</p>
          <p className="text-text-secondary">{c.overrideHelp}</p>
          <label className="flex flex-col gap-1 font-semibold text-foreground">
            {c.reasonLabel}
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              className="rounded-xl border-2 border-border bg-background px-3 py-2 text-sm font-normal outline-none focus:border-blue"
            />
          </label>
          <div className="flex flex-wrap items-end gap-2">
            {info.canOverride ? (
              <button
                type="button"
                disabled={pending || reason.trim().length < 3}
                onClick={() => approve(false)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gold px-4 py-2.5 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
              >
                <ShieldCheck size={16} weight="bold" />
                {c.approve}
              </button>
            ) : null}
            {!info.canOverride && info.pinApproval ? (
              <>
                <label className="flex flex-1 flex-col gap-1 font-semibold text-foreground">
                  {c.pinLabel}
                  <input
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        if (pin.trim().length >= 4 && reason.trim().length >= 3) approve(true)
                      }
                    }}
                    className="rounded-xl border-2 border-border bg-background px-3 py-2 font-mono text-sm font-normal outline-none focus:border-blue"
                  />
                </label>
                <button
                  type="button"
                  disabled={pending || pin.trim().length < 4 || reason.trim().length < 3}
                  onClick={() => approve(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gold px-4 py-2.5 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
                >
                  <ShieldCheck size={16} weight="bold" />
                  {c.approve}
                </button>
              </>
            ) : null}
          </div>
          {error ? <p className="text-danger">{error}</p> : null}
        </div>
      ) : info ? (
        <p className="mt-3 text-text-secondary">{c.askManager}</p>
      ) : null}
    </div>
  )
}
