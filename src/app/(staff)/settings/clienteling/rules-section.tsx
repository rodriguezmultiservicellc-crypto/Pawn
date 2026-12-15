'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CalendarCheck } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { FOLLOWUP_RULES, RULE_KEYS, type RuleKey, type RulesView } from '@/lib/clienteling/auto-followups'
import { saveFollowupRulesAction } from './actions'

const input =
  'rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10 disabled:opacity-50'
const primary =
  'rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50'

/** One line as typed: the numbers stay text until Save (the server checks them again). */
type Line = { enabled: boolean; days: string; minimum: string }

function linesOf(view: RulesView): Record<RuleKey, Line> {
  const out = {} as Record<RuleKey, Line>
  for (const k of RULE_KEYS) {
    const s = view.settings[k]
    out[k] = { enabled: s.enabled, days: s.days === null ? '' : String(s.days), minimum: s.minimum === null ? '' : String(s.minimum) }
  }
  return out
}

/**
 * Settings → Sales CRM: the seven automatic follow-ups (patches/0251). `view`
 * null = they could not be read (said, never shown as the defaults). Not a
 * <form>: Save calls the action with the lines, like the ready-made messages.
 */
export function AutoFollowupRules({ view }: { view: RulesView | null }) {
  const { t } = useI18n()
  const a = t.clienteling.auto
  const errors = t.clienteling.errors as Record<string, string>
  const router = useRouter()
  const [pending, start] = useTransition()
  const [lines, setLines] = useState<Record<RuleKey, Line> | null>(() => (view ? linesOf(view) : null))
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null)

  const heading = (
    <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-navy">
      <CalendarCheck size={16} weight="bold" />
      {a.title}
    </h2>
  )
  if (!view || !lines) {
    return (
      <section className="rounded-xl border border-border bg-card p-5">
        {heading}
        <p role="alert" className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
          {a.loadFailed}
        </p>
      </section>
    )
  }

  const set = (k: RuleKey, patch: Partial<Line>) => {
    setSaid(null)
    setLines({ ...lines, [k]: { ...lines[k], ...patch } })
  }
  const save = () =>
    start(async () => {
      const r = await saveFollowupRulesAction(
        RULE_KEYS.map((k) => ({ rule_key: k, is_enabled: lines[k].enabled, days: lines[k].days, minimum: lines[k].minimum })),
      )
      if (r.ok) {
        setSaid({ ok: true, text: a.saved })
        router.refresh()
      } else {
        const text = r.error === 'not_allowed' ? a.notAllowed : (errors[r.error] ?? errors.failed)
        // A refusal about one line names it (a rule that is off is never refused for its numbers).
        setSaid({ ok: false, text: r.rule ? `${a.rules[r.rule].name}: ${text}` : text })
      }
    })

  return (
    <section className="rounded-xl border border-border bg-card p-5">
      {heading}
      <p className="mb-3 text-xs text-text-secondary">{a.subtitle}</p>
      <ul className="divide-y divide-border rounded-xl border border-border">
        {RULE_KEYS.map((k) => {
          const def = FOLLOWUP_RULES[k]
          const line = lines[k]
          const words = a.rules[k]
          return (
            <li key={k} className="flex flex-wrap items-start justify-between gap-3 p-3">
              <label className="flex min-w-0 flex-1 items-start gap-2">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 shrink-0"
                  checked={line.enabled}
                  onChange={(e) => set(k, { enabled: e.target.checked })}
                />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-foreground">{words.name}</span>
                  <span className="block text-xs text-text-secondary">{words.help}</span>
                  {k === 'birthday' ? (
                    <span className="mt-1 block text-xs text-muted">
                      {view.birthdayMessage === 'on' ? a.birthdayMessageOn : a.birthdayMessageOff}
                    </span>
                  ) : null}
                </span>
              </label>
              <div className="flex flex-wrap items-center gap-3">
                {def.days ? (
                  <label className="flex items-center gap-1.5 text-xs text-text-secondary">
                    <input
                      type="number"
                      inputMode="numeric"
                      className={`${input} w-20 font-mono`}
                      min={def.days.min}
                      max={def.days.max}
                      step={1}
                      value={line.days}
                      disabled={!line.enabled}
                      onChange={(e) => set(k, { days: e.target.value })}
                    />
                    {a[def.days.anchor]}
                  </label>
                ) : (
                  <span className="text-xs text-text-secondary">{a.sameDay}</span>
                )}
                {def.minimum ? (
                  <label className="flex items-center gap-1.5 text-xs text-text-secondary">
                    {a.minimum}
                    <input
                      type="text"
                      inputMode="decimal"
                      className={`${input} w-28 font-mono`}
                      value={line.minimum}
                      disabled={!line.enabled}
                      onChange={(e) => set(k, { minimum: e.target.value })}
                    />
                  </label>
                ) : null}
              </div>
            </li>
          )
        })}
      </ul>
      {said ? (
        <p
          role={said.ok ? 'status' : 'alert'}
          className={`mt-3 rounded-md border px-3 py-2 text-sm ${said.ok ? 'border-success/30 bg-success/10 text-success' : 'border-danger/30 bg-danger/10 text-danger'}`}
        >
          {said.text}
        </p>
      ) : null}
      <div className="mt-3">
        <button type="button" className={primary} disabled={pending} onClick={save}>
          {pending ? a.saving : a.save}
        </button>
      </div>
    </section>
  )
}
