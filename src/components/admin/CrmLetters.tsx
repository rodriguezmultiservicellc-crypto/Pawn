'use client'

import { useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { EnvelopeSimple, PencilSimple, Printer, Sparkle, Tag } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { shortDate } from '@/lib/format/money'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import {
  LETTER_KINDS,
  LETTER_LANGUAGES,
  LETTER_TITLE_MAX,
  fillLetter,
  hasPlaceholder,
  type LetterKind,
  type LetterLanguage,
  type LetterSource,
  type LetterVariable,
} from '@/lib/crm/letters'
import type { CrmLetterRow, CrmLetterTemplate } from '@/lib/crm/letters-server'
import {
  markCrmLetterMailedAction,
  markCrmLetterPrintedAction,
  removeCrmLetterAction,
  saveCrmLetterAction,
} from '@/app/(admin)/admin/crm/actions'

const INPUT = 'w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none'
const LABEL = 'mb-1 block text-xs font-semibold text-foreground'
const BTN = 'inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-1.5 text-sm font-semibold text-foreground hover:bg-background disabled:opacity-50'
const GOLD = 'inline-flex items-center gap-1.5 rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50'

const printUrl = (id: string) => `/api/admin/crm-letter/${id}`
/** The mailing label page (a label, or a #10 envelope) — as stamped on a letter, or of the prospect now. */
const labelUrl = (by: 'letter' | 'lead', id: string) => `/api/admin/crm-label?${by}=${id}`

type Draft = {
  /** A saved, never-printed letter being edited; null = a new one. */
  id: string | null
  kind: LetterKind
  language: LetterLanguage
  start: LetterSource
  templateId: string
  title: string
  body: string
  /** Where the words came from (what is saved as the letter's source). */
  source: LetterSource
  notes: string
}

/**
 * Letters on a CRM lead (patches/0294): the saved letters and the composer —
 * start from a template, an AI draft or a blank page; the person edits and
 * saves; Print opens the printable page; "Mark as mailed" logs a Mailer.
 */
export function CrmLetters({
  leadId,
  letters,
  templates,
  vars,
  missing,
  doNotContact,
}: {
  leadId: string
  letters: CrmLetterRow[]
  templates: CrmLetterTemplate[]
  vars: Record<LetterLanguage, Record<LetterVariable, string>>
  /** What the mailing address still needs. */
  missing: Array<'address' | 'city' | 'state' | 'zip'>
  doNotContact: boolean
}) {
  const { t, lang } = useI18n()
  const L = t.crm.letters
  const timeZone = useShopTimeZone()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [viewing, setViewing] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [emptyVars, setEmptyVars] = useState<LetterVariable[]>([])
  const [writing, setWriting] = useState(false)

  const blocked = doNotContact || missing.length > 0
  const offered = useMemo(
    () => (draft ? templates.filter((x) => x.kind === draft.kind && x.language === draft.language) : []),
    [templates, draft],
  )

  const open = (d: Partial<Draft> = {}) => {
    setError(null)
    setNote(null)
    setEmptyVars([])
    setDraft({
      id: null,
      kind: 'first_contact',
      language: lang === 'es' ? 'es' : 'en',
      start: 'template',
      templateId: '',
      title: '',
      body: '',
      source: 'manual',
      notes: '',
      ...d,
    })
  }

  const applyTemplate = (d: Draft, id: string): Draft => {
    const tpl = templates.find((x) => x.id === id)
    if (!tpl) return { ...d, templateId: '' }
    const filled = fillLetter(tpl.body, vars[d.language])
    setEmptyVars(filled.empty)
    return { ...d, templateId: id, body: filled.text, title: d.title || tpl.name.slice(0, LETTER_TITLE_MAX), source: 'template' }
  }

  const writeWithAi = async () => {
    if (!draft) return
    setError(null)
    setWriting(true)
    try {
      const res = await fetch('/api/ai/crm-letter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leadId, kind: draft.kind, language: draft.language, notes: draft.notes }),
      })
      const json = (await res.json().catch(() => ({}))) as { body?: string; error?: string }
      if (!res.ok || !json.body) {
        setError((L.aiErrors as Record<string, string>)[json.error ?? 'failed'] ?? L.aiErrors.failed)
        return
      }
      setEmptyVars([])
      setDraft((d) =>
        d ? { ...d, body: json.body!, source: 'ai', templateId: '', title: d.title || `${L.kinds[d.kind]} (${L.sources.ai})` } : d,
      )
    } catch {
      setError(L.aiErrors.failed)
    } finally {
      setWriting(false)
    }
  }

  const save = (thenPrint: boolean) => {
    if (!draft) return
    setError(null)
    // Opened now, inside the click, so the browser does not block it.
    const win = thenPrint ? window.open('', '_blank') : null
    start(async () => {
      const r = await saveCrmLetterAction(leadId, {
        id: draft.id,
        kind: draft.kind,
        language: draft.language,
        source: draft.source,
        template_id: draft.source === 'template' && draft.templateId ? draft.templateId : null,
        title: draft.title.trim() || L.kinds[draft.kind],
        body: draft.body,
      })
      if (!r.ok) {
        win?.close()
        setError(L.errors[r.error])
        return
      }
      if (win) {
        await markCrmLetterPrintedAction(r.id, leadId)
        win.location.href = printUrl(r.id)
      }
      setDraft(null)
      setNote(L.saved)
      router.refresh()
    })
  }

  const print = (id: string) => {
    window.open(printUrl(id), '_blank')
    start(async () => {
      await markCrmLetterPrintedAction(id, leadId)
      router.refresh()
    })
  }

  const act = (fn: () => Promise<{ ok: boolean }>) =>
    start(async () => {
      setError(null)
      const r = await fn()
      if (!r.ok) setError(L.errors.save_failed)
      router.refresh()
    })

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4" aria-labelledby="crm-letters-h">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="crm-letters-h" className="text-sm font-semibold text-foreground">{L.title}</h2>
        <Link href="/admin/crm/letters" className="text-xs font-semibold text-blue hover:underline">
          {L.templatesLink}
        </Link>
        {!blocked ? (
          <a href={labelUrl('lead', leadId)} target="_blank" rel="noopener noreferrer" className={`${BTN} ml-auto`}>
            <Tag size={16} weight="bold" /> {L.addressLabel}
          </a>
        ) : null}
        {!draft && !blocked ? (
          <button type="button" className={GOLD} onClick={() => open()}>
            <EnvelopeSimple size={16} weight="bold" /> {L.newLetter}
          </button>
        ) : null}
      </div>
      <p className="text-xs text-muted">{L.intro}</p>

      {doNotContact ? <p className="rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">{L.doNotContact}</p> : null}
      {!doNotContact && missing.length > 0 ? (
        <p className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-foreground">
          {L.missingAddress.replace('{fields}', missing.map((m) => L.addressFields[m]).join(', '))}
        </p>
      ) : null}
      {note ? <p role="status" className="text-sm text-success">{note}</p> : null}
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}

      {draft ? (
        <div className="space-y-3 rounded-xl border border-border bg-background p-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label>
              <span className={LABEL}>{L.kind}</span>
              <select
                className={INPUT}
                value={draft.kind}
                onChange={(e) => setDraft({ ...draft, kind: e.target.value as LetterKind, templateId: '' })}
              >
                {LETTER_KINDS.map((k) => (
                  <option key={k} value={k}>{L.kinds[k]}</option>
                ))}
              </select>
            </label>
            <label>
              <span className={LABEL}>{L.language}</span>
              <select
                className={INPUT}
                value={draft.language}
                onChange={(e) => setDraft({ ...draft, language: e.target.value as LetterLanguage, templateId: '' })}
              >
                {LETTER_LANGUAGES.map((k) => (
                  <option key={k} value={k}>{L.languages[k]}</option>
                ))}
              </select>
            </label>
            <label>
              <span className={LABEL}>{L.startFrom}</span>
              <select className={INPUT} value={draft.start} onChange={(e) => setDraft({ ...draft, start: e.target.value as LetterSource })}>
                {(['template', 'ai', 'manual'] as const).map((k) => (
                  <option key={k} value={k}>{L.starts[k]}</option>
                ))}
              </select>
            </label>
          </div>

          {draft.start === 'template' ? (
            offered.length === 0 ? (
              <p className="text-sm text-muted">{L.noTemplates}</p>
            ) : (
              <label className="block">
                <span className={LABEL}>{L.template}</span>
                <select className={INPUT} value={draft.templateId} onChange={(e) => setDraft(applyTemplate(draft, e.target.value))}>
                  <option value="">{L.pickTemplate}</option>
                  {offered.map((x) => (
                    <option key={x.id} value={x.id}>{x.name}</option>
                  ))}
                </select>
              </label>
            )
          ) : null}

          {draft.start === 'ai' ? (
            <div className="space-y-2">
              <label className="block">
                <span className={LABEL}>{L.aiNotes}</span>
                <textarea
                  className={INPUT}
                  rows={2}
                  maxLength={1500}
                  value={draft.notes}
                  placeholder={L.aiNotesPlaceholder}
                  onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                />
              </label>
              <button type="button" className={BTN} disabled={writing || pending} onClick={writeWithAi}>
                <Sparkle size={16} weight="fill" className="text-gold" /> {writing ? L.aiWriting : L.aiWrite}
              </button>
            </div>
          ) : null}

          <label className="block">
            <span className={LABEL}>{L.letterTitle}</span>
            <input
              className={INPUT}
              maxLength={LETTER_TITLE_MAX}
              value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            />
          </label>
          <label className="block">
            <span className={LABEL}>{L.body}</span>
            <textarea
              className={`${INPUT} font-serif leading-relaxed`}
              rows={18}
              value={draft.body}
              onChange={(e) => {
                setEmptyVars([])
                // Words typed over a template or a draft are still that letter's start.
                setDraft({ ...draft, body: e.target.value, source: draft.body === '' ? 'manual' : draft.source })
              }}
            />
            <span className="mt-1 block text-xs text-muted">{L.bodyHelp}</span>
          </label>
          {draft.source === 'ai' ? <p className="text-xs font-semibold text-foreground">{L.aiNote}</p> : null}
          {emptyVars.length > 0 ? (
            <p className="text-sm text-danger">{L.emptyVars.replace('{names}', emptyVars.join(', '))}</p>
          ) : null}
          {hasPlaceholder(draft.body) ? <p className="text-sm text-danger">{L.placeholderLeft}</p> : null}

          <div className="flex flex-wrap gap-2">
            <button type="button" className={GOLD} disabled={pending || writing || blocked || draft.body.trim().length < 20 || hasPlaceholder(draft.body)} onClick={() => save(true)}>
              <Printer size={16} weight="bold" /> {L.saveAndPrint}
            </button>
            <button type="button" className={BTN} disabled={pending || writing || blocked || draft.body.trim().length < 20 || hasPlaceholder(draft.body)} onClick={() => save(false)}>
              {L.save}
            </button>
            <button type="button" className={BTN} disabled={pending} onClick={() => setDraft(null)}>
              {L.cancel}
            </button>
          </div>
        </div>
      ) : null}

      {letters.length === 0 && !draft ? <p className="text-sm text-muted">{L.none}</p> : null}
      <ul className="space-y-2">
        {letters.map((x) => (
          <li key={x.id} className="rounded-xl border border-border px-3 py-2">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold text-foreground">{x.title}</span>
              <span className="rounded-full bg-navy px-2 py-0.5 text-xs font-semibold text-white">{L.kinds[x.kind]}</span>
              <span className="text-xs text-muted">
                {L.languages[x.language]} · {L.sources[x.source]}
              </span>
              <span className={`text-xs ${x.mailed_at ? 'text-success' : 'text-muted'}`}>
                {x.mailed_at
                  ? L.statusMailed.replace('{date}', shortDate(x.mailed_at, timeZone))
                  : x.printed_at
                    ? L.statusPrinted.replace('{date}', shortDate(x.printed_at, timeZone))
                    : L.statusDraft}
              </span>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className={BTN} disabled={pending || doNotContact} onClick={() => print(x.id)}>
                <Printer size={14} weight="bold" /> {x.printed_at ? L.printAgain : L.print}
              </button>
              {!doNotContact ? (
                <a href={labelUrl('letter', x.id)} target="_blank" rel="noopener noreferrer" className={BTN}>
                  <Tag size={14} weight="bold" /> {L.addressLabel}
                </a>
              ) : null}
              {x.printed_at && !x.mailed_at ? (
                <button
                  type="button"
                  className={BTN}
                  disabled={pending || doNotContact}
                  onClick={() => {
                    if (window.confirm(L.mailedConfirm)) act(() => markCrmLetterMailedAction(x.id, leadId))
                  }}
                >
                  <EnvelopeSimple size={14} weight="bold" /> {L.mailed}
                </button>
              ) : null}
              {!x.printed_at ? (
                <button
                  type="button"
                  className={BTN}
                  disabled={pending || blocked}
                  onClick={() => open({ id: x.id, kind: x.kind, language: x.language, start: 'manual', title: x.title, body: x.body, source: x.source })}
                >
                  <PencilSimple size={14} weight="bold" /> {L.edit}
                </button>
              ) : (
                <button type="button" className={BTN} onClick={() => setViewing(viewing === x.id ? null : x.id)}>
                  {L.view}
                </button>
              )}
              <button
                type="button"
                className={BTN}
                disabled={pending || blocked}
                onClick={() => open({ kind: x.kind, language: x.language, start: 'manual', title: x.title, body: x.body, source: 'manual' })}
              >
                {L.copy}
              </button>
              <button
                type="button"
                className="ml-auto text-xs text-muted hover:text-danger"
                disabled={pending}
                onClick={() => {
                  if (window.confirm(L.removeConfirm)) act(() => removeCrmLetterAction(x.id, leadId))
                }}
              >
                {L.remove}
              </button>
            </div>
            {viewing === x.id ? (
              <div className="mt-2 rounded-xl bg-background p-3">
                <p className="mb-2 text-xs text-muted">{L.printedLocked}</p>
                <p className="whitespace-pre-wrap font-serif text-sm leading-relaxed text-foreground">{x.body}</p>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  )
}
