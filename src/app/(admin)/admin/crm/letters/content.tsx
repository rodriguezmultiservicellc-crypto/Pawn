'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import {
  LETTER_KINDS,
  LETTER_LANGUAGES,
  LETTER_TITLE_MAX,
  LETTER_VARIABLES,
  unknownVariables,
  type LetterKind,
  type LetterLanguage,
} from '@/lib/crm/letters'
import type { CrmLetterTemplate } from '@/lib/crm/letters-server'
import { removeCrmLetterTemplateAction, saveCrmLetterTemplateAction } from '../actions'

const INPUT = 'w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none'
const LABEL = 'mb-1 block text-xs font-semibold text-foreground'
const BTN = 'rounded-xl border border-border bg-card px-3 py-1.5 text-sm font-semibold text-foreground hover:bg-background disabled:opacity-50'
const GOLD = 'rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50'

type Form = { id: string | null; name: string; kind: LetterKind; language: LetterLanguage; body: string }

/** Admin > CRM > Letter templates (patches/0294). */
export default function LetterTemplatesContent({ templates }: { templates: CrmLetterTemplate[] }) {
  const { t } = useI18n()
  const L = t.crm.letters
  const T = L.templates
  const router = useRouter()
  const [pending, start] = useTransition()
  const [form, setForm] = useState<Form | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)

  const unknown = form ? unknownVariables(form.body) : []

  const save = () => {
    if (!form) return
    setError(null)
    start(async () => {
      const r = await saveCrmLetterTemplateAction(form)
      if (!r.ok) {
        setError(
          r.error === 'unknown_variable'
            ? T.unknownVariable.replace('{names}', (r.names ?? []).map((n) => `{{${n}}}`).join(', '))
            : r.error === 'invalid'
              ? T.invalid
              : T.saveFailed,
        )
        return
      }
      setForm(null)
      setNote(T.saved)
      router.refresh()
    })
  }

  return (
    <div className="max-w-4xl space-y-6">
      <header>
        <Link href="/admin/crm" className="text-sm text-blue hover:underline">
          ← {T.back}
        </Link>
        <h1 className="mt-1 font-display text-2xl font-bold text-foreground">{T.title}</h1>
        <p className="mt-1 text-sm text-muted">{T.subtitle}</p>
      </header>

      {note ? <p role="status" className="text-sm text-success">{note}</p> : null}

      {form ? (
        <section className="space-y-3 rounded-xl border border-border bg-card p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="sm:col-span-1">
              <span className={LABEL}>{T.name}</span>
              <input className={INPUT} maxLength={LETTER_TITLE_MAX} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </label>
            <label>
              <span className={LABEL}>{L.kind}</span>
              <select className={INPUT} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as LetterKind })}>
                {LETTER_KINDS.map((k) => (
                  <option key={k} value={k}>{L.kinds[k]}</option>
                ))}
              </select>
            </label>
            <label>
              <span className={LABEL}>{L.language}</span>
              <select className={INPUT} value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value as LetterLanguage })}>
                {LETTER_LANGUAGES.map((k) => (
                  <option key={k} value={k}>{L.languages[k]}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="block">
            <span className={LABEL}>{T.body}</span>
            <textarea className={`${INPUT} font-serif leading-relaxed`} rows={18} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
            <span className="mt-1 block text-xs text-muted">{L.bodyHelp}</span>
          </label>
          <p className="text-xs text-muted">
            {T.variables.replace('{list}', LETTER_VARIABLES.map((v) => `{{${v}}}`).join('  '))}
            <br />
            {T.variablesHelp}
          </p>
          {unknown.length > 0 ? (
            <p className="text-sm text-danger">{T.unknownVariable.replace('{names}', unknown.map((n) => `{{${n}}}`).join(', '))}</p>
          ) : null}
          {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
          <div className="flex gap-2">
            <button type="button" className={GOLD} disabled={pending || unknown.length > 0 || form.name.trim() === '' || form.body.trim().length < 20} onClick={save}>
              {T.save}
            </button>
            <button type="button" className={BTN} disabled={pending} onClick={() => setForm(null)}>
              {L.cancel}
            </button>
          </div>
        </section>
      ) : (
        <button
          type="button"
          className={GOLD}
          onClick={() => {
            setNote(null)
            setError(null)
            setForm({ id: null, name: '', kind: 'custom', language: 'en', body: '' })
          }}
        >
          {T.add}
        </button>
      )}

      <section className="space-y-2">
        {templates.length === 0 ? <p className="text-sm text-muted">{T.none}</p> : null}
        {templates.map((x) => (
          <details key={x.id} className="rounded-xl border border-border bg-card px-4 py-3">
            <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold text-foreground">{x.name}</span>
              <span className="rounded-full bg-navy px-2 py-0.5 text-xs font-semibold text-white">{L.kinds[x.kind]}</span>
              <span className="text-xs text-muted">{L.languages[x.language]}</span>
            </summary>
            <p className="mt-3 whitespace-pre-wrap font-serif text-sm leading-relaxed text-foreground">{x.body}</p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                className={BTN}
                disabled={pending}
                onClick={() => {
                  setNote(null)
                  setError(null)
                  setForm({ id: x.id, name: x.name, kind: x.kind, language: x.language, body: x.body })
                  window.scrollTo({ top: 0, behavior: 'smooth' })
                }}
              >
                {T.edit}
              </button>
              <button
                type="button"
                className={`${BTN} text-danger`}
                disabled={pending}
                onClick={() => {
                  if (!window.confirm(T.removeConfirm)) return
                  start(async () => {
                    await removeCrmLetterTemplateAction(x.id)
                    router.refresh()
                  })
                }}
              >
                {T.remove}
              </button>
            </div>
          </details>
        ))}
      </section>
    </div>
  )
}
