'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ShieldCheck } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import CustomerPicker from '@/components/customers/CustomerPicker'
import { recordRedemptionCheckAction, recordSaleCheckAction, releaseFirearmAction } from '@/app/(staff)/ffl/actions'

const inputCls =
  'w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none'

export type ReleaseLine = {
  line: number
  label: string
  serial: string | null
  state: 'held' | 'released' | 'gone' | 'void'
  form4473: string | null
}

type Nics = { form4473: string; nics: string }

function NicsFields({ v, set }: { v: Nics; set: (v: Nics) => void }) {
  const { t } = useI18n()
  const f = t.ffl
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <label className="block space-y-1 text-sm">
        <span className="font-semibold text-foreground">{f.fields.form_4473_number}</span>
        <input required value={v.form4473} onChange={(e) => set({ ...v, form4473: e.target.value })} className={`${inputCls} font-mono`} />
      </label>
      <label className="block space-y-1 text-sm">
        <span className="font-semibold text-foreground">{f.fields.nics_transaction_number}</span>
        <input required value={v.nics} onChange={(e) => set({ ...v, nics: e.target.value })} className={`${inputCls} font-mono`} />
      </label>
    </div>
  )
}

export function FirearmReleaseForm({
  loanId,
  stage,
  recorded,
  lines,
}: {
  loanId: string
  /** open = 4473 + NICS before Redeem (patches/0158); redeemed = a ticket
   *  redeemed before that patch, released here. */
  stage: 'open' | 'redeemed' | 'closed'
  recorded: { form4473: string; nics: string } | null
  lines: ReleaseLine[]
}) {
  const { t } = useI18n()
  const f = t.ffl
  const errs = f.errors as Record<string, string>
  const states = f.releaseStates as Record<string, string>
  const router = useRouter()
  const [v, setV] = useState<Nics>({ form4473: '', nics: '' })
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const held = lines.some((l) => l.state === 'held')

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-5">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <ShieldCheck size={18} className="text-gold" /> {f.firearmsOnTicket}
      </h2>
      <ul className="space-y-1 text-sm">
        {lines.map((l) => (
          <li key={l.line} className="flex flex-wrap gap-2">
            <span className="font-mono text-xs text-muted">#{l.line}</span>
            <span className="text-foreground">{l.label}</span>
            <span className="font-mono text-xs">{l.serial ?? f.noSerial}</span>
            <span className="text-xs text-muted">
              {states[l.state]}
              {l.form4473 ? ` · 4473 ${l.form4473}` : ''}
            </span>
          </li>
        ))}
      </ul>
      {held && stage !== 'closed' ? (
        <>
          {stage === 'open' ? (
            recorded ? (
              <p className="text-sm font-semibold text-success">
                {f.checkReadyToRedeem.replace('{number}', recorded.form4473).replace('{nics}', recorded.nics)}
              </p>
            ) : (
              <p className="text-sm font-semibold text-warning">{f.checkBeforeRedeem}</p>
            )
          ) : null}
          {stage === 'open' && recorded ? null : (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault()
                setError(null)
                start(async () => {
                  const r =
                    stage === 'open'
                      ? await recordRedemptionCheckAction({ loanId, form4473: v.form4473, nics: v.nics })
                      : await releaseFirearmAction({ loanId, form4473: v.form4473, nics: v.nics })
                  if (!r.ok) setError(errs[r.error] ?? errs.generic)
                  else {
                    setV({ form4473: '', nics: '' })
                    router.refresh()
                  }
                })
              }}
            >
              <p className="text-xs text-muted">{f.releaseHelp}</p>
              <NicsFields v={v} set={setV} />
              {error ? <p className="text-sm text-danger">{error}</p> : null}
              <button type="submit" disabled={pending} className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50">
                {stage === 'open' ? f.recordCheck : f.release}
              </button>
            </form>
          )}
        </>
      ) : null}
    </section>
  )
}

export function FirearmSaleCheckForm({
  itemId,
  line,
  gun,
  open,
  recorded,
}: {
  itemId: string
  line: number
  gun: { type: string | null; caliber: string | null; importer: string | null }
  open: boolean
  recorded: { form4473: string; customer: string } | null
}) {
  const { t } = useI18n()
  const f = t.ffl
  const errs = f.errors as Record<string, string>
  const router = useRouter()
  const [customerId, setCustomerId] = useState<string | null>(null)
  const [v, setV] = useState<Nics>({ form4473: '', nics: '' })
  const [error, setError] = useState<string | null>(null)
  const [busy, start] = useTransition()

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-5">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <ShieldCheck size={18} className="text-gold" /> {f.firearmLine.replace('{n}', String(line))}
      </h2>
      <p className="text-sm text-foreground">
        {[
          gun.type ? (f.types as Record<string, string>)[gun.type] : null,
          gun.caliber,
          gun.importer ? `${f.importer}: ${gun.importer}` : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {!open ? (
        <p className="text-sm text-muted">{f.lineClosed}</p>
      ) : (
        <>
          {recorded ? (
            <p className="text-sm text-success">
              {f.checkRecorded.replace('{customer}', recorded.customer).replace('{number}', recorded.form4473)}
            </p>
          ) : (
            <p className="text-sm text-warning">{f.checkNeeded}</p>
          )}
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault()
              setError(null)
              if (!customerId) {
                setError(errs.ffl_customer_required)
                return
              }
              start(async () => {
                const r = await recordSaleCheckAction({ itemId, customerId, form4473: v.form4473, nics: v.nics })
                if (!r.ok) setError(errs[r.error] ?? errs.generic)
                else {
                  setV({ form4473: '', nics: '' })
                  router.refresh()
                }
              })
            }}
          >
            <CustomerPicker name="ffl_customer_id" required enableDlScan onChange={(c) => setCustomerId(c?.id ?? null)} />
            <NicsFields v={v} set={setV} />
            {error ? <p className="text-sm text-danger">{error}</p> : null}
            <button type="submit" disabled={busy} className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50">
              {f.recordCheck}
            </button>
          </form>
        </>
      )}
    </section>
  )
}
