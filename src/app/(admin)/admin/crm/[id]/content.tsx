'use client'

import { useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, CheckCircle, Circle, EnvelopeSimple, Phone, Trash } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { formatMoney, shortDate, shortDateTime } from '@/lib/format/money'
import {
  CRM_ACTIVITY_KINDS,
  CRM_STAGES,
  OUTCOMES_BY_KIND,
  daysBetween,
  leadStats,
  type CrmActivityKind,
  type CrmStage,
} from '@/lib/crm/model'
import type { CrmOwner } from '@/lib/crm/server'
import {
  addCrmTaskAction,
  logCrmActivityAction,
  removeCrmActivityAction,
  removeCrmLeadAction,
  removeCrmTaskAction,
  setCrmStageAction,
  setCrmTaskDoneAction,
  updateCrmLeadAction,
} from '../actions'
import { CRM_INPUT, LeadForm, fromLocalInput, toLocalInput, type LeadFormValues } from '../LeadForm'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { CrmLetters } from '@/components/admin/CrmLetters'
import type { CrmLetterRow, CrmLetterTemplate } from '@/lib/crm/letters-server'
import type { LetterLanguage, LetterVariable } from '@/lib/crm/letters'

export type CrmLeadLetters = {
  rows: CrmLetterRow[]
  templates: CrmLetterTemplate[]
  vars: Record<LetterLanguage, Record<LetterVariable, string>>
  missing: Array<'address' | 'city' | 'state' | 'zip'>
}

export type CrmLeadDetail = {
  id: string
  company_name: string
  contact_name: string | null
  contact_title: string | null
  phone: string | null
  email: string | null
  website: string | null
  address: string | null
  city: string | null
  state: string | null
  zip: string | null
  source: string
  stage: string
  stage_changed_at: string
  priority: string
  owner_id: string | null
  estimated_value: number | null
  expected_close_date: string | null
  next_follow_up_at: string | null
  won_at: string | null
  won_amount: number | null
  lost_reason: string | null
  do_not_contact: boolean
  tags: string[]
  notes: string | null
  sunbiz: { doc_number: string; file_date: string | null } | null
}

export type CrmActivityRow = {
  id: string
  kind: CrmActivityKind
  direction: 'outbound' | 'inbound' | null
  outcome: string | null
  subject: string | null
  body: string | null
  occurred_at: string
  duration_min: number | null
  amount: number | null
  from_stage: string | null
  to_stage: string | null
  created_by: string | null
}

export type CrmTaskRow = { id: string; title: string; due_at: string; assigned_to: string | null; done_at: string | null }

const BTN = 'rounded-xl border border-border bg-card px-3 py-2 text-sm font-semibold text-foreground hover:bg-background disabled:opacity-50'
const GOLD = 'rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50'

