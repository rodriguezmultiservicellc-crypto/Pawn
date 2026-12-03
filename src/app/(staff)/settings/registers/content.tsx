'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { ArrowLeft, CashRegister, Plus } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { CASH_SOURCES, checkRegisterSetup, type CashSource, type RegisterDraft, type RegisterSetupError } from '@/lib/pos/registers'
import { registerErrorText } from '@/lib/pos/register-errors'
import { saveRegistersAction } from './actions'

/**
 * The shop's registers (patches/0189): a column per register, a row per kind
 * of money; each row's money goes to the ONE register picked for it.
 */
export default function RegistersSettingsContent({
  initial,
  openNames,
}: {
  initial: RegisterDraft[]
  /** Registers with an open drawer: nothing can change until they close. */
  openNames: string[]
}) {
  const { t } = useI18n()
  const tr = t.registers
  const [rows, setRows] = useState<RegisterDraft[]>(initial)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()
  const locked = openNames.length > 0

  const active = rows.map((r, i) => ({ r, i })).filter(({ r }) => r.is_active)

  /** Which register a source is on (its index in rows), or -1. */
  const ownerOf = (s: CashSource) => rows.findIndex((r) => r.is_active && r.cash_sources.includes(s))

  function assign(s: CashSource, index: number) {
    setRows((prev) =>
      prev.map((r, i) => ({
        ...r,
        cash_sources: i === index ? [...r.cash_sources.filter((x) => x !== s), s] : r.cash_sources.filter((x) => x !== s),
      })),
    )
  }

  function setupText(e: RegisterSetupError): string {
    switch (e.kind) {
      case 'name':
        return tr.setup.name
      case 'duplicate_name':
        return tr.setup.duplicateName
      case 'source_twice':
        return tr.setup.sourceTwice.replace('{source}', tr.sources[e.source])
      case 'source_missing':
        return tr.setup.sourceMissing.replace('{source}', tr.sources[e.source])
      case 'none_active':
        return tr.setup.noneActive
    }
  }

  function save() {
    setMessage(null)
    const bad = checkRegisterSetup(rows)
    if (bad) {
      setMessage({ ok: false, text: setupText(bad) })
      return
    }
    start(async () => {
      const r = await saveRegistersAction(rows)
      if (r.ok) setMessage({ ok: true, text: tr.saved })
      else if (r.error === 'setup') setMessage({ ok: false, text: setupText(r.setup) })
      else setMessage({ ok: false, text: registerErrorText(r.error, t) })
    })
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link href="/settings" className="inline-flex items-center gap-1 text-sm text-blue hover:underline">
        <ArrowLeft size={14} />
        {t.settingsHub.title}
      </Link>
      <header>
        <h1 className="font-display text-2xl font-bold">{tr.settingsTitle}</h1>
        <p className="mt-1 text-sm text-muted">{tr.settingsHelp}</p>
      </header>

      {locked ? (
        <div role="status" className="rounded-md border border-warning/40 bg-warning/5 px-3 py-2 text-sm text-foreground">
          {tr.errors.closeAllFirst} ({openNames.join(', ')})
        </div>
      ) : null}

      <section className="space-y-3 rounded-xl border border-border bg-card p-5">
        {rows.map((r, i) => (
          <div key={r.id ?? `new-${i}`} className="flex flex-wrap items-center gap-3">
            <CashRegister size={18} className="text-muted" />
            <label className="sr-only" htmlFor={`reg-name-${i}`}>
              {tr.name}
            </label>
            <input
              id={`reg-name-${i}`}
              maxLength={40}
              value={r.name}
              disabled={locked}
              onChange={(e) => setRows((p) => p.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
              className="h-10 w-56 rounded-xl border-2 border-border bg-background px-3 text-sm outline-none focus:border-blue disabled:opacity-60"
            />
            <label className="inline-flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={r.is_active}
                disabled={locked}
                onChange={(e) => setRows((p) => p.map((x, j) => (j === i ? { ...x, is_active: e.target.checked } : x)))}
                className="h-4 w-4 accent-gold"
              />
              {tr.active}
            </label>
          </div>
        ))}
        {!locked && rows.length < 10 ? (
          <button
            type="button"
            onClick={() => setRows((p) => [...p, { id: null, name: '', cash_sources: [], is_active: true }])}
            className="inline-flex items-center gap-1 rounded-md border border-border px-3 py-2 text-sm hover:bg-background"
          >
            <Plus size={14} weight="bold" />
            {tr.add}
          </button>
        ) : null}
      </section>

      <section className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="border-b border-border text-left text-muted">
            <tr>
              <th className="px-4 py-3 font-medium">{tr.takes}</th>
              {active.map(({ r, i }) => (
                <th key={i} className="px-4 py-3 text-center font-medium">
                  {r.name || '—'}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {CASH_SOURCES.map((s) => (
              <tr key={s} className="border-b border-border last:border-0">
                <td className="px-4 py-3 text-foreground">{tr.sources[s]}</td>
                {active.map(({ i }) => (
                  <td key={i} className="px-4 py-3 text-center">
                    <input
                      type="radio"
                      name={`source-${s}`}
                      aria-label={`${tr.sources[s]} — ${rows[i].name}`}
                      checked={ownerOf(s) === i}
                      disabled={locked}
                      onChange={() => assign(s, i)}
                      className="h-4 w-4 accent-gold"
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {message ? (
        <p role={message.ok ? 'status' : 'alert'} className={`text-sm ${message.ok ? 'text-success' : 'text-danger'}`}>
          {message.text}
        </p>
      ) : null}
      <button
        type="button"
        onClick={save}
        disabled={pending || locked}
        className="inline-flex h-11 items-center gap-2 rounded-xl bg-gold px-5 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
      >
        {tr.save}
      </button>
    </div>
  )
}
