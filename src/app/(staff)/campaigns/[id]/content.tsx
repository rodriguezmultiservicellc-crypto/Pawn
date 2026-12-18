'use client'

import { useEffect, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Pause, Play, Stop, Trash, Warning } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import type { AudienceSave, CampaignPageContext, CampaignRow, Quote, RecipientLine } from '@/lib/campaigns/server'
import type { CampaignTemplate } from '@/lib/campaigns/templates'
import { DEFAULT_FILTER, SEND_FROM_HOUR, SEND_UNTIL_HOUR, campaignText, moneyText, rateText, type AudienceFilter } from '@/lib/campaigns/model'
import { FOCUS, INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { buildAudienceAction, controlCampaignAction, deleteCampaignAction, leaveOutAction, startCampaignAction } from '../actions'
import { CampaignStatusBadge } from '../status-badge'
import { WordsEditor } from '../words-editor'

type Props = {
  campaign: CampaignRow
  context: CampaignPageContext
  quote: Quote | null
  recipients: RecipientLine[] | null
  canBuyCredit: boolean
  /** The store's campaign templates (drafts only; patches/0316). */
  ownTemplates: CampaignTemplate[] | null
  /** Sol is holding campaign texts (the Twilio balance guard); started campaigns only. */
  heldBySol: boolean
}

export default function CampaignContent({ campaign, context, quote, recipients, canBuyCredit, ownTemplates, heldBySol }: Props) {
  const { t } = useI18n()
  const c = t.textCampaigns
  const router = useRouter()
  const draft = campaign.status === 'draft'
  const live = campaign.status === 'queued' || campaign.status === 'sending'

  // A campaign going out: the counts refresh by themselves.
  useEffect(() => {
    if (!live) return
    const id = setInterval(() => router.refresh(), 20_000)
    return () => clearInterval(id)
  }, [live, router])

  return (
    <div className="max-w-5xl space-y-6">
      <Link href="/campaigns" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
        <ArrowLeft size={14} weight="bold" /> {c.title}
      </Link>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-2xl font-bold text-navy">{campaign.name}</h1>
          <CampaignStatusBadge status={campaign.status} paused={campaign.paused_reason} />
        </div>
        {draft ? <DeleteDraft id={campaign.id} /> : <Controls campaign={campaign} />}
      </header>

      {draft ? (
        <>
          <WordsEditor
            id={campaign.id}
            initial={{ name: campaign.name, bodyEn: campaign.body_en, bodyEs: campaign.body_es ?? '' }}
            storeName={context.storeName}
            rate={context.rate}
            ownTemplates={ownTemplates}
          />
          <AudienceSection campaign={campaign} context={context} />
          {campaign.audience_built_at ? <Recipients rows={recipients} draftId={campaign.id} /> : null}
          <SendSection campaign={campaign} quote={quote} canBuyCredit={canBuyCredit} />
        </>
      ) : (
        <>
          {heldBySol && (campaign.status === 'queued' || campaign.status === 'sending') ? (
            <p className="flex gap-2 rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm text-foreground">
              <Warning size={18} className="mt-0.5 shrink-0 text-warning" />
              {t.textCampaigns.heldBySol}
            </p>
          ) : null}
          <Progress campaign={campaign} />
          <SentWords campaign={campaign} storeName={context.storeName} />
          <Recipients rows={recipients} />
        </>
      )}
    </div>
  )
}

// ── Draft: who gets it ────────────────────────────────────────────────

function AudienceSection({ campaign, context }: { campaign: CampaignRow; context: CampaignPageContext }) {
  const { t } = useI18n()
  const c = t.textCampaigns
  const a = c.audience
  const router = useRouter()
  const [pending, start] = useTransition()
  const [f, setF] = useState<AudienceFilter>(campaign.audience_built_at ? campaign.audience : DEFAULT_FILTER)
  const [result, setResult] = useState<AudienceSave | null>(null)

  const build = () =>
    start(async () => {
      const r = await buildAudienceAction(campaign.id, f)
      setResult(r)
      if (r.ok) router.refresh()
    })

  const toggleExclude = (id: string) =>
    setF({ ...f, excludeCampaigns: f.excludeCampaigns.includes(id) ? f.excludeCampaigns.filter((x) => x !== id) : [...f.excludeCampaigns, id] })

  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5">
      <div>
        <h2 className="font-semibold text-foreground">{a.title}</h2>
        <p className="mt-1 text-sm text-muted">{a.help}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <label className="block">
          <span className={`mb-1 block ${LABEL}`}>{a.language}</span>
          <select value={f.language} onChange={(e) => setF({ ...f, language: e.target.value as AudienceFilter['language'] })} className={INPUT}>
            <option value="all">{a.languages.all}</option>
            <option value="en">{a.languages.en}</option>
            <option value="es">{a.languages.es}</option>
          </select>
        </label>
        <div className="block">
          <span className={`mb-1 block ${LABEL}`}>{a.lastPurchase}</span>
          <div className="flex gap-2">
            <select value={f.lastPurchase} onChange={(e) => setF({ ...f, lastPurchase: e.target.value as AudienceFilter['lastPurchase'] })} className={INPUT}>
              <option value="any">{a.purchase.any}</option>
              <option value="within">{a.purchase.within}</option>
              <option value="not_within">{a.purchase.not_within}</option>
            </select>
            {f.lastPurchase !== 'any' ? (
              <input
                type="number"
                min={1}
                max={3650}
                value={f.lastPurchaseDays}
                onChange={(e) => setF({ ...f, lastPurchaseDays: Number(e.target.value) || 1 })}
                aria-label={a.days}
                className={`${INPUT} w-24`}
              />
            ) : null}
          </div>
          {f.lastPurchase !== 'any' ? <span className="mt-1 block text-xs text-muted">{a.days}</span> : null}
        </div>
        <label className="block">
          <span className={`mb-1 block ${LABEL}`}>{a.birthday}</span>
          <select value={f.birthdayMonth ?? ''} onChange={(e) => setF({ ...f, birthdayMonth: e.target.value ? Number(e.target.value) : null })} className={INPUT}>
            <option value="">{a.anyMonth}</option>
            {a.months.map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ))}
          </select>
        </label>
        {context.staff ? (
          <label className="block">
            <span className={`mb-1 block ${LABEL}`}>{a.salesperson}</span>
            <select value={f.salesperson} onChange={(e) => setF({ ...f, salesperson: e.target.value })} className={INPUT}>
              <option value="any">{a.anyone}</option>
              <option value="none">{a.noSalesperson}</option>
              {context.staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input type="checkbox" checked={f.pawnCustomers} onChange={(e) => setF({ ...f, pawnCustomers: e.target.checked })} className={`h-4 w-4 accent-navy ${FOCUS}`} />
          {a.pawnCustomers}
        </label>
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input type="checkbox" checked={f.openLayaway} onChange={(e) => setF({ ...f, openLayaway: e.target.checked })} className={`h-4 w-4 accent-navy ${FOCUS}`} />
          {a.openLayaway}
        </label>
      </div>
      {context.earlier.length ? (
        <fieldset className="space-y-2">
          <legend className={LABEL}>{a.exclude}</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {context.earlier.map((e) => (
              <label key={e.id} className="flex items-center gap-2 text-sm text-foreground">
                <input type="checkbox" checked={f.excludeCampaigns.includes(e.id)} onChange={() => toggleExclude(e.id)} className={`h-4 w-4 accent-navy ${FOCUS}`} />
                {e.name}
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      <p className="text-xs text-muted">{a.rule}</p>
      <button type="button" onClick={build} disabled={pending} className={`${PRIMARY_BTN} h-11`}>
        {pending ? a.building : campaign.audience_built_at ? a.rebuild : a.build}
      </button>
      {result && !result.ok ? <p className="text-sm text-danger">{c.errors[result.error]}</p> : null}
      {result?.ok ? (
        <div className="space-y-1 rounded-md border border-border bg-background p-3 text-sm">
          <p className="font-semibold text-foreground">{a.builtCount.replace('{n}', String(result.count)).replace('{of}', String(result.result.considered))}</p>
          {Object.entries(result.result.leftOut).map(([k, n]) => (
            <p key={k} className="text-muted">
              {(a.leftOut as Record<string, string>)[k] ?? k}: {n}
            </p>
          ))}
          {result.result.cut > 0 ? <p className="text-warning">{a.cut.replace('{n}', String(result.result.cut))}</p> : null}
        </div>
      ) : null}
    </section>
  )
}

// ── Draft: the cost and Start ─────────────────────────────────────────

function SendSection({ campaign, quote, canBuyCredit }: { campaign: CampaignRow; quote: Quote | null; canBuyCredit: boolean }) {
  const { t } = useI18n()
  const c = t.textCampaigns
  const s = c.send
  const router = useRouter()
  const [pending, start] = useTransition()
  const [sure, setSure] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!campaign.audience_built_at || !quote) {
    return (
      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="font-semibold text-foreground">{s.title}</h2>
        <p className="mt-1 text-sm text-muted">{s.buildFirst}</p>
      </section>
    )
  }
  const short = quote.balanceCents < quote.costCents
  const go = () =>
    start(async () => {
      setError(null)
      const r = await startCampaignAction(campaign.id, quote.cost)
      if (!r.ok) setError(c.errors[r.error])
      router.refresh()
    })

  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5">
      <h2 className="font-semibold text-foreground">{s.title}</h2>
      <dl className="grid gap-3 sm:grid-cols-4">
        <Fact label={s.recipients} value={String(quote.recipients)} />
        <Fact label={s.parts} value={String(quote.parts)} />
        <Fact label={s.cost} value={moneyText(quote.costCents)} hint={s.rate.replace('{rate}', rateText(quote.rate))} />
        <Fact label={s.balance} value={moneyText(quote.balanceCents)} warn={short} />
      </dl>
      {!quote.registrationOk ? <Notice text={c.notRegistered} /> : null}
      {short ? (
        <p className="text-sm text-warning">
          {s.short}{' '}
          {canBuyCredit ? (
            <Link href="/settings/text-credit" className="font-semibold text-blue hover:underline">
              {c.addCredit}
            </Link>
          ) : null}
        </p>
      ) : null}
      <p className="text-xs text-muted">{s.how.replace('{from}', String(SEND_FROM_HOUR)).replace('{until}', String(SEND_UNTIL_HOUR))}</p>
      <label className="flex items-start gap-2 text-sm text-foreground">
        <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} className={`mt-0.5 h-4 w-4 accent-navy ${FOCUS}`} />
        {s.confirm.replace('{n}', String(quote.recipients)).replace('{cost}', moneyText(quote.costCents))}
      </label>
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      <button type="button" onClick={go} disabled={pending || !sure || short || !quote.registrationOk || quote.recipients === 0} className={`${PRIMARY_BTN} h-11`}>
        {pending ? s.starting : s.start}
      </button>
    </section>
  )
}

function Fact({ label, value, hint, warn }: { label: string; value: string; hint?: string; warn?: boolean }) {
  return (
    <div className="rounded-md border border-border bg-background p-3">
      <dt className={LABEL}>{label}</dt>
      <dd className={`mt-1 font-mono text-lg font-semibold ${warn ? 'text-danger' : 'text-foreground'}`}>{value}</dd>
      {hint ? <dd className="text-xs text-muted">{hint}</dd> : null}
    </div>
  )
}

function Notice({ text }: { text: string }) {
  return (
    <p className="flex gap-2 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm text-foreground">
      <Warning size={18} className="mt-0.5 shrink-0 text-warning" />
      {text}
    </p>
  )
}

function DeleteDraft({ id }: { id: string }) {
  const { t } = useI18n()
  const c = t.textCampaigns
  const router = useRouter()
  const [pending, start] = useTransition()
  const [asking, setAsking] = useState(false)
  if (!asking)
    return (
      <button type="button" onClick={() => setAsking(true)} className={`${OUTLINE_BTN} text-danger`}>
        <Trash size={16} /> {c.deleteDraft}
      </button>
    )
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await deleteCampaignAction(id)
          if (r.ok) router.push('/campaigns')
        })
      }
      className="h-11 rounded-md bg-danger px-4 text-sm font-semibold text-white"
    >
      {c.confirmDelete}
    </button>
  )
}