export default function CrmLeadContent({
  lead,
  activities,
  tasks,
  owners,
  letters,
}: {
  lead: CrmLeadDetail
  activities: CrmActivityRow[]
  tasks: CrmTaskRow[]
  owners: CrmOwner[]
  /** Letters to print and mail (patches/0294); null = not read. */
  letters: CrmLeadLetters | null
}) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  const c = t.crm
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const ownerName = useMemo(() => new Map(owners.map((o) => [o.id, o.name])), [owners])
  const stats = leadStats(activities)
  const [now] = useState(() => new Date().toISOString())

  const run = (fn: () => Promise<{ ok: boolean }>) => {
    setError(null)
    start(async () => {
      const r = await fn()
      if (!r.ok) setError(c.saveFailed)
      router.refresh()
    })
  }

  const initial: LeadFormValues = {
    company_name: lead.company_name,
    contact_name: lead.contact_name ?? '',
    contact_title: lead.contact_title ?? '',
    phone: lead.phone ?? '',
    email: lead.email ?? '',
    website: lead.website ?? '',
    address: lead.address ?? '',
    city: lead.city ?? '',
    state: lead.state ?? '',
    zip: lead.zip ?? '',
    source: lead.source,
    priority: lead.priority,
    owner_id: lead.owner_id ?? '',
    estimated_value: lead.estimated_value != null ? String(lead.estimated_value) : '',
    expected_close_date: lead.expected_close_date ?? '',
    next_follow_up_at: toLocalInput(lead.next_follow_up_at),
    do_not_contact: lead.do_not_contact,
    tags: lead.tags.join(', '),
    notes: lead.notes ?? '',
  }

  const stat = (label: string, value: string | number) => (
    <div className="rounded-xl border border-border bg-card px-3 py-2">
      <p className="text-xs text-muted">{label}</p>
      <p className="font-mono text-base font-semibold text-foreground">{value}</p>
    </div>
  )
  const openTasks = tasks.filter((x) => !x.done_at)
  const doneTasks = tasks.filter((x) => x.done_at)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/admin/crm" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
          <ArrowLeft size={14} weight="bold" /> {c.back}
        </Link>
        <button
          type="button"
          className="inline-flex items-center gap-1 text-sm text-muted hover:text-danger"
          onClick={() => {
            if (!window.confirm(c.removeLeadConfirm.replace('{name}', lead.company_name))) return
            start(async () => {
              const r = await removeCrmLeadAction(lead.id)
              if (r.ok) router.push('/admin/crm')
              else setError(c.saveFailed)
            })
          }}
        >
          <Trash size={14} weight="bold" /> {c.removeLead}
        </button>
      </div>

      <header className="space-y-1">
        <h1 className="font-display text-2xl font-bold text-foreground">{lead.company_name}</h1>
        <p className="flex flex-wrap items-center gap-3 text-sm text-muted">
          {lead.contact_name ? <span>{lead.contact_name}{lead.contact_title ? ` · ${lead.contact_title}` : ''}</span> : null}
          {lead.phone ? (
            <a href={`tel:${lead.phone.replace(/[^\d+]/g, '')}`} className="inline-flex items-center gap-1 text-blue hover:underline">
              <Phone size={14} /> {lead.phone}
            </a>
          ) : null}
          {lead.email ? (
            <a href={`mailto:${lead.email}`} className="inline-flex items-center gap-1 text-blue hover:underline">
              <EnvelopeSimple size={14} /> {lead.email}
            </a>
          ) : null}
          {lead.sunbiz ? <span className="font-mono text-xs">{c.sunbizDoc.replace('{doc}', lead.sunbiz.doc_number)}</span> : null}
          {lead.do_not_contact ? <span className="rounded-full bg-warning/15 px-2 py-0.5 text-xs text-foreground">{c.doNotContact}</span> : null}
        </p>
      </header>

      {error ? <p className="text-sm text-danger">{error}</p> : null}

      <StageCard lead={lead} now={now} pending={pending} run={run} />

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
        {stat(c.stats.calls, stats.calls)}
        {stat(c.stats.emails, stats.emails)}
        {stat(c.stats.texts, stats.texts)}
        {stat(c.stats.flyers, stats.flyers)}
        {stat(c.stats.mailers, stats.mailers)}
        {stat(c.stats.visits, stats.visits)}
        {stat(c.stats.meetings, stats.meetings)}
        {stat(c.stats.lastContact, stats.lastContactAt ? shortDate(stats.lastContactAt, timeZone) : c.none)}
      </section>
      {stats.flyerDates.length > 0 ? (
        <p className="text-xs text-muted">
          {c.stats.flyerDates}: <span className="font-mono">{stats.flyerDates.join(' · ')}</span>
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <LogCard leadId={lead.id} pending={pending} run={run} />

          {letters ? (
            <CrmLetters
              leadId={lead.id}
              letters={letters.rows}
              templates={letters.templates}
              vars={letters.vars}
              missing={letters.missing}
              doNotContact={lead.do_not_contact}
            />
          ) : null}

          <section className="rounded-xl border border-border bg-card p-4">
            <h2 className="mb-3 text-sm font-semibold text-foreground">{c.timeline}</h2>
            {activities.length === 0 ? <p className="text-sm text-muted">{c.noActivity}</p> : null}
            <ol className="space-y-3">
              {activities.map((a) => (
                <li key={a.id} className="rounded-xl border border-border px-3 py-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded-full bg-navy px-2 py-0.5 font-semibold text-white">{c.kinds[a.kind]}</span>
                    <span className="font-mono text-muted">{shortDateTime(a.occurred_at, timeZone)}</span>
                    {a.direction ? <span className="text-muted">{c.directions[a.direction]}</span> : null}
                    {a.outcome ? (
                      <span className="rounded-full bg-info/10 px-2 py-0.5 text-foreground">
                        {c.outcomes[a.outcome as keyof typeof c.outcomes] ?? a.outcome}
                      </span>
                    ) : null}
                    {a.duration_min != null ? <span className="text-muted">{a.duration_min} {c.duration.toLowerCase()}</span> : null}
                    {a.amount != null ? <span className="font-mono font-semibold text-success">{formatMoney(a.amount)}</span> : null}
                    {a.created_by ? <span className="text-muted">· {ownerName.get(a.created_by) ?? ''}</span> : null}
                    {a.kind !== 'stage_change' ? (
                      <button
                        type="button"
                        className="ml-auto text-muted hover:text-danger"
                        disabled={pending}
                        onClick={() => {
                          if (window.confirm(c.removeActivityConfirm)) run(() => removeCrmActivityAction(a.id, lead.id))
                        }}
                      >
                        {c.removeActivity}
                      </button>
                    ) : null}
                  </div>
                  {a.kind === 'stage_change' ? (
                    <p className="mt-1 text-sm text-foreground">
                      {c.stageMoved
                        .replace('{from}', c.stages[a.from_stage as CrmStage] ?? a.from_stage ?? '')
                        .replace('{to}', c.stages[a.to_stage as CrmStage] ?? a.to_stage ?? '')}
                    </p>
                  ) : null}
                  {a.subject ? <p className="mt-1 text-sm font-semibold text-foreground">{a.subject}</p> : null}
                  {a.body ? <p className="mt-1 whitespace-pre-wrap text-sm text-foreground">{a.body}</p> : null}
                </li>
              ))}
            </ol>
          </section>
        </div>

        <div className="space-y-6">
          <section className="rounded-xl border border-border bg-card p-4">
            <h2 className="mb-3 text-sm font-semibold text-foreground">{c.tasks}</h2>
            {openTasks.length === 0 ? <p className="text-sm text-muted">{c.noTasks}</p> : null}
            <ul className="space-y-2">
              {openTasks.map((x) => (
                <TaskItem key={x.id} task={x} leadId={lead.id} now={now} owner={x.assigned_to ? ownerName.get(x.assigned_to) : undefined} pending={pending} run={run} />
              ))}
            </ul>
            <AddTask leadId={lead.id} owners={owners} pending={pending} run={run} />
            {doneTasks.length > 0 ? (
              <details className="mt-3">
                <summary className="cursor-pointer text-xs text-muted">{c.doneTasks} ({doneTasks.length})</summary>
                <ul className="mt-2 space-y-2">
                  {doneTasks.map((x) => (
                    <TaskItem key={x.id} task={x} leadId={lead.id} now={now} pending={pending} run={run} />
                  ))}
                </ul>
              </details>
            ) : null}
          </section>

          <section className="rounded-xl border border-border bg-card p-4">
            <h2 className="mb-3 text-sm font-semibold text-foreground">{c.details}</h2>
            <LeadForm
              initial={initial}
              owners={owners}
              submitLabel={c.save}
              onSubmit={async (input) => {
                const r = await updateCrmLeadAction(lead.id, input)
                router.refresh()
                return r
              }}
            />
          </section>
        </div>
      </div>
    </div>
  )
}

