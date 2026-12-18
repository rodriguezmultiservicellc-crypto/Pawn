'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ChatCircleText } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import {
  BUSINESS_TYPES,
  COMPANY_TYPES,
  INDUSTRIES,
  JOB_POSITIONS,
  USE_CASES,
  defaultDescription,
  defaultMessageFlow,
} from '@/lib/twilio/onboarding'
import type { TextingView } from '@/lib/twilio/onboarding-server'
import type { NumberLookupResult } from '@/lib/twilio/onboarding-server'
import {
  adoptTextingProfileAction,
  cancelTextingAction,
  lookupTextingNumberAction,
  runTextingStepAction,
  saveTextingDraftAction,
  submitTextingAction,
  switchTextingSendingAction,
  runMarketingStepAction,
  resubmitMarketingAction,
  submitMarketingAction,
} from '@/app/(admin)/admin/tenants/[id]/texting-actions'

/**
 * Admin → Tenants → a store → Texting (patches/0301): "Set up texting" — the
 * review form, then one Twilio step per server call with the progress shown.
 * Superadmin only (the page and every action check it).
 */

type RepDraft = { firstName: string; lastName: string; title: string; jobPosition: string; email: string; phone: string }
type Draft = {
  storeName: string
  legalName: string
  ein: string
  businessType: string
  industry: string
  companyType: string
  street: string
  street2: string
  city: string
  state: string
  zip: string
  website: string
  rep: RepDraft
  rep2: RepDraft
  notifyEmail: string
  useCase: string
  description: string
  messageFlow: string
  samples: string[]
  privacyPolicyUrl: string
  termsUrl: string
  number: { mode: 'buy' | 'existing'; areaCode: string; phone: string; ackKey: string }
}

const inputCls =
  'w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground outline-none transition-colors focus:border-blue'
const cardCls = 'rounded-xl border border-border bg-card p-5'

function s(v: unknown, d = ''): string {
  return typeof v === 'string' ? v : d
}

function repFrom(v: unknown): RepDraft {
  const r = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  return {
    firstName: s(r.firstName), lastName: s(r.lastName), title: s(r.title),
    jobPosition: s(r.jobPosition), email: s(r.email), phone: s(r.phone),
  }
}

function initialDraft(view: TextingView): Draft {
  const p = view.prefill
  const r = (view.row?.review ?? {}) as Record<string, unknown>
  const storeName = s(r.storeName, p?.storeName ?? '')
  const savedSamples = Array.isArray(r.samples) ? (r.samples as unknown[]).map((x) => s(x)) : null
  const samples = (savedSamples ?? p?.samples ?? []).slice(0, 5)
  while (samples.length < 3) samples.push('')
  const n = (r.number && typeof r.number === 'object' ? r.number : {}) as Record<string, unknown>
  return {
    storeName,
    legalName: s(r.legalName, p?.legalName ?? ''),
    ein: s(r.ein, p?.ein ?? ''),
    businessType: s(r.businessType, p?.businessType ?? ''),
    industry: s(r.industry, 'JEWELRY'),
    companyType: s(r.companyType, 'private'),
    street: s(r.street, p?.street ?? ''),
    street2: s(r.street2, p?.street2 ?? ''),
    city: s(r.city, p?.city ?? ''),
    state: s(r.state, p?.state ?? ''),
    zip: s(r.zip, p?.zip ?? ''),
    website: s(r.website, p?.website ?? ''),
    // The representative is TYPED by the superadmin — never filled from a profile.
    rep: repFrom(r.rep),
    rep2: repFrom(r.rep2),
    notifyEmail: s(r.notifyEmail, p?.notifyEmail ?? ''),
    useCase: s(r.useCase, 'ACCOUNT_NOTIFICATION'),
    description: s(r.description, storeName ? defaultDescription(storeName) : ''),
    messageFlow: s(r.messageFlow, storeName ? defaultMessageFlow(storeName) : ''),
    samples,
    privacyPolicyUrl: s(r.privacyPolicyUrl),
    termsUrl: s(r.termsUrl),
    number: {
      mode: n.mode === 'existing' ? 'existing' : 'buy',
      areaCode: s(n.areaCode, p?.areaCode ?? ''),
      phone: s(n.phone),
      ackKey: '',
    },
  }
}

