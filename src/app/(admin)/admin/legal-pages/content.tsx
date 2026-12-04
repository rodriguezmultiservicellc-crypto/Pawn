'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowDown, ArrowSquareOut, ArrowUp, ArrowCounterClockwise, FloppyDisk, Plus, Trash } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { shortDateTime } from '@/lib/format/money'
import {
  DEFAULT_LEGAL_CONTENT,
  LEGAL_LIMITS,
  type LegalContent,
  type LegalDoc,
  type LegalDocKey,
  type LegalLang,
  type LegalSection,
} from '@/lib/legal/content'
import { CRM_INPUT } from '../crm/LeadForm'
import { saveLegalPagesAction } from './actions'
import { useShopTimeZone } from '@/lib/format/shop-time-context'

function swap<T>(arr: T[], a: number, b: number): T[] {
  if (b < 0 || b >= arr.length) return arr
  const next = [...arr]
  ;[next[a], next[b]] = [next[b]!, next[a]!]
  return next
}

export default function LegalPagesContent({ initial, updatedAt }: { initial: LegalContent; updatedAt: string | null }) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  const g = t.legalAdmin
  const router = useRouter()
  const [content, setContent] = useState<LegalContent>(initial)
  const [doc, setDoc] = useState<LegalDocKey>('terms')
  const [lang, setLang] = useState<LegalLang>('en')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, start] = useTransition()

  const d = content[lang][doc]
  const docName = doc === 'terms' ? g.terms : g.privacy
  const langName = lang === 'en' ? g.english : g.spanish

  const patch = (fn: (p: LegalDoc) => LegalDoc) =>
    setContent((prev) => ({ ...prev, [lang]: { ...prev[lang], [doc]: fn(prev[lang][doc]) } }))
  const patchSections = (fn: (s: LegalSection[]) => LegalSection[]) => patch((p) => ({ ...p, sections: fn(p.sections) }))

  function save() {
    setMsg(null)
    start(async () => {
      const res = await saveLegalPagesAction(content)
      if (!res.ok) {
        setMsg({ ok: false, text: g.errors[res.error] })
        return
      }
      setMsg({ ok: true, text: g.saved })
      router.refresh()
    })
  }

  const pill = (active: boolean) =>
    `rounded-full px-3 py-1 text-xs font-semibold ${active ? 'bg-navy text-white' : 'text-text-secondary hover:text-foreground'}`

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display text-2xl font-bold text-foreground">{g.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">{g.subtitle}</p>
        <p className="mt-1 text-xs text-muted">
          {updatedAt ? g.lastSaved.replace('{date}', shortDateTime(updatedAt, timeZone)) : g.neverSaved}
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex gap-0.5 rounded-full border border-border bg-background p-0.5">
          {(['terms', 'privacy'] as const).map((k) => (
            <button key={k} type="button" onClick={() => setDoc(k)} className={pill(doc === k)}>
              {k === 'terms' ? g.terms : g.privacy}
            </button>
          ))}
        </div>
        <div className="inline-flex gap-0.5 rounded-full border border-border bg-background p-0.5">
          {(['en', 'es'] as const).map((k) => (
            <button key={k} type="button" onClick={() => setLang(k)} className={pill(lang === k)}>
              {k === 'en' ? g.english : g.spanish}
            </button>
          ))}
        </div>
        <a
          href={`/${doc}?lang=${lang}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-xs font-semibold text-blue hover:underline"
        >
          {g.view} <ArrowSquareOut size={12} />
        </a>
      </div>

      <div className="max-w-3xl space-y-5 rounded-xl border border-border bg-card p-5">
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-text-secondary">{g.pageTitle}</span>
          <input
            maxLength={LEGAL_LIMITS.title}
            value={d.title}
            onChange={(e) => patch((p) => ({ ...p, title: e.target.value }))}
            className={CRM_INPUT}
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-text-secondary">{g.intro}</span>
          <textarea
            rows={3}
            maxLength={LEGAL_LIMITS.intro}
            value={d.intro}
            onChange={(e) => patch((p) => ({ ...p, intro: e.target.value }))}
            className={CRM_INPUT}
          />
        </label>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-text-secondary">{g.sections}</span>
            <button
              type="button"
              disabled={d.sections.length >= LEGAL_LIMITS.sections}
              onClick={() => patchSections((s) => [...s, { heading: '', body: '' }])}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue hover:underline disabled:opacity-40"
            >
              <Plus size={13} /> {g.addSection}
            </button>
          </div>

          {d.sections.map((sec, i) => (
            <div key={i} className="space-y-2 rounded-xl border border-border bg-background p-3">
              <div className="flex items-center gap-1.5">
                <input
                  value={sec.heading}
                  maxLength={LEGAL_LIMITS.heading}
                  placeholder={g.heading}
                  aria-label={g.heading}
                  onChange={(e) => patchSections((s) => s.map((x, j) => (j === i ? { ...x, heading: e.target.value } : x)))}
                  className={`${CRM_INPUT} font-semibold`}
                />
                <button type="button" disabled={i === 0} onClick={() => patchSections((s) => swap(s, i, i - 1))} title={g.moveUp} aria-label={g.moveUp} className="p-1.5 text-muted hover:text-foreground disabled:opacity-30">
                  <ArrowUp size={14} />
                </button>
                <button type="button" disabled={i === d.sections.length - 1} onClick={() => patchSections((s) => swap(s, i, i + 1))} title={g.moveDown} aria-label={g.moveDown} className="p-1.5 text-muted hover:text-foreground disabled:opacity-30">
                  <ArrowDown size={14} />
                </button>
                <button type="button" onClick={() => patchSections((s) => s.filter((_, j) => j !== i))} title={g.remove} aria-label={g.remove} className="p-1.5 text-danger hover:opacity-70">
                  <Trash size={14} />
                </button>
              </div>
              <textarea
                value={sec.body}
                maxLength={LEGAL_LIMITS.body}
                placeholder={g.body}
                aria-label={g.body}
                rows={Math.min(16, Math.max(4, sec.body.split('\n').length + 1))}
                onChange={(e) => patchSections((s) => s.map((x, j) => (j === i ? { ...x, body: e.target.value } : x)))}
                className={CRM_INPUT}
              />
            </div>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
        >
          <FloppyDisk size={15} /> {busy ? g.saving : g.save}
        </button>
        <button
          type="button"
          onClick={() => {
            if (window.confirm(g.confirmReset.replace('{doc}', docName).replace('{lang}', langName))) {
              patch(() => structuredClone(DEFAULT_LEGAL_CONTENT[lang][doc]))
            }
          }}
          className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-xs font-semibold text-text-secondary hover:text-foreground"
        >
          <ArrowCounterClockwise size={14} /> {g.resetDefault}
        </button>
        {msg ? <span className={`text-xs ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</span> : null}
      </div>
    </div>
  )
}