function StageCard({
  lead,
  now,
  pending,
  run,
}: {
  lead: CrmLeadDetail
  now: string
  pending: boolean
  run: (fn: () => Promise<{ ok: boolean }>) => void
}) {
  const { t } = useI18n()
  const c = t.crm
  const [stage, setStage] = useState<CrmStage>(lead.stage as CrmStage)
  const [wonAt, setWonAt] = useState(lead.won_at ?? now.slice(0, 10))
  const [wonAmount, setWonAmount] = useState(lead.won_amount != null ? String(lead.won_amount) : '')
  const [lostReason, setLostReason] = useState(lead.lost_reason ?? '')
  const days = daysBetween(lead.stage_changed_at, now)

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap gap-1">
        {CRM_STAGES.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStage(s)}
            className={`rounded-full border px-3 py-1 text-xs font-semibold ${
              lead.stage === s
                ? 'border-navy bg-navy text-white'
                : stage === s
                  ? 'border-blue bg-blue/10 text-foreground'
                  : 'border-border bg-card text-foreground'
            }`}
          >
            {c.stages[s]}
          </button>
        ))}
        <span className="ml-2 self-center text-xs text-muted">{c.stageSince.replace('{n}', String(Math.max(0, days)))}</span>
      </div>
      {lead.stage === 'won' ? (
        <p className="text-sm text-success">
          {c.wonDate}: <span className="font-mono">{lead.won_at}</span>
          {lead.won_amount != null ? ` · ${formatMoney(lead.won_amount)}` : ''}
        </p>
      ) : null}
      {stage !== lead.stage || stage === 'won' || stage === 'lost' ? (
        <div className="flex flex-wrap items-end gap-3">
          {stage === 'won' ? (
            <>
              <label className="block text-sm">
                <span className="font-semibold text-foreground">{c.wonDate}</span>
                <input type="date" value={wonAt} onChange={(e) => setWonAt(e.target.value)} className={`${CRM_INPUT} mt-1`} />
              </label>
              <label className="block text-sm">
                <span className="font-semibold text-foreground">{c.wonAmount}</span>
                <input type="number" min="0" step="0.01" value={wonAmount} onChange={(e) => setWonAmount(e.target.value)} className={`${CRM_INPUT} mt-1`} />
              </label>
            </>
          ) : null}
          {stage === 'lost' ? (
            <label className="block min-w-64 flex-1 text-sm">
              <span className="font-semibold text-foreground">{c.lostReason}</span>
              <input value={lostReason} maxLength={500} onChange={(e) => setLostReason(e.target.value)} className={`${CRM_INPUT} mt-1`} />
            </label>
          ) : null}
          <button
            type="button"
            className={GOLD}
            disabled={pending}
            onClick={() => run(() => setCrmStageAction(lead.id, { stage, won_at: wonAt, won_amount: wonAmount, lost_reason: lostReason }))}
          >
            {c.setStage}
          </button>
        </div>
      ) : null}
    </section>
  )
}

