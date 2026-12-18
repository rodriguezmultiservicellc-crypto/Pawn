'use client'

import { useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { INPUT, LABEL, PRIMARY_BTN } from '@/lib/ui/ledger'
import { ID_KINDS, PROFILE_LIMITS, type VoiceAgentProfile, type VoiceLookups } from '@/lib/voice/agent-profile'
import { defaultVoicePrompt } from '@/lib/voice/prompt'
import type { VoiceProfileView } from '@/lib/voice/profile-server'
import { saveVoiceProfileAction } from './actions'

type TextField = keyof typeof PROFILE_LIMITS

/** Settings → Phone agent: the store's answers for its AI phone agent and the script they make (patches/0323). */
export default function PhoneAgentContent({ view }: { view: VoiceProfileView }) {
  const { t } = useI18n()
  const p = t.phoneAgent
  const router = useRouter()
  const [pending, start] = useTransition()
  const [draft, setDraft] = useState<VoiceAgentProfile>(view.profile)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const set = (patch: Partial<VoiceAgentProfile>) => setDraft((d) => ({ ...d, ...patch }))
  const setLookup = (k: keyof VoiceLookups, v: boolean) => setDraft((d) => ({ ...d, lookups: { ...d.lookups, [k]: v } }))
  const script = useMemo(() => defaultVoicePrompt(view.facts, draft), [view.facts, draft])
  const f = view.facts

  const save = () =>
    start(async () => {
      setMsg(null)
      setErrors({})
      const r = await saveVoiceProfileAction(draft)
      if (r.ok) {
        setMsg({ ok: true, text: r.live ? p.saved : p.savedLater })
        router.refresh()
        return
      }
      setErrors(Object.fromEntries((r.errors ?? []).map((e) => [e.field, (p.errors as Record<string, string>)[e.error] ?? p.errors.failed])))
      setMsg({ ok: false, text: (p.errors as Record<string, string>)[r.error] ?? p.errors.failed })
    })

  const text = (k: TextField, label: string, opts?: { area?: boolean; help?: string; placeholder?: string }) => (
    <label className="block">
      <span className={`mb-1 block ${LABEL}`}>{label}</span>
      {opts?.area ? (
        <textarea
          value={draft[k]}
          onChange={(e) => set({ [k]: e.target.value } as Partial<VoiceAgentProfile>)}
          maxLength={PROFILE_LIMITS[k]}
          rows={3}
          placeholder={opts?.placeholder}
          className={`${INPUT} h-auto py-2`}
        />
      ) : (
        <input
          value={draft[k]}
          onChange={(e) => set({ [k]: e.target.value } as Partial<VoiceAgentProfile>)}
          maxLength={PROFILE_LIMITS[k]}
          placeholder={opts?.placeholder}
          className={INPUT}
        />
      )}
      {opts?.help ? <span className="mt-1 block text-xs text-muted">{opts.help}</span> : null}
      {errors[k] ? <span className="mt-1 block text-xs text-danger">{errors[k]}</span> : null}
    </label>
  )

  const radio = <K extends 'language' | 'ownerByName' | 'pricePolicy' | 'repairsBy'>(k: K, options: Array<[VoiceAgentProfile[K], string]>) => (
    <div className="flex flex-wrap gap-x-5 gap-y-2">
      {options.map(([value, label]) => (
        <label key={String(value)} className="flex items-center gap-2 text-sm text-foreground">
          <input type="radio" checked={draft[k] === value} onChange={() => set({ [k]: value } as Partial<VoiceAgentProfile>)} className="h-4 w-4 accent-gold" />
          {label}
        </label>
      ))}
    </div>
  )

  const check = (checked: boolean, onChange: (v: boolean) => void, label: string, help?: string) => (
    <label className="flex items-start gap-2 text-sm text-foreground">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 accent-gold" />
      <span>
        {label}
        {help ? <span className="block text-xs text-muted">{help}</span> : null}
      </span>
    </label>
  )

  const section = (title: string, children: React.ReactNode, help?: string) => (
    <section className="space-y-3 rounded-xl border border-border bg-card p-5">
      <div>
        <h2 className="text-base font-semibold text-foreground">{title}</h2>
        {help ? <p className="mt-1 text-xs text-muted">{help}</p> : null}
      </div>
      {children}
    </section>
  )

  return (
    <div className="space-y-6">
      <Link href="/settings" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
        <ArrowLeft size={14} weight="bold" /> {t.settingsHub.title}
      </Link>
      <div>
        <h1 className="font-display text-2xl font-bold text-navy">{p.title}</h1>
        <p className="mt-1 text-sm text-text-secondary">{p.subtitle}</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          {section(
            p.fromSol.title,
            <dl className="space-y-1 text-sm">
              <Fact label={p.fromSol.name} value={f.name} />
              <Fact label={p.fromSol.address} value={[f.address, f.city, f.state, f.zip].filter(Boolean).join(', ') || '—'} />
              <Fact label={p.fromSol.phone} value={f.phone ?? '—'} />
              <Fact label={p.fromSol.email} value={f.email ?? '—'} />
              <Fact label={p.fromSol.hours} value={f.hours ? p.fromSol.hoursSet : p.fromSol.hoursMissing} />
            </dl>,
            p.fromSol.help,
          )}

          {section(
            p.services.title,
            <>
              {text('otherServices', p.services.other, { area: true, help: p.services.otherHelp })}
              {text('website', p.services.website)}
              {text('holidayHours', p.services.holidayHours, { area: true, help: p.services.holidayHelp })}
            </>,
          )}

          {section(
            p.greeting.title,
            <>
              {radio('language', [
                ['both', p.greeting.both],
                ['en', p.greeting.en],
                ['es', p.greeting.es],
              ])}
              {text('otherLanguage', p.greeting.otherLanguage)}
              {text('greeting', p.greeting.greeting, { placeholder: p.greeting.placeholder.replace('{store}', f.name), help: p.greeting.greetingHelp })}
            </>,
          )}

          {section(
            p.calls.title,
            <>
              {text('callbackWhen', p.calls.callbackWhen, { placeholder: p.calls.callbackPlaceholder, help: p.calls.callbackHelp })}
              <div className="space-y-1">
                <p className={LABEL}>{p.calls.ownerByName}</p>
                {radio('ownerByName', [
                  ['message', p.calls.ownerMessage],
                  ['transfer', p.calls.ownerTransfer],
                ])}
              </div>
              <p className="text-xs text-muted">{p.calls.transferNote}</p>
            </>,
            p.calls.help,
          )}

          {section(
            p.prices.title,
            <>
              {radio('pricePolicy', [
                ['never', p.prices.never],
                ['listed', p.prices.listed],
              ])}
              {draft.pricePolicy === 'listed' ? text('priceText', p.prices.priceText, { area: true, help: p.prices.priceHelp }) : null}
              {errors.priceText && draft.pricePolicy !== 'listed' ? <p className="text-xs text-danger">{errors.priceText}</p> : null}
            </>,
          )}

          {f.hasRepair || f.hasRetail
            ? section(
                p.lookups.title,
                <div className="space-y-2">
                  {f.hasRepair ? check(draft.lookups.repairs, (v) => setLookup('repairs', v), p.lookups.repairs, p.lookups.repairsHelp) : null}
                  {f.hasRepair && draft.lookups.repairs
                    ? check(draft.lookups.repairBalance, (v) => setLookup('repairBalance', v), p.lookups.repairBalance, p.lookups.repairBalanceHelp)
                    : null}
                  {f.hasRetail ? check(draft.lookups.layaways, (v) => setLookup('layaways', v), p.lookups.layaways, p.lookups.layawaysHelp) : null}
                  {check(draft.lookups.callerItems, (v) => setLookup('callerItems', v), p.lookups.callerItems, p.lookups.callerItemsHelp)}
                  {f.hasPawn ? <p className="rounded-md border border-border bg-background p-2 text-xs text-muted">{p.lookups.pawnNever}</p> : null}
                </div>,
                p.lookups.help,
              )
            : null}

          {section(
            p.visit.title,
            <>
              {f.hasPawn ? (
                <div className="space-y-2">
                  <p className={LABEL}>{p.visit.ids}</p>
                  <div className="flex flex-wrap gap-x-5 gap-y-2">
                    {ID_KINDS.map((k) => (
                      <label key={k} className="flex items-center gap-2 text-sm text-foreground">
                        <input
                          type="checkbox"
                          checked={draft.ids.includes(k)}
                          onChange={(e) => set({ ids: e.target.checked ? ID_KINDS.filter((x) => x === k || draft.ids.includes(x)) : draft.ids.filter((x) => x !== k) })}
                          className="h-4 w-4 accent-gold"
                        />
                        {p.visit.idKinds[k]}
                      </label>
                    ))}
                  </div>
                  {errors.ids ? <p className="text-xs text-danger">{errors.ids}</p> : null}
                  {text('otherId', p.visit.otherId)}
                </div>
              ) : null}
              {f.hasRepair ? (
                <div className="space-y-1">
                  <p className={LABEL}>{p.visit.repairs}</p>
                  {radio('repairsBy', [
                    ['walk_in', p.visit.walkIn],
                    ['appointment', p.visit.appointment],
                  ])}
                </div>
              ) : null}
              {text('payments', p.visit.payments, { placeholder: p.visit.paymentsPlaceholder })}
              {text('visitNotes', p.visit.notes, { area: true, help: p.visit.notesHelp })}
            </>,
          )}

          {section(
            p.extra.title,
            <>
              {text('extraFacts', p.extra.facts, { area: true, help: p.extra.factsHelp })}
              {text('neverSay', p.extra.never, { area: true, help: p.extra.neverHelp })}
            </>,
          )}

          <div className="sticky bottom-0 flex flex-wrap items-center gap-3 border-t border-border bg-background py-3">
            <button type="button" onClick={save} disabled={pending} className={`${PRIMARY_BTN} h-11`}>
              {p.save}
            </button>
            {msg ? <span role="status" className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</span> : null}
            {view.updatedAt ? <span className="text-xs text-muted">{p.lastSaved.replace('{when}', new Date(view.updatedAt).toLocaleString())}</span> : null}
          </div>
        </div>

        <div className="space-y-2 lg:sticky lg:top-4 lg:self-start">
          <h2 className="text-base font-semibold text-foreground">{p.preview.title}</h2>
          <p className="text-xs text-muted">{p.preview.help}</p>
          {view.updatedAt && (!view.pushedAt || view.pushedAt < view.updatedAt) ? (
            <p className="rounded-md border border-warning/40 bg-warning/10 p-2 text-xs text-foreground">{p.preview.notLive}</p>
          ) : null}
          <pre className="max-h-[75vh] overflow-auto whitespace-pre-wrap rounded-xl border border-border bg-card p-4 font-mono text-xs text-foreground">{script}</pre>
        </div>
      </div>
    </div>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right text-foreground">{value}</dd>
    </div>
  )
}