/** The form as sent: blank sample boxes dropped. */
function payload(d: Draft) {
  return { ...d, samples: d.samples.filter((x) => x.trim()) }
}

export function TextingSetupPanel({ tenantId, view }: { tenantId: string; view: TextingView }) {
  const { t } = useI18n()
  const tx = t.admin.tenants.page.texting
  const router = useRouter()
  const row = view.row
  const status = row?.status ?? null
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<Draft>(() => initialDraft(view))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null)
  const [progress, setProgress] = useState<string | null>(null)
  const [lookup, setLookup] = useState<NumberLookupResult | null>(null)
  const [adoptSid, setAdoptSid] = useState('')
  const [busy, start] = useTransition()

  const errText = (code: string | undefined) => (code ? ((tx.fieldErrors as Record<string, string>)[code] ?? code) : null)
  const topErr = (code: string) => (tx.errors as Record<string, string>)[code] ?? code
  const stepName = (k: string | null) => (k ? ((tx.steps as Record<string, string>)[k] ?? k) : '')

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }))
  const setRep = (which: 'rep' | 'rep2', k: keyof RepDraft, v: string) => setDraft((d) => ({ ...d, [which]: { ...d[which], [k]: v } }))
  const setNumber = (patch: Partial<Draft['number']>) => setDraft((d) => ({ ...d, number: { ...d.number, ...patch } }))

  const canEdit = !row || status === 'draft' || status === 'cancelled'
  const canCancel = !!row && status !== 'cancelled' && !row.subaccount_sid && row.steps_done.length === 0
  const canContinue = !!row && (status === 'running' || status === 'failed' || status === 'waiting_review')

  async function runSteps() {
    // One step per server call; stop on a wait, a failure or a gate that passed.
    for (let i = 0; i < 40; i++) {
      setProgress(tx.runningStep.replace('{step}', stepName(null)))
      const res = await runTextingStepAction(tenantId)
      if (res.step) setProgress(tx.runningStep.replace('{step}', stepName(res.step)))
      if (!res.ok) {
        setMsg({ text: res.error ? `${tx.stoppedAt.replace('{step}', stepName(res.step))} ${topErr(res.error)}` : tx.errors.failed, bad: true })
        break
      }
      if (!res.more) break
    }
    setProgress(null)
    router.refresh()
  }

  function saveDraft() {
    setMsg(null)
    start(async () => {
      const res = await saveTextingDraftAction(tenantId, payload(draft))
      setMsg(res.ok ? { text: tx.saved } : { text: topErr(res.error), bad: true })
      if (res.ok) router.refresh()
    })
  }

  function submit() {
    setMsg(null)
    setErrors({})
    start(async () => {
      const res = await submitTextingAction(tenantId, payload(draft))
      if (!res.ok) {
        setErrors(res.errors ?? {})
        setMsg({ text: topErr(res.error), bad: true })
        return
      }
      setEditing(false)
      await runSteps()
    })
  }

  function cont() {
    setMsg(null)
    start(runSteps)
  }

  function adopt() {
    setMsg(null)
    start(async () => {
      const res = await adoptTextingProfileAction(tenantId, adoptSid)
      if (!res.ok) {
        setMsg({ text: (tx.adopt.errors as Record<string, string>)[res.error] ?? tx.errors.failed, bad: true })
        return
      }
      setAdoptSid('')
      setMsg({ text: tx.adopt.done.replace('{status}', res.status) })
      router.refresh()
    })
  }

  function cancel() {
    if (!window.confirm(tx.cancelConfirm)) return
    setMsg(null)
    start(async () => {
      const res = await cancelTextingAction(tenantId)
      if (!res.ok) setMsg({ text: topErr(res.error), bad: true })
      else router.refresh()
    })
  }

  function doLookup() {
    setLookup(null)
    setNumber({ ackKey: '' })
    start(async () => {
      setLookup(await lookupTextingNumberAction(tenantId, draft.number.phone))
    })
  }

  const field = (key: string, label: string, el: React.ReactNode, hint?: string) => (
    <label className="block space-y-1">
      <span className="text-xs font-semibold text-foreground">{label}</span>
      {el}
      {hint ? <span className="block text-xs text-muted">{hint}</span> : null}
      {errors[key] ? <span className="block text-xs text-danger">{errText(errors[key])}</span> : null}
    </label>
  )
  const text = (key: keyof Draft & string, label: string, hint?: string) =>
    field(key, label, <input value={draft[key] as string} onChange={(e) => set(key, e.target.value as never)} className={inputCls} />, hint)
  const select = (key: keyof Draft & string, label: string, options: readonly string[], labels?: Record<string, string>) =>
    field(
      key,
      label,
      <select value={draft[key] as string} onChange={(e) => set(key, e.target.value as never)} className={inputCls}>
        <option value="">—</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {labels?.[o] ?? o}
          </option>
        ))}
      </select>,
    )
  const repFields = (which: 'rep' | 'rep2') => (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {(['firstName', 'lastName', 'title', 'email', 'phone'] as const).map((k) =>
        field(`${which}.${k}`, tx.fields[k], <input value={draft[which][k]} onChange={(e) => setRep(which, k, e.target.value)} className={inputCls} />),
      )}
      {field(
        `${which}.jobPosition`,
        tx.fields.jobPosition,
        <select value={draft[which].jobPosition} onChange={(e) => setRep(which, 'jobPosition', e.target.value)} className={inputCls}>
          <option value="">—</option>
          {JOB_POSITIONS.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>,
      )}
    </div>
  )

  const lookupOk = lookup && lookup.ok ? lookup : null
  const needsAck = !!lookupOk && lookupOk.lookup.found && lookupOk.attachments.length > 0

  return (
    <div className={cardCls}>
      <h2 className="mb-1 flex items-center gap-2 font-semibold text-navy">
        <ChatCircleText size={18} className="text-muted" /> {tx.title}
      </h2>
      <p className="mb-4 text-sm text-text-secondary">{tx.intro}</p>

      {!view.platformReady ? <Notice bad text={tx.platformMissing} /> : null}
      {view.primary.state === 'missing' ? <Notice bad text={tx.primary.missing} /> : null}
      {view.primary.state === 'error' ? <Notice bad text={tx.primary.error.replace('{detail}', view.primary.detail)} /> : null}
      {view.primary.state === 'ok' && !view.primary.approved ? <Notice bad text={tx.primary.notApproved.replace('{status}', view.primary.status || '—')} /> : null}

      <dl className="mb-4 grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
        <Line label={tx.statusLabel} value={status ? (tx.status as Record<string, string>)[status] : tx.status.none} />
        {view.primary.state === 'ok' && view.primary.approved ? <Line label={tx.primary.label} value={tx.primary.approved} /> : null}
        {row?.brand_status ? <Line label={tx.brandStatus} value={row.brand_status} /> : null}
        {row?.campaign_status ? <Line label={tx.campaignStatus} value={row.campaign_status} /> : null}
        {row?.phone_number ? <Line label={tx.number} value={row.phone_number} mono /> : null}
        {row?.subaccount_sid ? <Line label={tx.subaccount} value={row.subaccount_sid} mono /> : null}
      </dl>

      {view.groups.length > 0 ? (
        <ol className="mb-4 space-y-1.5">
          {view.groups.map((g) => {
            const st = g.state
            return (
              <li key={g.key} className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm">
                <span className="text-foreground">{(tx.groups as Record<string, string>)[g.key]}</span>
                <span className={`text-xs font-semibold ${st === 'done' ? 'text-success' : st === 'current' ? 'text-warning' : 'text-muted'}`}>
                  {tx.groupState[st]}
                </span>
              </li>
            )
          })}
        </ol>
      ) : null}

      {status === 'waiting_review' ? (
        <Notice text={view.next === 'profile_review' ? tx.waitingProfile : view.next === 'brand_review' ? tx.waitingBrand : tx.waitingCampaign} />
      ) : null}
      {status === 'running' && view.next === 'messaging_service' && !progress ? <Notice text={tx.brandApproved} /> : null}
      {status === 'approved' && !row?.sending_switched_at ? <Notice text={tx.approved.replace('{number}', row?.phone_number ?? '—')} /> : null}
      {status === 'approved' && row ? <SendingSwitch tenantId={tenantId} row={row} /> : null}
      {status === 'approved' && row ? <MarketingRegistration tenantId={tenantId} view={view} /> : null}
      {/* The saved error — not when the run just reported the same stop above / below. */}
      {row?.last_error && status === 'failed' && !msg?.bad ? (
        <Notice bad text={`${tx.lastError} (${stepName(row.current_step)}): ${row.last_error}`} />
      ) : null}
      {row?.number_previous ? <PreviousNumber prev={row.number_previous} /> : null}
      {progress ? <Notice text={progress} /> : null}
      {msg ? <Notice bad={msg.bad} text={msg.text} /> : null}

      {!editing && view.canAdopt ? (
        <div className="mb-3 rounded-xl border border-border bg-background p-3">
          <p className="text-sm font-semibold text-foreground">{tx.adopt.title}</p>
          <p className="mt-1 text-xs text-muted">{tx.adopt.help}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <input
              value={adoptSid}
              onChange={(e) => setAdoptSid(e.target.value.trim())}
              placeholder="BU…"
              maxLength={40}
              className="min-w-0 flex-1 rounded-xl border border-border bg-card px-3 py-2 font-mono text-sm"
              aria-label={tx.adopt.title}
            />
            <button
              type="button"
              onClick={adopt}
              disabled={busy || !adoptSid}
              className="rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-background disabled:opacity-50"
            >
              {tx.adopt.use}
            </button>
          </div>
        </div>
      ) : null}

      {!editing ? (
        <div className="flex flex-wrap gap-2">
          {canEdit ? (
            <button type="button" onClick={() => setEditing(true)} disabled={busy} className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50">
              {row ? tx.edit : tx.start}
            </button>
          ) : null}
          {canContinue ? (
            <button type="button" onClick={cont} disabled={busy} className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50">
              {busy ? tx.continuing : tx.continue}
            </button>
          ) : null}
          {canCancel ? (
            <button type="button" onClick={cancel} disabled={busy} className="rounded-xl border border-danger/30 bg-danger/5 px-4 py-2 text-sm font-semibold text-danger hover:bg-danger/10 disabled:opacity-50">
              {tx.cancel}
            </button>
          ) : null}
        </div>
      ) : (
        <div className="space-y-6">
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-navy">{tx.sections.business}</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {text('storeName', tx.fields.storeName, tx.hints.storeName)}
              {text('legalName', tx.fields.legalName, tx.hints.legalName)}
              {text('ein', tx.fields.ein, tx.hints.ein)}
              {select('businessType', tx.fields.businessType, BUSINESS_TYPES)}
              {select('industry', tx.fields.industry, INDUSTRIES)}
              {select('companyType', tx.fields.companyType, COMPANY_TYPES)}
              {text('website', tx.fields.website, tx.hints.website)}
              {text('notifyEmail', tx.fields.notifyEmail, tx.hints.notifyEmail)}
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-navy">{tx.sections.address}</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {text('street', tx.fields.street)}
              {text('street2', tx.fields.street2)}
              {text('city', tx.fields.city)}
              {text('state', tx.fields.state)}
              {text('zip', tx.fields.zip)}
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-navy">{tx.sections.rep}</h3>
            <p className="text-xs text-muted">{tx.hints.rep}</p>
            {repFields('rep')}
            <h3 className="pt-2 text-sm font-semibold text-navy">{tx.sections.rep2}</h3>
            <p className="text-xs text-muted">{tx.hints.rep2}</p>
            {repFields('rep2')}
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-navy">{tx.sections.campaign}</h3>
            {select('useCase', tx.fields.useCase, USE_CASES)}
            {field('description', tx.fields.description, <textarea rows={3} value={draft.description} onChange={(e) => set('description', e.target.value)} className={inputCls} />, tx.hints.description)}
            {field('messageFlow', tx.fields.messageFlow, <textarea rows={4} value={draft.messageFlow} onChange={(e) => set('messageFlow', e.target.value)} className={inputCls} />, tx.hints.messageFlow)}
            <div className="space-y-2">
              <span className="text-xs font-semibold text-foreground">{tx.fields.samples}</span>
              <span className="block text-xs text-muted">{tx.hints.samples}</span>
              {draft.samples.map((v, i) => (
                <div key={i}>
                  <textarea
                    rows={2}
                    value={v}
                    onChange={(e) => set('samples', draft.samples.map((x, j) => (j === i ? e.target.value : x)))}
                    className={inputCls}
                  />
                  {errors[`samples.${i}`] ? <span className="block text-xs text-danger">{errText(errors[`samples.${i}`])}</span> : null}
                </div>
              ))}
              {draft.samples.length < 5 ? (
                <button type="button" onClick={() => set('samples', [...draft.samples, ''])} className="text-xs font-semibold text-blue hover:underline">
                  {tx.addSample}
                </button>
              ) : null}
              {errors.samples ? <span className="block text-xs text-danger">{errText(errors.samples)}</span> : null}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {text('privacyPolicyUrl', tx.fields.privacyPolicyUrl, tx.hints.privacyPolicyUrl)}
              {text('termsUrl', tx.fields.termsUrl)}
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-navy">{tx.sections.number}</h3>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input type="radio" checked={draft.number.mode === 'buy'} onChange={() => setNumber({ mode: 'buy', ackKey: '' })} />
                {tx.numberBuy}
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" checked={draft.number.mode === 'existing'} onChange={() => setNumber({ mode: 'existing', ackKey: '' })} />
                {tx.numberExisting}
              </label>
            </div>
            {errors['number.mode'] ? <span className="block text-xs text-danger">{errText(errors['number.mode'])}</span> : null}
            {draft.number.mode === 'buy' ? (
              field('number.areaCode', tx.fields.areaCode, <input value={draft.number.areaCode} onChange={(e) => setNumber({ areaCode: e.target.value })} className={inputCls} />)
            ) : (
              <div className="space-y-2">
                {field(
                  'number.phone',
                  tx.fields.existingPhone,
                  <div className="flex gap-2">
                    <input
                      value={draft.number.phone}
                      placeholder="+16562320020"
                      onChange={(e) => {
                        setNumber({ phone: e.target.value, ackKey: '' })
                        setLookup(null)
                      }}
                      className={inputCls}
                    />
                    <button type="button" onClick={doLookup} disabled={busy || !draft.number.phone.trim()} className="whitespace-nowrap rounded-xl border border-border bg-card px-3 py-2 text-sm font-semibold text-foreground hover:bg-background disabled:opacity-50">
                      {tx.lookUp}
                    </button>
                  </div>,
                  tx.hints.existingPhone,
                )}
                {lookup && !lookup.ok ? <Notice bad text={`${topErr(`lookup_${lookup.error}`)}${lookup.detail ? ` — ${lookup.detail}` : ''}`} /> : null}
                {lookupOk && !lookupOk.lookup.found ? <Notice bad text={tx.lookupNotFound} /> : null}
                {lookupOk && lookupOk.lookup.found ? (
                  <div className="rounded-lg border border-border bg-background/50 p-3 text-sm">
                    <div className="font-semibold text-navy">
                      {tx.lookupFound.replace('{sid}', lookupOk.lookup.sid ?? '').replace('{account}', lookupOk.lookup.accountSid ?? '—')}
                    </div>
                    {lookupOk.lookup.friendlyName ? <div className="text-xs text-muted">{lookupOk.lookup.friendlyName}</div> : null}
                    {lookupOk.attachments.length === 0 ? (
                      <div className="mt-1 text-xs text-success">{tx.lookupFree}</div>
                    ) : (
                      <>
                        <div className="mt-1 text-xs font-semibold text-warning">{tx.lookupAttached}</div>
                        <ul className="list-disc pl-5 text-xs text-foreground">
                          {lookupOk.attachments.map((a) => (
                            <li key={a}>{a}</li>
                          ))}
                        </ul>
                      </>
                    )}
                  </div>
                ) : null}
                {needsAck ? (
                  <label className="flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={draft.number.ackKey === lookupOk.key}
                      onChange={(e) => setNumber({ ackKey: e.target.checked ? lookupOk.key : '' })}
                    />
                    <span>{tx.ack.replace('{what}', lookupOk.attachments.join('; '))}</span>
                  </label>
                ) : null}
                {errors['number.ack'] ? <span className="block text-xs text-danger">{errText(errors['number.ack'])}</span> : null}
              </div>
            )}
          </section>

          <div className="flex flex-wrap gap-2 border-t border-border pt-4">
            <button type="button" onClick={saveDraft} disabled={busy} className="rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-background disabled:opacity-50">
              {tx.saveDraft}
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={busy || (draft.number.mode === 'existing' && (!lookupOk || !lookupOk.lookup.found || (needsAck && draft.number.ackKey !== lookupOk.key)))}
              className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
            >
              {busy ? tx.submitting : tx.submit}
            </button>
            <button type="button" onClick={() => setEditing(false)} disabled={busy} className="rounded-xl px-4 py-2 text-sm text-muted hover:text-foreground">
              {tx.close}
            </button>
          </div>
          <p className="text-xs text-muted">{tx.submitNote}</p>
        </div>
      )}
    </div>
  )
}

