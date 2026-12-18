'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, ChatCircleText } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { SNIPPET_TITLE_MAX, SNIPPET_VARIABLES, TEXT_MAX } from '@/lib/clienteling/messages'
import type { Snippet } from '@/lib/clienteling/contact-server'
import type { RulesView } from '@/lib/clienteling/auto-followups'
import { AutoFollowupRules } from './rules-section'
import { AppointmentRemindersCard } from './appointment-reminders-card'
import { addExampleSnippetsAction, removeSnippetAction, saveSnippetAction } from './actions'

const input =
  'w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10'
const label = 'block text-xs font-semibold text-text-secondary'
const primary =
  'rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50'
const secondary =
  'rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-background disabled:opacity-50'

type Draft = { id: string | null; title: string; body_en: string; body_es: string; is_active: boolean }
const BLANK: Draft = { id: null, title: '', body_en: '', body_es: '', is_active: true }

/** Which button is writing: its label says so while it works. */
type Busy = 'save' | 'remove' | 'examples'

export default function ClientelingSettingsContent({
  snippets,
  rules,
  appointmentReminders,
  backTo,
}: {
  snippets: Snippet[]
  /** The automatic follow-ups; null = they could not be read. */
  rules: RulesView | null
  /** The day-before appointment reminder (patches/0327); null = not read. */
  appointmentReminders: boolean | null
  /** Where the person came from: the Settings page, or (no settings key) the Sales team page. */
  backTo: 'settings' | 'team'
}) {
  const { t } = useI18n()
  const c = t.clienteling
  const sn = c.snippets
  const errors = c.errors as Record<string, string>
  const router = useRouter()
  const [pending, start] = useTransition()
  const [busy, setBusy] = useState<Busy | null>(null)
  /** What went wrong, and where it is said: next to the form's Save, or above the list. */
  const [error, setError] = useState<{ at: 'form' | 'list'; text: string } | null>(null)
  /** The message being added or changed; null = the list alone. */
  const [draft, setDraft] = useState<Draft | null>(null)
  /** The row whose Remove is waiting to be confirmed. */
  const [removing, setRemoving] = useState<string | null>(null)

  /** `closes`: the message this write finishes with — the form is closed when it is the one open. */
  const run = (kind: Busy, work: () => Promise<{ ok: true } | { ok: false; error: string }>, closes?: string | null) => {
    setBusy(kind)
    setError(null)
    start(async () => {
      const r = await work()
      if (r.ok) {
        // A message being typed is kept when ANOTHER one is removed.
        if (closes !== undefined) setDraft((d) => (d && d.id === closes ? null : d))
        setRemoving(null)
        router.refresh()
      } else {
        // errors.not_allowed is about a customer of another salesperson; here it is the permission.
        const text = r.error === 'not_allowed' ? sn.notAllowed : errors[r.error] ?? errors.failed
        setError({ at: kind === 'save' ? 'form' : 'list', text })
      }
    })
  }
  const working = (kind: Busy) => pending && busy === kind
  const variables = SNIPPET_VARIABLES.map((v) => `{{${v}}}`).join(', ')
  const alert = (text: string) => (
    <p role="alert" className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
      {text}
    </p>
  )

  return (
    <div className="space-y-6">
      <div>
        <Link
          href={backTo === 'settings' ? '/settings' : '/clienteling/team'}
          className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground"
        >
          <ArrowLeft size={14} weight="bold" />
          {backTo === 'settings' ? sn.back : c.team.title}
        </Link>
        <h1 className="mt-2 font-display text-2xl font-bold text-foreground">{sn.title}</h1>
        <p className="text-sm text-muted">{sn.subtitle}</p>
      </div>

      {error?.at === 'list' ? alert(error.text) : null}

      <AutoFollowupRules view={rules} />

      <AppointmentRemindersCard on={appointmentReminders} />

      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-navy">
          <ChatCircleText size={16} weight="bold" />
          {sn.heading}
        </h2>

        {snippets.length === 0 ? (
          <p className="text-sm text-muted">{sn.empty}</p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {snippets.map((s) => (
              <li key={s.id} className="flex flex-wrap items-start justify-between gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-foreground">
                    {s.title}
                    {s.is_active ? null : (
                      <span className="ml-2 rounded-full bg-border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted">{sn.inactive}</span>
                    )}
                  </p>
                  <p className="mt-0.5 whitespace-pre-wrap text-xs text-text-secondary">{s.body_en}</p>
                  {s.body_es ? <p className="mt-1 whitespace-pre-wrap text-xs text-muted">{s.body_es}</p> : null}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {removing === s.id ? (
                    <>
                      <button
                        type="button"
                        className={secondary}
                        disabled={pending}
                        onClick={() => run('remove', () => removeSnippetAction({ id: s.id }), s.id)}
                      >
                        {working('remove') ? sn.saving : sn.removeConfirm}
                      </button>
                      <button type="button" className={secondary} disabled={pending} onClick={() => setRemoving(null)}>
                        {sn.cancel}
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className={secondary}
                        disabled={pending}
                        onClick={() => {
                          setError(null)
                          setDraft({ id: s.id, title: s.title, body_en: s.body_en, body_es: s.body_es ?? '', is_active: s.is_active })
                        }}
                      >
                        {sn.edit}
                      </button>
                      <button type="button" className={secondary} disabled={pending} onClick={() => setRemoving(s.id)}>
                        {sn.remove}
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}

        {draft === null ? (
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className={primary}
              disabled={pending}
              onClick={() => {
                setError(null)
                setDraft(BLANK)
              }}
            >
              {sn.add}
            </button>
            {snippets.length === 0 ? (
              <button type="button" className={secondary} disabled={pending} onClick={() => run('examples', () => addExampleSnippetsAction())}>
                {working('examples') ? sn.saving : sn.addExamples}
              </button>
            ) : null}
          </div>
        ) : (
          // Not a <form>: Save is a button that calls the action with the fields' state.
          <div className="mt-4 space-y-3 rounded-xl border border-border bg-background p-4">
            <label className={label}>
              {sn.name}
              <input
                className={`${input} mt-1`}
                value={draft.title}
                maxLength={SNIPPET_TITLE_MAX}
                placeholder={sn.namePlaceholder}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              />
            </label>
            <label className={label}>
              {sn.bodyEn}
              <textarea className={`${input} mt-1`} rows={4} maxLength={TEXT_MAX} value={draft.body_en} onChange={(e) => setDraft({ ...draft, body_en: e.target.value })} />
            </label>
            <label className={label}>
              {sn.bodyEs}
              <textarea className={`${input} mt-1`} rows={4} maxLength={TEXT_MAX} value={draft.body_es} onChange={(e) => setDraft({ ...draft, body_es: e.target.value })} />
              <span className="mt-0.5 block font-normal text-muted">{sn.bodyEsHelp}</span>
            </label>
            <p className="text-xs text-text-secondary">{sn.variables.replace('{list}', variables)}</p>
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input type="checkbox" className="h-4 w-4" checked={draft.is_active} onChange={(e) => setDraft({ ...draft, is_active: e.target.checked })} />
              {sn.active}
            </label>
            {error?.at === 'form' ? alert(error.text) : null}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={primary} disabled={pending} onClick={() => run('save', () => saveSnippetAction(draft), draft.id)}>
                {working('save') ? sn.saving : sn.save}
              </button>
              <button
                type="button"
                className={secondary}
                disabled={pending}
                onClick={() => {
                  setDraft(null)
                  setError(null)
                }}
              >
                {sn.cancel}
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
