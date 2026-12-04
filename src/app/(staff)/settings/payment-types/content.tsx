'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowDown, ArrowLeft, ArrowUp, Plus } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import {
  PAYMENT_TYPE_BASES,
  PAYMENT_TYPE_NAME_MAX,
  type PaymentType,
  type PaymentTypeBase,
} from '@/lib/pos/payment-types'
import {
  createPaymentTypeAction,
  movePaymentTypeAction,
  updatePaymentTypeAction,
  type PaymentTypeInput,
} from './actions'

const input =
  'h-10 rounded-md border border-border bg-card px-3 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10'
const btn =
  'inline-flex h-10 items-center justify-center gap-1 rounded-md border border-border bg-card px-3 text-sm font-medium text-foreground hover:bg-background disabled:opacity-50'

export default function PaymentTypesContent({ types }: { types: PaymentType[] }) {
  const { t } = useI18n()
  const tp = t.paymentTypes
  const router = useRouter()
  const [pending, start] = useTransition()
  const [err, setErr] = useState<string | null>(null)
  const [draft, setDraft] = useState<PaymentTypeInput>({ name: '', base: 'transfer', askReference: true, isActive: true })

  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>, after?: () => void) =>
    start(async () => {
      setErr(null)
      const r = await fn()
      if (!r.ok) setErr((tp.errors as Record<string, string>)[r.error] ?? tp.errors.generic)
      else {
        after?.()
        router.refresh()
      }
    })

  return (
    <div className="space-y-6">
      <div>
        <Link href="/settings" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
          <ArrowLeft size={14} weight="bold" />
          {t.nav.settings}
        </Link>
        <h1 className="mt-2 font-display text-2xl font-bold text-foreground">{tp.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">{tp.intro}</p>
      </div>

      {err ? <p className="rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">{err}</p> : null}

      <section className="overflow-hidden rounded-xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-background text-xs text-muted">
            <tr>
              <th className="px-3 py-2 text-left font-medium">{tp.name}</th>
              <th className="px-3 py-2 text-left font-medium">{tp.countsAs}</th>
              <th className="px-3 py-2 text-left font-medium">{tp.askReference}</th>
              <th className="px-3 py-2 text-left font-medium">{tp.active}</th>
              <th className="px-3 py-2 text-right font-medium">{tp.order}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {types.map((ty, i) => (
              <TypeRow
                key={ty.id}
                type={ty}
                first={i === 0}
                last={i === types.length - 1}
                pending={pending}
                onSave={(v) => run(() => updatePaymentTypeAction(ty.id, v))}
                onMove={(dir) => run(() => movePaymentTypeAction(ty.id, dir))}
              />
            ))}
            {types.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-muted">
                  {tp.none}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </section>

      <section className="rounded-xl border border-border bg-card p-4">
        <h2 className="mb-3 text-sm font-semibold text-foreground">{tp.add}</h2>
        <div className="flex flex-wrap items-end gap-3">
          <label className="space-y-1">
            <span className="block text-xs font-semibold text-muted">{tp.name}</span>
            <input
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              maxLength={PAYMENT_TYPE_NAME_MAX}
              placeholder={tp.namePlaceholder}
              className={`${input} w-56`}
            />
          </label>
          <BaseSelect value={draft.base} onChange={(base) => setDraft({ ...draft, base })} />
          <label className="flex h-10 items-center gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              checked={draft.askReference}
              onChange={(e) => setDraft({ ...draft, askReference: e.target.checked })}
              className="h-4 w-4"
            />
            {tp.askReference}
          </label>
          <button
            type="button"
            disabled={pending || !draft.name.trim()}
            onClick={() =>
              run(() => createPaymentTypeAction(draft), () => setDraft({ name: '', base: 'transfer', askReference: true, isActive: true }))
            }
            className="inline-flex h-10 items-center gap-1 rounded-md bg-gold px-4 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
          >
            <Plus size={14} weight="bold" />
            {tp.addButton}
          </button>
        </div>
        <p className="mt-3 text-xs text-muted">{tp.basesHelp}</p>
      </section>
    </div>
  )
}

function BaseSelect({ value, onChange }: { value: PaymentTypeBase; onChange: (v: PaymentTypeBase) => void }) {
  const { t } = useI18n()
  const tp = t.paymentTypes
  return (
    <label className="space-y-1">
      <span className="block text-xs font-semibold text-muted">{tp.countsAs}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as PaymentTypeBase)} className={`${input} w-48`}>
        {PAYMENT_TYPE_BASES.map((b) => (
          <option key={b} value={b}>
            {tp.bases[b]}
          </option>
        ))}
      </select>
    </label>
  )
}

function TypeRow({
  type,
  first,
  last,
  pending,
  onSave,
  onMove,
}: {
  type: PaymentType
  first: boolean
  last: boolean
  pending: boolean
  onSave: (v: PaymentTypeInput) => void
  onMove: (dir: 'up' | 'down') => void
}) {
  const { t } = useI18n()
  const tp = t.paymentTypes
  const [name, setName] = useState(type.name)
  const save = (patch: Partial<PaymentTypeInput>) =>
    onSave({ name, base: type.base, askReference: type.askReference, isActive: type.isActive, ...patch })
  return (
    <tr className={type.isActive ? '' : 'text-muted'}>
      <td className="px-3 py-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => {
            if (name.trim() && name.trim() !== type.name) save({ name })
          }}
          maxLength={PAYMENT_TYPE_NAME_MAX}
          className={`${input} w-48`}
          aria-label={tp.name}
        />
      </td>
      <td className="px-3 py-2">
        <select
          value={type.base}
          disabled={pending}
          onChange={(e) => save({ base: e.target.value as PaymentTypeBase })}
          className={`${input} w-44`}
          aria-label={tp.countsAs}
        >
          {PAYMENT_TYPE_BASES.map((b) => (
            <option key={b} value={b}>
              {tp.bases[b]}
            </option>
          ))}
        </select>
      </td>
      <td className="px-3 py-2">
        <input
          type="checkbox"
          checked={type.askReference}
          disabled={pending}
          onChange={(e) => save({ askReference: e.target.checked })}
          className="h-4 w-4"
          aria-label={tp.askReference}
        />
      </td>
      <td className="px-3 py-2">
        <input
          type="checkbox"
          checked={type.isActive}
          disabled={pending}
          onChange={(e) => save({ isActive: e.target.checked })}
          className="h-4 w-4"
          aria-label={tp.active}
        />
      </td>
      <td className="px-3 py-2 text-right">
        <span className="inline-flex gap-1">
          <button type="button" disabled={pending || first} onClick={() => onMove('up')} className={btn} aria-label={tp.moveUp}>
            <ArrowUp size={14} weight="bold" />
          </button>
          <button type="button" disabled={pending || last} onClick={() => onMove('down')} className={btn} aria-label={tp.moveDown}>
            <ArrowDown size={14} weight="bold" />
          </button>
        </span>
      </td>
    </tr>
  )
}