function Notice({ text, bad }: { text: string; bad?: boolean }) {
  return (
    <div className={`mb-3 rounded-xl border px-3 py-2 text-sm ${bad ? 'border-danger/30 bg-danger/5 text-danger' : 'border-info/30 bg-info/5 text-foreground'}`}>
      {text}
    </div>
  )
}

function Line({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-muted">{label}</dt>
      <dd className={`truncate text-navy ${mono ? 'font-mono text-xs' : 'font-semibold'}`}>{value}</dd>
    </div>
  )
}

/** What the number served before Sol moved it (number_previous), in words. */
function PreviousNumber({ prev }: { prev: unknown }) {
  const { t } = useI18n()
  const p = t.admin.tenants.page.texting.previousNumber
  const o = (prev && typeof prev === 'object' ? prev : {}) as Record<string, unknown>
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null)
  const host = (v: unknown) => {
    const u = text(v)
    if (!u) return null
    try {
      return new URL(u).host
    } catch {
      return u.slice(0, 80)
    }
  }
  const ms = o.messaging_service && typeof o.messaging_service === 'object' ? (o.messaging_service as Record<string, unknown>) : null
  const app = text(o.sms_application_sid) ?? text(o.voice_application_sid)
  const rows: Array<[string, string]> = [
    [p.account, text(o.account_sid) ?? '—'],
    [p.texts, host(o.sms_url) ?? p.nowhere],
    [p.calls, host(o.voice_url) ?? p.nowhere],
    [p.service, text(ms?.name) ?? text(ms?.sid) ?? p.none],
    ...(app ? ([[p.app, app]] as Array<[string, string]>) : []),
    ...(text(o.trunk_sid) ? ([[p.trunk, text(o.trunk_sid)!]] as Array<[string, string]>) : []),
  ]
  return (
    <div className="mb-3 rounded-xl border border-border bg-background p-3 text-xs text-muted">
      <p className="font-semibold text-foreground">{p.title.replace('{phone}', text(o.phone) ?? '—')}</p>
      <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt>{k}</dt>
            <dd className="break-all font-mono text-foreground">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

/**
 * Approved → "Switch sending to <number>" (patches/0307): the store's texts go
 * out from its own subaccount + registered number. Once; the server checks the
 * number at Twilio before anything is written.
 */
function SendingSwitch({ tenantId, row }: { tenantId: string; row: NonNullable<TextingView['row']> }) {
  const { t } = useI18n()
  const sw = t.admin.tenants.page.texting.sendingSwitch
  const router = useRouter()
  const [busy, start] = useTransition()
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null)
  const number = row.phone_number ?? '—'
  const prev = (row.sending_previous ?? null) as { account_sid?: string | null; sms_from?: string | null; phone_number?: string | null } | null

  if (row.sending_switched_at) {
    return (
      <div className="mb-3 rounded-lg border border-success/40 bg-success/5 px-3 py-2 text-sm text-foreground">
        <p>{sw.switched.replace('{number}', number).replace('{date}', row.sending_switched_at.slice(0, 10))}</p>
        {prev ? (
          <p className="mt-1 font-mono text-xs text-muted">
            {sw.before.replace('{account}', prev.account_sid ?? '—').replace('{from}', prev.sms_from ?? prev.phone_number ?? '—')}
          </p>
        ) : null}
      </div>
    )
  }

  function go() {
    if (!window.confirm(sw.confirm.replace('{number}', number))) return
    setMsg({ text: sw.working })
    start(async () => {
      const r = await switchTextingSendingAction(tenantId)
      if (r.ok) {
        setMsg({ text: sw.done.replace('{number}', r.number) })
        router.refresh()
      } else {
        setMsg({ text: (sw.errors as Record<string, string>)[r.error] ?? sw.errors.failed, bad: true })
      }
    })
  }

  return (
    <div className="mb-3 space-y-2 rounded-lg border border-gold/40 bg-gold/5 px-3 py-3 text-sm">
      <p className="font-semibold text-foreground">{sw.title.replace('{number}', number)}</p>
      <p className="text-text-secondary">{sw.help.replace(/\{number\}/g, number).replace('{current}', sw.current)}</p>
      <button
        type="button"
        onClick={go}
        disabled={busy}
        className="inline-flex min-h-10 items-center rounded-xl bg-gold px-4 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:translate-y-0 disabled:opacity-60 disabled:shadow-none"
      >
        {sw.button.replace('{number}', number)}
      </button>
      {msg ? <p role="status" className={msg.bad ? 'text-danger' : 'text-foreground'}>{msg.text}</p> : null}
    </div>
  )
}

