'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import { FollowupList } from '@/components/clienteling/FollowupList'
import type { Team } from '@/lib/clienteling/followups-server'
import { formatMoney } from '@/lib/format/money'
import { bulkReassignAction } from '../actions'

const input =
  'w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10'
/** The select's value for "Nobody (leave unassigned)". '' = nothing chosen yet. A staff id is a uuid. */
const NOBODY = 'nobody'

const small = 'rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-foreground hover:bg-background disabled:opacity-50'

export default function TeamContent({ team, userId }: { team: Team; userId: string }) {
  const { t } = useI18n()
  const c = t.clienteling
  const m = c.team
  const errors = c.errors as Record<string, string>
  const router = useRouter()
  const [pending, start] = useTransition()
  /** Whose everything is being reassigned (their id and name), or null. */
  const [from, setFrom] = useState<{ id: string; name: string } | null>(null)
  /** What that person holds, as the page shows it now: what "Reassign" will move. */
  const held = from ? team.lines.find((l) => l.id === from.id) ?? team.left.find((l) => l.id === from.id) ?? null : null
  /** '' = not chosen yet, NOBODY, or a person's id. */
  const [to, setTo] = useState('')
  const [reason, setReason] = useState('')
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  const reassign = () => {
    if (!from || to === '') return
    start(async () => {
      const r = await bulkReassignAction({ fromUserId: from.id, toUserId: to === NOBODY ? null : to, reason })
      if (r.ok) {
        setMessage({ ok: true, text: m.moved.replace('{n}', String(r.moved)) })
        setFrom(null)
        setTo('')
        setReason('')
        router.refresh()
      } else {
        setMessage({ ok: false, text: errors[r.error] ?? errors.failed })
      }
    })
  }

  /** A person's open opportunities and their estimated value (whole cents). */
  const opps = (id: string) => team.opportunities[id] ?? { open: 0, valueCents: 0 }

  const rowButton = (id: string, name: string, has: number) =>
    has > 0 ? (
      <button
        type="button"
        className={small}
        disabled={pending}
        onClick={() => {
          setMessage(null)
          setFrom({ id, name })
          setTo('')
        }}
      >
        {m.reassign}
      </button>
    ) : null

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">{m.title}</h1>
        <p className="text-sm text-text-secondary">{m.subtitle}</p>
        <p className="mt-1 text-sm">
          <Link href="/settings/clienteling" className="text-blue hover:underline">
            {m.readyMade}
          </Link>
          <span className="text-muted"> · </span>
          <Link href="/clienteling/pipeline?who=all" className="text-blue hover:underline">
            {m.pipelineLink}
          </Link>
        </p>
      </div>

      {message ? (
        <p role="status" className={`rounded-xl border px-4 py-2 text-sm ${message.ok ? 'border-success/30 bg-success/10 text-success' : 'border-danger/30 bg-danger/10 text-danger'}`}>
          {message.text}
        </p>
      ) : null}

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-left text-sm">
          <thead className="whitespace-nowrap border-b border-border text-muted">
            <tr>
              <th className="px-4 py-3 font-medium">{m.person}</th>
              <th className="px-4 py-3 text-right font-medium">{m.customers}</th>
              <th className="px-4 py-3 text-right font-medium">{m.open}</th>
              <th className="px-4 py-3 text-right font-medium">{m.overdue}</th>
              <th className="px-4 py-3 text-right font-medium">{m.opportunities}</th>
              <th className="px-4 py-3 text-right font-medium">{m.pipelineValue}</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {team.lines.map((l) => (
              <tr key={l.id} className="border-b border-border last:border-0">
                <td className="px-4 py-3 font-medium text-foreground">{l.name}</td>
                <td className="px-4 py-3 text-right font-mono">{l.customers}</td>
                <td className="px-4 py-3 text-right font-mono">{l.open}</td>
                <td className={`px-4 py-3 text-right font-mono ${l.overdue > 0 ? 'text-danger' : ''}`}>{l.overdue}</td>
                <td className="px-4 py-3 text-right font-mono">{opps(l.id).open}</td>
                <td className="px-4 py-3 text-right font-mono">{formatMoney(opps(l.id).valueCents / 100)}</td>
                <td className="px-4 py-3 text-right">{rowButton(l.id, l.name, l.customers + l.open + opps(l.id).open)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {team.opportunitiesNobody.open > 0 ? (
        <p className="text-sm text-text-secondary">
          {m.unownedOpportunities
            .replace('{n}', String(team.opportunitiesNobody.open))
            .replace('{value}', formatMoney(team.opportunitiesNobody.valueCents / 100))}
        </p>
      ) : null}

      {team.left.length > 0 ? (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-warning">{m.left}</h2>
          <p className="text-xs text-muted">{m.leftHelp}</p>
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {team.left.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
                <span>
                  <span className="font-medium text-foreground">{l.name === '—' ? m.formerEmployee : l.name}</span>{' '}
                  <span className="font-mono text-xs text-text-secondary">
                    {m.customers}: {l.customers} · {m.open}: {l.open} · {m.opportunities}: {opps(l.id).open} ·{' '}
                    {formatMoney(opps(l.id).valueCents / 100)}
                  </span>
                </span>
                {rowButton(l.id, l.name === '—' ? m.formerEmployee : l.name, l.customers + l.open + opps(l.id).open)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {from ? (
        <section className="rounded-xl border border-gold/40 bg-gold/5 p-4">
          <h2 className="text-sm font-semibold text-navy">{m.reassignTitle.replace('{name}', from.name)}</h2>
          <p className="mb-3 mt-1 font-mono text-xs text-text-secondary">
            {m.customers}: {held?.customers ?? 0} · {m.open}: {held?.open ?? 0} · {m.opportunities}: {opps(from.id).open}
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-xs font-semibold text-text-secondary">
              {m.reassignTo}
              <select className={`${input} mt-1`} value={to} onChange={(e) => setTo(e.target.value)}>
                <option value="" disabled>
                  {m.choose}
                </option>
                <option value={NOBODY}>{m.toNobody}</option>
                {team.staff
                  .filter((s) => s.id !== from.id)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="text-xs font-semibold text-text-secondary">
              {m.reason}
              <input className={`${input} mt-1`} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
            </label>
          </div>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50"
              disabled={pending || to === ''}
              onClick={reassign}
            >
              {pending ? m.working : m.confirmReassign}
            </button>
            <button type="button" className={small} disabled={pending} onClick={() => setFrom(null)}>
              {c.followups.cancel}
            </button>
          </div>
        </section>
      ) : null}

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-navy">
          {m.unassigned} <span className="font-mono text-xs text-muted">{team.unassignedCount}</span>
        </h2>
        {team.unassigned.length < team.unassignedCount ? (
          <p className="text-xs text-muted">
            {m.showingFirst.replace('{n}', String(team.unassigned.length)).replace('{total}', String(team.unassignedCount))}
          </p>
        ) : null}
        <FollowupList rows={team.unassigned} userId={userId} canManage staff={team.staff} today={team.today} showCustomer empty={c.followups.empty} />
      </section>
    </div>
  )
}