// ── Started ───────────────────────────────────────────────────────────

function Controls({ campaign }: { campaign: CampaignRow }) {
  const { t } = useI18n()
  const c = t.textCampaigns
  const router = useRouter()
  const [pending, start] = useTransition()
  const [stopping, setStopping] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const act = (action: 'pause' | 'resume' | 'stop') =>
    start(async () => {
      setError(null)
      const r = await controlCampaignAction(campaign.id, action, campaign.status)
      if (!r.ok) setError(c.errors[r.error])
      setStopping(false)
      router.refresh()
    })
  const live = campaign.status === 'queued' || campaign.status === 'sending'
  if (!live && campaign.status !== 'paused') return null
  return (
    <div className="flex flex-wrap items-center gap-2">
      {live ? (
        <button type="button" disabled={pending} onClick={() => act('pause')} className={OUTLINE_BTN}>
          <Pause size={16} /> {c.pause}
        </button>
      ) : (
        <button type="button" disabled={pending} onClick={() => act('resume')} className={OUTLINE_BTN}>
          <Play size={16} /> {c.resume}
        </button>
      )}
      {stopping ? (
        <button type="button" disabled={pending} onClick={() => act('stop')} className="h-11 rounded-md bg-danger px-4 text-sm font-semibold text-white">
          {c.confirmStop}
        </button>
      ) : (
        <button type="button" disabled={pending} onClick={() => setStopping(true)} className={`${OUTLINE_BTN} text-danger`}>
          <Stop size={16} /> {c.stop}
        </button>
      )}
      {error ? <span className="text-sm text-danger">{error}</span> : null}
    </div>
  )
}

