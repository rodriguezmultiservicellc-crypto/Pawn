'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import type { CreditSettings } from '@/lib/campaigns/credit-server'
import { moneyText } from '@/lib/campaigns/model'
import { INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { adjustTextCreditAction, saveTextCreditSettingsAction } from './actions'

export type StoreBalance = { id: string; name: string; balanceCents: number; lastAt: string | null }

/** Admin > Text credit (patches/0310). */
export default function AdminTextCreditContent({ settings, stores }: { settings: CreditSettings | null; stores: StoreBalance[] | null }) {
  const { t, lang } = useI18n()
  const a = t.adminTextCredit
  const router = useRouter()
  const [pending, start] = useTransition()
  const [rate, setRate] = useState(settings ? String(Number(settings.ratePerPart)) : '')
  const [low, setLow] = useState(settings ? String(Number(settings.lowBalanceDefault)) : '')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')

  const saveSettings = () =>
    start(async () => {
      const r = await saveTextCreditSettingsAction(rate, low)
      setMsg(r.ok ? { ok: true, text: a.saved } : { ok: false, text: a.errors[r.error] })
      if (r.ok) router.refresh()
    })
  const adjust = (id: string) =>
    start(async () => {
      const r = await adjustTextCreditAction(id, amount, note)
      setMsg(r.ok ? { ok: true, text: a.applied } : { ok: false, text: a.errors[r.error] })
      if (r.ok) {
        setOpen(null)
        setAmount('')
        setNote('')
        router.refresh()
      }
    })
  const when = (iso: string | null) =>
    iso ? new Date(iso).toLocaleDateString(lang === 'es' ? 'es-US' : 'en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'

  return (
    <div className="max-w-5xl space-y-6">
      <header>
        <h1 className="font-display text-2xl font-bold text-foreground">{a.title}</h1>
        <p className="mt-1 text-sm text-muted">{a.subtitle}</p>
      </header>
      {msg ? <p role="status" className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</p> : null}

      <section className="space-y-3 rounded-xl border border-border bg-card p-5">
        <h2 className="font-semibold text-foreground">{a.settingsTitle}</h2>
        <div className="flex flex-wrap items-end gap-3">
          <label className="block">
            <span className={`mb-1 block ${LABEL}`}>{a.rate}</span>
            <input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} className={`${INPUT} w-36`} />
          </label>
          <label className="block">
            <span className={`mb-1 block ${LABEL}`}>{a.lowDefault}</span>
            <input inputMode="decimal" value={low} onChange={(e) => setLow(e.target.value)} className={`${INPUT} w-36`} />
          </label>
          <button type="button" disabled={pending} onClick={saveSettings} className={`${PRIMARY_BTN} h-11`}>
            {a.save}
          </button>
        </div>
        <p className="text-xs text-muted">{a.rateHelp}</p>
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold text-foreground">{a.stores}</h2>
        {stores === null ? (
          <p className="rounded-xl border border-border bg-card p-6 text-sm text-danger">{a.loadFailed}</p>
        ) : stores.length === 0 ? (
          <p className="rounded-xl border border-border bg-card p-6 text-sm text-muted">{a.none}</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left">
                  <th className={`px-4 py-2 ${LABEL}`}>{a.cols.store}</th>
                  <th className={`px-4 py-2 text-right ${LABEL}`}>{a.cols.balance}</th>
                  <th className={`px-4 py-2 ${LABEL}`}>{a.cols.last}</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody>
                {stores.map((s) => (
                  <tr key={s.id} className="border-b border-border align-top last:border-0">
                    <td className="px-4 py-2 font-semibold text-foreground">{s.name}</td>
                    <td className={`px-4 py-2 text-right font-mono ${s.balanceCents < 0 ? 'text-danger' : ''}`}>{moneyText(s.balanceCents)}</td>
                    <td className="px-4 py-2 text-muted">{when(s.lastAt)}</td>
                    <td className="px-4 py-2 text-right">
                      {open === s.id ? (
                        <div className="flex flex-wrap items-end justify-end gap-2">
                          <label className="block text-left">
                            <span className={`mb-1 block ${LABEL}`}>{a.amount}</span>
                            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${INPUT} w-28`} />
                          </label>
                          <label className="block text-left">
                            <span className={`mb-1 block ${LABEL}`}>{a.note}</span>
                            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className={`${INPUT} w-56`} />
                          </label>
                          <button type="button" disabled={pending} onClick={() => adjust(s.id)} className={`${PRIMARY_BTN} h-11`}>
                            {a.apply}
                          </button>
                          <p className="w-full text-xs text-muted">{a.amountHelp}</p>
                        </div>
                      ) : (
                        <button type="button" onClick={() => { setOpen(s.id); setAmount(''); setNote('') }} className={OUTLINE_BTN}>
                          {a.adjust}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