function LogCard({ leadId, pending, run }: { leadId: string; pending: boolean; run: (fn: () => Promise<{ ok: boolean }>) => void }) {
  const { t } = useI18n()
  const c = t.crm
  const blank = () => ({
    direction: 'outbound' as 'outbound' | 'inbound',
    outcome: '',
    subject: '',
    body: '',
    when: toLocalInput(new Date().toISOString()),
    duration: '',
    amount: '',
    followUp: '',
  })
  const [kind, setKind] = useState<(typeof CRM_ACTIVITY_KINDS)[number]>('call')
  const [f, setF] = useState(blank)
  const outcomes = OUTCOMES_BY_KIND[kind] ?? []
  const directional = ['call', 'email', 'text'].includes(kind)

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4">
      <h2 className="text-sm font-semibold text-foreground">{c.logTitle}</h2>
      <div className="flex flex-wrap gap-1">
        {CRM_ACTIVITY_KINDS.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => {
              setKind(k)
              setF((p) => ({ ...p, outcome: '' }))
            }}
            className={`rounded-full border px-3 py-1 text-xs font-semibold ${
              kind === k ? 'border-navy bg-navy text-white' : 'border-border bg-card text-foreground'
            }`}
          >
            {c.kinds[k]}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="block text-sm">
          <span className="font-semibold text-foreground">{kind === 'sale' ? c.wonDate : c.when}</span>
          <input type="datetime-local" value={f.when} onChange={(e) => setF({ ...f, when: e.target.value })} className={`${CRM_INPUT} mt-1`} />
        </label>
        {directional ? (
          <label className="block text-sm">
            <span className="font-semibold text-foreground">{c.direction}</span>
            <select value={f.direction} onChange={(e) => setF({ ...f, direction: e.target.value as 'outbound' | 'inbound' })} className={`${CRM_INPUT} mt-1`}>
              <option value="outbound">{c.directions.outbound}</option>
              <option value="inbound">{c.directions.inbound}</option>
            </select>
          </label>
        ) : null}
        {outcomes.length > 0 ? (
          <label className="block text-sm">
            <span className="font-semibold text-foreground">{c.outcome}</span>
            <select value={f.outcome} onChange={(e) => setF({ ...f, outcome: e.target.value })} className={`${CRM_INPUT} mt-1`}>
              <option value="">{c.none}</option>
              {outcomes.map((o) => (
                <option key={o} value={o}>{c.outcomes[o]}</option>
              ))}
            </select>
          </label>
        ) : null}
        {kind === 'call' || kind === 'meeting' || kind === 'demo' || kind === 'visit' ? (
          <label className="block text-sm">
            <span className="font-semibold text-foreground">{c.duration}</span>
            <input type="number" min="0" max="1440" value={f.duration} onChange={(e) => setF({ ...f, duration: e.target.value })} className={`${CRM_INPUT} mt-1`} />
          </label>
        ) : null}
        {kind === 'sale' ? (
          <label className="block text-sm">
            <span className="font-semibold text-foreground">{c.amount}</span>
            <input type="number" min="0" step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} className={`${CRM_INPUT} mt-1`} />
          </label>
        ) : null}
        <label className="block text-sm sm:col-span-3">
          <span className="font-semibold text-foreground">{c.subject}</span>
          <input value={f.subject} maxLength={200} onChange={(e) => setF({ ...f, subject: e.target.value })} className={`${CRM_INPUT} mt-1`} />
        </label>
        <label className="block text-sm sm:col-span-3">
          <span className="font-semibold text-foreground">{c.body}</span>
          <textarea rows={3} maxLength={8000} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} className={`${CRM_INPUT} mt-1`} />
        </label>
        {kind !== 'sale' ? (
          <label className="block text-sm">
            <span className="font-semibold text-foreground">{c.followUpAt}</span>
            <input type="datetime-local" value={f.followUp} onChange={(e) => setF({ ...f, followUp: e.target.value })} className={`${CRM_INPUT} mt-1`} />
          </label>
        ) : null}
      </div>
      <button
        type="button"
        className={GOLD}
        disabled={pending || !f.when}
        onClick={() => {
          const occurred = fromLocalInput(f.when)
          if (!occurred) return
          run(async () => {
            const r = await logCrmActivityAction(leadId, {
              kind,
              direction: directional ? f.direction : null,
              outcome: (f.outcome || null) as never,
              subject: f.subject,
              body: f.body,
              occurred_at: occurred,
              duration_min: f.duration,
              amount: f.amount,
              follow_up_at: fromLocalInput(f.followUp),
            })
            if (r.ok) setF(blank())
            return r
          })
        }}
      >
        {c.log}
      </button>
    </section>
  )
}

