'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AddressBook, DownloadSimple, Plus } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { formatMoney, shortDateTime } from '@/lib/format/money'
import { CRM_STAGES, OPEN_STAGES, followUpBucket, type CrmStage } from '@/lib/crm/model'
import type { CrmLeadRow, CrmOwner } from '@/lib/crm/server'
import { createCrmLeadAction } from './actions'
import { CRM_INPUT, EMPTY_LEAD, LeadForm } from './LeadForm'
import { useShopTimeZone } from '@/lib/format/shop-time-context'

type View = 'open' | 'due' | 'won' | 'lost' | 'all'

/** The viewer's calendar date of an ISO time. */
function localDay(iso: string): string {
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export default function CrmListContent({ leads, owners }: { leads: CrmLeadRow[]; owners: CrmOwner[] }) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  const c = t.crm
  const router = useRouter()
  const [view, setView] = useState<View>('open')
  const [stage, setStage] = useState<'' | CrmStage>('')
  const [owner, setOwner] = useState('')
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  // Read the clock once, when the page mounts.
  const [today] = useState(() => localDay(new Date().toISOString()))

  const ownerName = useMemo(() => new Map(owners.map((o) => [o.id, o.name])), [owners])
  const bucket = (l: CrmLeadRow) => followUpBucket(l.next_follow_up_at ? localDay(l.next_follow_up_at) : null, today)
  const isOpen = (l: CrmLeadRow) => OPEN_STAGES.includes(l.stage as CrmStage)
  const due = leads.filter((l) => isOpen(l) && (bucket(l) === 'overdue' || bucket(l) === 'today'))

  const shown = useMemo(() => {
    const term = q.trim().toLowerCase()
    return leads
      .filter((l) => {
        if (view === 'open' && !isOpen(l)) return false
        if (view === 'due' && !(isOpen(l) && (bucket(l) === 'overdue' || bucket(l) === 'today'))) return false
        if (view === 'won' && l.stage !== 'won') return false
        if (view === 'lost' && l.stage !== 'lost') return false
        if (stage && l.stage !== stage) return false
        if (owner && l.owner_id !== owner) return false
        if (!term) return true
        return [l.company_name, l.contact_name, l.phone, l.email, l.city, l.zip, ...l.tags]
          .filter(Boolean)
          .some((x) => x!.toLowerCase().includes(term))
      })
      .sort((a, b) => {
        // Follow-ups first (earliest), then newest.
        if (view === 'due' || view === 'open') {
          const fa = a.next_follow_up_at ?? '9999'
          const fb = b.next_follow_up_at ?? '9999'
          if (fa !== fb) return fa < fb ? -1 : 1
        }
        return a.created_at < b.created_at ? 1 : -1
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leads, view, stage, owner, q, today])

  const pipeline = leads.filter(isOpen).reduce((s, l) => s + (l.estimated_value ?? 0), 0)
  const won = leads.filter((l) => l.stage === 'won').reduce((s, l) => s + (l.won_amount ?? 0), 0)

  function exportCsv() {
    const head = [
      'company', 'contact', 'phone', 'email', 'city', 'zip', 'source', 'stage', 'priority', 'owner',
      'estimated_value', 'expected_close', 'next_follow_up', 'won_at', 'won_amount', 'calls', 'emails',
      'texts', 'flyers', 'mailers', 'visits', 'meetings', 'last_contact', 'flyer_dates', 'tags', 'do_not_contact',
    ]
    // A company name or a tag that starts with = + - @ would run as a formula
    // in Excel / Sheets: a leading ' shows it as text (as csvSafeText does in
    // lib/reports/http.ts, which a client component does not import).
    const safe = (s: string) => (/^[=+\-@\t\r]/.test(s) && !/^[+-]?\d+(\.\d+)?$/.test(s) ? `'${s}` : s)
    const cell = (v: unknown) => `"${safe(String(v ?? '')).replaceAll('"', '""')}"`
    const lines = shown.map((l) =>
      [
        l.company_name, l.contact_name, l.phone, l.email, l.city, l.zip, l.source, l.stage, l.priority,
        l.owner_id ? ownerName.get(l.owner_id) : '', l.estimated_value, l.expected_close_date, l.next_follow_up_at,
        l.won_at, l.won_amount, l.stats.calls, l.stats.emails, l.stats.texts, l.stats.flyers, l.stats.mailers,
        l.stats.visits, l.stats.meetings, l.stats.lastContactAt, l.stats.flyerDates.join(' '), l.tags.join('; '),
        l.do_not_contact ? 'yes' : '',
      ].map(cell).join(','),
    )
    const blob = new Blob([[head.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `crm-${today}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const tile = (label: string, value: string) => (
    <div className="rounded-xl border border-border bg-card px-4 py-3">
      <p className="text-xs text-muted">{label}</p>
      <p className="font-mono text-lg font-semibold text-foreground">{value}</p>
    </div>
  )

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display flex items-center gap-2 text-2xl font-bold text-foreground">
            <AddressBook size={22} weight="bold" />
            {c.title}
          </h1>
          <p className="mt-1 text-sm text-muted">{c.subtitle}</p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={exportCsv}
            disabled={shown.length === 0}
            className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-sm font-semibold text-foreground hover:bg-background disabled:opacity-50"
          >
            <DownloadSimple size={16} weight="bold" /> {c.exportCsv}
          </button>
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2"
          >
            <Plus size={16} weight="bold" /> {c.newLead}
          </button>
        </div>
      </header>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tile(c.views.open, String(leads.filter(isOpen).length))}
        {tile(c.pipelineValue, formatMoney(pipeline))}
        {tile(c.wonValue, formatMoney(won))}
        {tile(c.views.due, String(due.length))}
      </section>

      {adding ? (
        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="mb-3 text-sm font-semibold text-foreground">{c.newLead}</h2>
          <LeadForm
            initial={EMPTY_LEAD}
            owners={owners}
            submitLabel={c.create}
            onCancel={() => setAdding(false)}
            onSubmit={async (input) => {
              const r = await createCrmLeadAction(input)
              if (r.ok) router.push(`/admin/crm/${r.id}`)
              return r
            }}
          />
        </section>
      ) : null}

      <section className="flex flex-wrap items-center gap-2">
        {(['open', 'due', 'won', 'lost', 'all'] as const).map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => setView(v)}
            className={`rounded-full border px-3 py-1 text-xs font-semibold ${
              view === v ? 'border-navy bg-navy text-white' : 'border-border bg-card text-foreground'
            }`}
          >
            {c.views[v]}
            {v === 'due' && due.length > 0 ? ` (${due.length})` : ''}
          </button>
        ))}
        <select className={`${CRM_INPUT} w-auto`} value={stage} onChange={(e) => setStage(e.target.value as '' | CrmStage)} aria-label={c.colStage}>
          <option value="">{c.colStage}</option>
          {CRM_STAGES.map((s) => (
            <option key={s} value={s}>{c.stages[s]}</option>
          ))}
        </select>
        <select className={`${CRM_INPUT} w-auto`} value={owner} onChange={(e) => setOwner(e.target.value)} aria-label={c.colOwner}>
          <option value="">{c.colOwner}</option>
          {owners.map((o) => (
            <option key={o.id} value={o.id}>{o.name}</option>
          ))}
        </select>
        <input className={`${CRM_INPUT} min-w-56 flex-1`} value={q} onChange={(e) => setQ(e.target.value)} placeholder={c.search} />
      </section>

      <section className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-background text-left text-xs text-muted">
            <tr>
              <th className="px-3 py-2 font-medium">{c.colCompany}</th>
              <th className="px-3 py-2 font-medium">{c.colStage}</th>
              <th className="px-3 py-2 font-medium">{c.colOwner}</th>
              <th className="px-3 py-2 text-right font-medium">{c.colValue}</th>
              <th className="px-3 py-2 text-right font-medium">{c.colTouches}</th>
              <th className="px-3 py-2 font-medium">{c.colLastContact}</th>
              <th className="px-3 py-2 font-medium">{c.colFollowUp}</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-muted">{c.empty}</td>
              </tr>
            ) : null}
            {shown.map((l) => {
              const b = bucket(l)
              return (
                <tr key={l.id} className="border-t border-border align-top">
                  <td className="px-3 py-2">
                    <Link href={`/admin/crm/${l.id}`} className="font-semibold text-foreground hover:text-blue">
                      {l.company_name}
                    </Link>
                    <span className="block text-xs text-muted">
                      {[l.contact_name, l.phone, l.city].filter(Boolean).join(' · ') || c.sources[l.source as keyof typeof c.sources]}
                    </span>
                    {l.priority === 'high' ? (
                      <span className="mt-1 inline-block rounded-full bg-danger/10 px-2 py-0.5 text-[11px] text-danger">{c.priorities.high}</span>
                    ) : null}
                    {l.do_not_contact ? (
                      <span className="mt-1 ml-1 inline-block rounded-full bg-warning/15 px-2 py-0.5 text-[11px] text-foreground">{c.doNotContact}</span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 text-xs">{c.stages[l.stage as CrmStage] ?? l.stage}</td>
                  <td className="px-3 py-2 text-xs">{l.owner_id ? ownerName.get(l.owner_id) ?? '' : c.unassigned}</td>
                  <td className="px-3 py-2 text-right font-mono text-xs">
                    {l.stage === 'won' && l.won_amount != null
                      ? formatMoney(l.won_amount)
                      : l.estimated_value != null
                        ? formatMoney(l.estimated_value)
                        : c.none}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-xs">{l.stats.touches}</td>
                  <td className="px-3 py-2 font-mono text-xs">{l.stats.lastContactAt ? localDay(l.stats.lastContactAt) : c.none}</td>
                  <td className="px-3 py-2 text-xs">
                    {l.next_follow_up_at ? (
                      <span className={b === 'overdue' ? 'font-semibold text-danger' : b === 'today' ? 'font-semibold text-warning' : ''}>
                        {b === 'overdue' ? `${c.overdue} · ` : b === 'today' ? `${c.today} · ` : ''}
                        {shortDateTime(l.next_follow_up_at, timeZone)}
                      </span>
                    ) : (
                      c.none
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </section>
    </div>
  )
}