/**
 * The store's MARKETING registration for text campaigns (patches/0310): a
 * second Messaging Service + a MARKETING campaign + a new number, run one
 * step per call like the setup above. Shown once sending is switched.
 */
function MarketingRegistration({ tenantId, view }: { tenantId: string; view: TextingView }) {
  const { t } = useI18n()
  const mk = t.admin.tenants.page.texting.marketing
  const router = useRouter()
  const [busy, start] = useTransition()
  const row = view.row
  const resubmit = view.marketing.resubmit
  const prefill = resubmit ?? view.marketing.prefill
  const [draft, setDraft] = useState({
    areaCode: prefill?.areaCode ?? '',
    description: prefill?.description ?? '',
    messageFlow: prefill?.messageFlow ?? '',
    samples: prefill?.samples ?? ['', ''],
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null)

  if (!row || row.status !== 'approved' || !row.sending_switched_at) {
    return (
      <div className={`${cardCls} mt-4`}>
        <h3 className="font-semibold text-foreground">{mk.title}</h3>
        <p className="mt-1 text-sm text-muted">{mk.notYet}</p>
      </div>
    )
  }

  const errText = (e: string) => (mk.errors as Record<string, string>)[e] ?? mk.errors.failed
  const fieldErr = (code: string | undefined) => (code ? ((mk.fieldErrors as Record<string, string>)[code] ?? code) : null)

  async function runSteps() {
    for (let i = 0; i < 10; i++) {
      setMsg({ text: mk.working })
      const r = await runMarketingStepAction(tenantId)
      if (!r.ok) {
        setMsg(r.error && r.error !== 'not_running' ? { text: r.error in mk.errors ? errText(r.error) : r.error, bad: true } : null)
        break
      }
      if (!r.more) {
        setMsg(null)
        break
      }
    }
    router.refresh()
  }

  function submit() {
    if (!window.confirm(resubmit ? mk.resubmitConfirm : mk.confirm)) return
    setErrors({})
    setMsg(null)
    start(async () => {
      const r = resubmit && row?.marketing_campaign_sid ? await resubmitMarketingAction(tenantId, row.marketing_campaign_sid, draft) : await submitMarketingAction(tenantId, draft)
      if (!r.ok) {
        setErrors(r.errors ?? {})
        setMsg({ text: 'detail' in r && r.detail ? `${errText(r.error)} ${r.detail}` : errText(r.error), bad: true })
        return
      }
      await runSteps()
    })
  }

  const submitted = !!row.marketing_submitted_at
  const field = (k: 'areaCode' | 'description' | 'messageFlow', label: string, area?: boolean) => (
    <label className="block text-sm">
      <span className="mb-1 block font-semibold text-foreground">{label}</span>
      {area ? (
        <textarea value={draft[k]} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} rows={4} className={inputCls} />
      ) : (
        <input value={draft[k]} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} maxLength={3} className={`${inputCls} w-24`} />
      )}
      {errors[k] ? <span className="mt-1 block text-xs text-danger">{fieldErr(errors[k])}</span> : null}
    </label>
  )

  return (
    <div className={`${cardCls} mt-4 space-y-3`}>
      <h3 className="font-semibold text-foreground">{mk.title}</h3>
      <p className="text-sm text-text-secondary">{mk.help}</p>
      {submitted ? (
        <>
          <dl className="space-y-1 text-sm">
            <Line label={t.textCampaigns.cols.status} value={mk.status[row.marketing_status]} />
            <Line label={mk.number} value={row.marketing_number ?? '—'} mono />
            <Line label={mk.campaign} value={row.marketing_campaign_status ?? '—'} mono />
          </dl>
          {row.marketing_last_error && row.marketing_status === 'failed' ? <Notice bad text={`${mk.lastError}: ${row.marketing_last_error}`} /> : null}
          {view.marketing.rejectedBefore > 0 ? <p className="text-xs text-muted">{mk.rejectedBefore.replace('{n}', String(view.marketing.rejectedBefore))}</p> : null}
          {row.marketing_status !== 'approved' && !resubmit ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => start(runSteps)}
              className="inline-flex min-h-10 items-center rounded-xl bg-gold px-4 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-60"
            >
              {mk.continue}
            </button>
          ) : null}
        </>
      ) : null}
      {!submitted || resubmit ? (
        <div className="space-y-3">
          {resubmit ? <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm text-foreground">{mk.resubmitHelp}</p> : null}
          {resubmit ? null : field('areaCode', mk.areaCode)}
          {field('description', mk.description, true)}
          {field('messageFlow', mk.messageFlow, true)}
          <div className="space-y-2">
            <p className="text-sm font-semibold text-foreground">{mk.samples}</p>
            {errors.samples ? <p className="text-xs text-danger">{fieldErr(errors.samples)}</p> : null}
            {draft.samples.map((s, i) => (
              <div key={i}>
                <textarea
                  value={s}
                  onChange={(e) => setDraft({ ...draft, samples: draft.samples.map((x, j) => (j === i ? e.target.value : x)) })}
                  rows={2}
                  className={inputCls}
                />
                {errors[`samples.${i}`] ? <span className="text-xs text-danger">{fieldErr(errors[`samples.${i}`])}</span> : null}
              </div>
            ))}
            {draft.samples.length < 5 ? (
              <button type="button" onClick={() => setDraft({ ...draft, samples: [...draft.samples, ''] })} className="text-sm font-semibold text-blue hover:underline">
                {mk.addSample}
              </button>
            ) : null}
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={submit}
            className="inline-flex min-h-10 items-center rounded-xl bg-gold px-4 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-60"
          >
            {resubmit ? mk.resubmit : mk.submit}
          </button>
        </div>
      ) : null}
      {msg ? <p role="status" className={`text-sm ${msg.bad ? 'text-danger' : 'text-foreground'}`}>{msg.text}</p> : null}
    </div>
  )
}