function TaskItem({
  task,
  leadId,
  now,
  owner,
  pending,
  run,
}: {
  task: CrmTaskRow
  leadId: string
  now: string
  owner?: string
  pending: boolean
  run: (fn: () => Promise<{ ok: boolean }>) => void
}) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  const c = t.crm
  const late = !task.done_at && task.due_at < now
  return (
    <li className="flex items-start gap-2 text-sm">
      <button
        type="button"
        disabled={pending}
        aria-label={task.title}
        onClick={() => run(() => setCrmTaskDoneAction(task.id, leadId, !task.done_at))}
        className="mt-0.5 text-muted hover:text-success"
      >
        {task.done_at ? <CheckCircle size={18} weight="fill" className="text-success" /> : <Circle size={18} />}
      </button>
      <div className="min-w-0 flex-1">
        <p className={task.done_at ? 'text-muted line-through' : 'text-foreground'}>{task.title}</p>
        <p className={`text-xs ${late ? 'font-semibold text-danger' : 'text-muted'}`}>
          {late ? `${c.overdue} · ` : ''}
          {shortDateTime(task.due_at, timeZone)}
          {owner ? ` · ${owner}` : ''}
        </p>
      </div>
      <button type="button" disabled={pending} aria-label={c.removeActivity} onClick={() => run(() => removeCrmTaskAction(task.id, leadId))} className="text-muted hover:text-danger">
        <Trash size={14} />
      </button>
    </li>
  )
}

function AddTask({
  leadId,
  owners,
  pending,
  run,
}: {
  leadId: string
  owners: CrmOwner[]
  pending: boolean
  run: (fn: () => Promise<{ ok: boolean }>) => void
}) {
  const { t } = useI18n()
  const c = t.crm
  const [title, setTitle] = useState('')
  const [due, setDue] = useState('')
  const [who, setWho] = useState('')
  return (
    <div className="mt-3 space-y-2 border-t border-border pt-3">
      <input value={title} maxLength={200} placeholder={c.taskTitle} onChange={(e) => setTitle(e.target.value)} className={CRM_INPUT} />
      <div className="flex gap-2">
        <input type="datetime-local" value={due} aria-label={c.taskDue} onChange={(e) => setDue(e.target.value)} className={CRM_INPUT} />
        <select value={who} aria-label={c.owner} onChange={(e) => setWho(e.target.value)} className={CRM_INPUT}>
          <option value="">{c.owner}</option>
          {owners.map((o) => (
            <option key={o.id} value={o.id}>{o.name}</option>
          ))}
        </select>
      </div>
      <button
        type="button"
        className={BTN}
        disabled={pending || !title.trim() || !due}
        onClick={() => {
          const at = fromLocalInput(due)
          if (!at) return
          run(async () => {
            const r = await addCrmTaskAction(leadId, { title, due_at: at, assigned_to: who || null })
            if (r.ok) {
              setTitle('')
              setDue('')
            }
            return r
          })
        }}
      >
        {c.addTask}
      </button>
    </div>
  )
}
