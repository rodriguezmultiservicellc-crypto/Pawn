'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { ArrowLeft } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { INPUT, LABEL, PRIMARY_BTN } from '@/lib/ui/ledger'
import { commissionCategories, rateToPercent } from '@/lib/team/commissions'
import type { CommissionRules } from '@/lib/team/commissions-server'
import { inventoryCategoryOptions } from '@/components/inventory/options'
import { saveCommissionRatesAction } from './actions'

export default function CommissionSettings({ rules }: { rules: CommissionRules }) {
  const { t } = useI18n()
  const x = t.commissions.settings
  const cats = inventoryCategoryOptions(t.inventory)
  const catLabel = (k: string) => (k === 'repair' ? x.repair : k === 'other' ? x.other : cats.find((c) => c.value === k)?.label ?? k)
  const [people, setPeople] = useState<Record<string, string>>(
    Object.fromEntries(rules.staff.map((s) => [s.id, rateToPercent(rules.people[s.id] ?? null)])),
  )
  const [categories, setCategories] = useState<Record<string, string>>(
    Object.fromEntries(commissionCategories().map((k) => [k, rateToPercent(rules.categories[k] ?? null)])),
  )
  const [online, setOnline] = useState(rules.onlineUserId ?? '')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()

  function save() {
    setMsg(null)
    start(async () => {
      const r = await saveCommissionRatesAction({ people, categories, onlineUserId: online || null })
      setMsg(r.ok ? { ok: true, text: x.saved } : { ok: false, text: x.errors[r.error] })
    })
  }

  const pctInput = (value: string, onChange: (v: string) => void, label: string) => (
    <span className="flex items-center gap-1">
      <input
        inputMode="decimal"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${INPUT} w-24 text-right font-mono`}
      />
      <span className="text-sm text-text-secondary">{x.percent}</span>
    </span>
  )

  return (
    <div className="space-y-5">
      <div>
        <Link href="/settings" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
          <ArrowLeft size={14} weight="bold" />
          {t.nav.settings}
        </Link>
        <h1 className="mt-2 font-display text-2xl font-bold text-foreground">{x.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-text-secondary">{x.subtitle}</p>
      </div>

      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="text-sm font-semibold text-navy">{x.peopleTitle}</h2>
        <p className="mb-3 text-sm text-muted">{x.peopleHelp}</p>
        <div className="divide-y divide-border">
          {rules.staff.map((s) => (
            <div key={s.id} className="flex items-center justify-between gap-3 py-2">
              <span className="text-sm font-semibold text-foreground">{s.name}</span>
              {pctInput(people[s.id] ?? '', (v) => setPeople((p) => ({ ...p, [s.id]: v })), s.name)}
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="text-sm font-semibold text-navy">{x.categoriesTitle}</h2>
        <p className="mb-3 text-sm text-muted">{x.categoriesHelp}</p>
        <div className="grid grid-cols-1 gap-x-8 sm:grid-cols-2">
          {commissionCategories().map((k) => (
            <div key={k} className="flex items-center justify-between gap-3 border-b border-border py-2">
              <span className="text-sm text-foreground">{catLabel(k)}</span>
              {pctInput(categories[k] ?? '', (v) => setCategories((c) => ({ ...c, [k]: v })), catLabel(k))}
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="text-sm font-semibold text-navy">{x.onlineTitle}</h2>
        <p className="mb-3 text-sm text-muted">{x.onlineHelp}</p>
        <label className="block max-w-xs">
          <span className={`block ${LABEL}`}>{x.onlineTitle}</span>
          <select value={online} onChange={(e) => setOnline(e.target.value)} className={`${INPUT} mt-1`}>
            <option value="">{x.nobody}</option>
            {rules.staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={pending} onClick={save} className={`${PRIMARY_BTN} h-11`}>
          {pending ? x.saving : x.save}
        </button>
        {msg ? <span className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</span> : null}
      </div>
    </div>
  )
}