function Progress({ campaign }: { campaign: CampaignRow }) {
  const { t, lang } = useI18n()
  const c = t.textCampaigns
  const p = c.progress
  const n = campaign.counts
  const total = n.queued + n.sending + n.sent + n.failed + n.skipped + n.unknown
  const done = total - n.queued - n.sending
  const when = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString(lang === 'es' ? 'es-US' : 'en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—'
  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5">
      <div className="h-2 overflow-hidden rounded-full bg-border">
        <div className="h-full bg-navy transition-[width]" style={{ width: `${total ? Math.round((done / total) * 100) : 0}%` }} />
      </div>
      <dl className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Fact label={p.sent} value={String(n.sent)} />
        <Fact label={p.waiting} value={String(n.queued + n.sending)} />
        <Fact label={p.skipped} value={String(n.skipped)} />
        <Fact label={p.failed} value={String(n.failed)} />
        <Fact label={p.unknown} value={String(n.unknown)} />
        <Fact label={p.charged} value={moneyText(n.chargedCents)} hint={campaign.rate_per_part ? c.send.rate.replace('{rate}', rateText(campaign.rate_per_part)) : undefined} />
      </dl>
      <p className="text-sm text-muted">
        {p.started.replace('{when}', when(campaign.started_at))}
        {campaign.finished_at ? ` · ${p.finished.replace('{when}', when(campaign.finished_at))}` : ''}
      </p>
      {campaign.status === 'paused' && campaign.paused_reason ? <Notice text={c.pausedHelp[campaign.paused_reason]} /> : null}
      {campaign.status === 'queued' || campaign.status === 'sending' ? (
        <p className="text-xs text-muted">{c.send.how.replace('{from}', String(SEND_FROM_HOUR)).replace('{until}', String(SEND_UNTIL_HOUR))}</p>
      ) : null}
    </section>
  )
}

