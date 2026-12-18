'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, CreditCard } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import type { StoreCredit } from '@/lib/campaigns/credit-server'
import { TOPUP_CHOICES, TOPUP_MAX, TOPUP_MIN, moneyText, rateText, withBalanceAfter } from '@/lib/campaigns/model'
import { INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { buyCreditAction, saveLowLineAction } from './actions'

export type TopupNotice = { kind: 'paid'; amount: number } | { kind: 'pending' } | { kind: 'failed' } | { kind: 'cancelled' } | null

export default function TextCreditContent({ credit, notice }: { credit: StoreCredit | null; notice: TopupNotice }) {
  const { t, lang } = useI18n()
  const c = t.textCredit
  const router = useRouter()
  const [pending, start] = useTransition()
  const [other, setOther] = useState('')
  const [low, setLow] = useState(credit?.ownLow != null ? String(Number(credit.ownLow)) : '')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const buy = (amount: string) => {
    setMsg(null)
    start(async () => {
      const r = await buyCreditAction(amount)
      if (r.ok) window.location.assign(r.url)
      else setMsg({ ok: false, text: c.errors[r.error] })
    })
  }
  const saveLow = () => {
    setMsg(null)
    start(async () => {
      const r = await saveLowLineAction(low)
      setMsg(r.ok ? { ok: true, text: c.lowSaved } : { ok: false, text: c.errors[r.error] })
      if (r.ok) router.refresh()
    })
  }

  const day = (iso: string) =>
    new Date(`${iso}T12:00:00`).toLocaleDateString(lang === 'es' ? 'es-US' : 'en-US', { month: 'short', day: 'numeric', year: 'numeric' })

  const rows = withBalanceAfter(credit?.balanceCents ?? 0, credit?.lines ?? [])

  return (
    <div className="max-w-4xl space-y-6">
      <Link href="/settings" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
        <ArrowLeft size={14} weight="bold" /> {t.settingsHub.title}
      </Link>
      <div>
        <h1 className="font-display text-2xl font-bold text-navy">{c.title}</h1>
        <p className="mt-1 text-sm text-text-secondary">{c.subtitle}</p>
      </div>

      {notice ? (
        <p
          role="status"
          className={`rounded-xl border p-3 text-sm ${
            notice.kind === 'paid' ? 'border-success/40 bg-success/10 text-foreground' : notice.kind === 'cancelled' ? 'border-border bg-card text-muted' : 'border-warning/40 bg-warning/10 text-foreground'
          }`}
        >
          {notice.kind === 'paid' ? c.notice.paid.replace('{amount}', moneyText(notice.amount * 100)) : c.notice[notice.kind]}
        </p>
      ) : null}
      {msg ? (
        <p role="status" className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>
          {msg.text}
        </p>
      ) : null}

      {credit === null ? (
        <p className="rounded-xl border border-border bg-card p-6 text-sm text-danger">{c.loadFailed}</p>
      ) : (
        <>
          <section className="grid gap-4 md:grid-cols-[1fr_1.4fr]">
            <div className="rounded-xl border border-border bg-card p-5">
              <p className={LABEL}>{c.balance}</p>
              <p className={`mt-1 font-mono text-3xl font-bold ${credit.balanceCents < 0 ? 'text-danger' : 'text-foreground'}`}>{moneyText(credit.balanceCents)}</p>
              <p className="mt-2 text-sm text-muted">{credit.ratePerPart ? c.rate.replace('{rate}', rateText(credit.ratePerPart)) : c.rateUnknown}</p>
              {credit.lowLineCents != null && credit.balanceCents < credit.lowLineCents ? (
                <p className="mt-2 text-sm font-semibold text-warning">{c.lowNow}</p>
              ) : null}
            </div>
            <div className="space-y-3 rounded-xl border border-border bg-card p-5">
              <h2 className="font-semibold text-foreground">{c.buyTitle}</h2>
              <p className="text-sm text-muted">{c.buyHelp}</p>
              <div className="flex flex-wrap gap-2">
                {TOPUP_CHOICES.map((n) => (
                  <button key={n} type="button" disabled={pending} onClick={() => buy(String(n))} className={`${PRIMARY_BTN} h-11`}>
                    <CreditCard size={16} />
                    {moneyText(n * 100)}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <label className="block">
                  <span className={`mb-1 block ${LABEL}`}>{c.otherAmount}</span>
                  <input
                    inputMode="numeric"
                    value={other}
                    onChange={(e) => setOther(e.target.value)}
                    placeholder={`${TOPUP_MIN}–${TOPUP_MAX}`}
                    className={`${INPUT} w-36`}
                  />
                </label>
                <button type="button" disabled={pending || !other.trim()} onClick={() => buy(other)} className={OUTLINE_BTN}>
                  {c.buyOther}
                </button>
              </div>
            </div>
          </section>

          <section className="space-y-3 rounded-xl border border-border bg-card p-5">
            <h2 className="font-semibold text-foreground">{c.lowTitle}</h2>
            <p className="text-sm text-muted">{c.lowHelp}</p>
            <div className="flex flex-wrap items-end gap-2">
              <label className="block">
                <span className={`mb-1 block ${LABEL}`}>{c.lowLabel}</span>
                <input inputMode="decimal" value={low} onChange={(e) => setLow(e.target.value)} placeholder={c.lowDefault} className={`${INPUT} w-40`} />
              </label>
              <button type="button" disabled={pending} onClick={saveLow} className={OUTLINE_BTN}>
                {c.save}
              </button>
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="font-semibold text-foreground">{c.statement}</h2>
            {rows.length === 0 ? (
              <p className="rounded-xl border border-border bg-card p-6 text-center text-sm text-muted">{c.noLines}</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-border bg-card">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-left">
                      <th className={`px-4 py-2 ${LABEL}`}>{c.cols.date}</th>
                      <th className={`px-4 py-2 ${LABEL}`}>{c.cols.what}</th>
                      <th className={`px-4 py-2 text-right ${LABEL}`}>{c.cols.amount}</th>
                      <th className={`px-4 py-2 text-right ${LABEL}`}>{c.cols.balance}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => (
                      <tr key={`${r.at}-${i}`} className="border-b border-border last:border-0">
                        <td className="whitespace-nowrap px-4 py-2 text-muted">{day(r.day)}</td>
                        <td className="px-4 py-2 text-foreground">
                          {r.kind === 'topup'
                            ? c.kinds.topup
                            : r.kind === 'adjustment'
                              ? `${c.kinds.adjustment}${r.note ? ` — ${r.note}` : ''}`
                              : c.kinds.charge
                                  .replace('{campaign}', r.campaignName ?? '—')
                                  .replace('{texts}', String(r.texts ?? 0))
                                  .replace('{parts}', String(r.parts ?? 0))}
                        </td>
                        <td className={`whitespace-nowrap px-4 py-2 text-right font-mono ${r.amountCents < 0 ? 'text-foreground' : 'text-success'}`}>
                          {r.amountCents > 0 ? '+' : ''}
                          {moneyText(r.amountCents)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2 text-right font-mono text-muted">{moneyText(r.after)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  )
}