function SentWords({ campaign, storeName }: { campaign: CampaignRow; storeName: string }) {
  const { t } = useI18n()
  const c = t.textCampaigns
  return (
    <section className="grid gap-4 rounded-xl border border-border bg-card p-5 lg:grid-cols-2">
      {(['en', 'es'] as const).map((lng) => {
        const body = lng === 'en' ? campaign.body_en : campaign.body_es
        if (!body) return null
        return (
          <div key={lng} className="space-y-1">
            <p className={LABEL}>{lng === 'en' ? c.bodyEn : c.bodyEs}</p>
            <p className="whitespace-pre-wrap rounded-md border border-border bg-background p-3 text-sm text-foreground">{campaignText(body, lng, storeName)}</p>
          </div>
        )
      })}
    </section>
  )
}

/** The list: on a draft, who will get it (Leave out one person); once started, each text's result. */
function Recipients({ rows, draftId }: { rows: RecipientLine[] | null; draftId?: string }) {
  const { t, lang } = useI18n()
  const c = t.textCampaigns
  const r = c.recipients
  const router = useRouter()
  const [pending, start] = useTransition()
  const [failed, setFailed] = useState(false)
  const leave = (recipientId: string) =>
    start(async () => {
      if (!draftId) return
      const res = await leaveOutAction(draftId, recipientId)
      setFailed(!res.ok)
      if (res.ok) router.refresh()
    })
  if (rows === null) return <p className="rounded-xl border border-border bg-card p-6 text-sm text-danger">{c.loadFailed}</p>
  const when = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString(lang === 'es' ? 'es-US' : 'en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''
  return (
    <section className="space-y-2">
      <h2 className="font-semibold text-foreground">{draftId ? r.draftTitle : r.title}</h2>
      {draftId ? <p className="text-xs text-muted">{r.draftHelp}</p> : null}
      {failed ? <p role="alert" className="text-sm text-danger">{r.leaveOutFailed}</p> : null}
      {rows.length === 0 ? (
        <p className="rounded-xl border border-border bg-card p-6 text-sm text-muted">{r.noneYet}</p>
      ) : (
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left">
              <th className={`px-4 py-2 ${LABEL}`}>{r.customer}</th>
              <th className={`px-4 py-2 ${LABEL}`}>{r.phone}</th>
              {draftId ? (
                <th className="px-4 py-2" />
              ) : (
                <>
                  <th className={`px-4 py-2 ${LABEL}`}>{r.status}</th>
                  <th className={`px-4 py-2 text-right ${LABEL}`}>{r.cost}</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((x) => (
              <tr key={x.id} className="border-b border-border last:border-0">
                <td className="px-4 py-2">
                  <Link href={`/customers/${x.customer_id}`} className="text-blue hover:underline">
                    {x.name || '—'}
                  </Link>
                  <span className="ml-1 text-xs uppercase text-muted">{x.language}</span>
                </td>
                <td className="whitespace-nowrap px-4 py-2 font-mono text-muted">{x.phone}</td>
                {draftId ? (
                  <td className="px-4 py-2 text-right">
                    <button type="button" disabled={pending} onClick={() => leave(x.id)} className={OUTLINE_BTN}>
                      {r.leaveOut}
                    </button>
                  </td>
                ) : (
                <>
                <td className="px-4 py-2">
                  <span className="font-semibold text-foreground">{(r.statuses as Record<string, string>)[x.status] ?? x.status}</span>
                  {x.skip_reason ? <span className="text-muted"> — {(r.reasons as Record<string, string>)[x.skip_reason] ?? x.skip_reason}</span> : null}
                  {x.sent_at ? <span className="text-xs text-muted"> · {when(x.sent_at)}</span> : null}
                  {x.error && x.status !== 'sent' ? <p className="text-xs text-muted">{x.error}</p> : null}
                </td>
                <td className="whitespace-nowrap px-4 py-2 text-right font-mono">{x.charged != null ? rateText(x.charged) : ''}</td>
                </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}
      {rows.length >= 1000 ? <p className="text-xs text-muted">{r.first1000}</p> : null}
    </section>
  )
}
