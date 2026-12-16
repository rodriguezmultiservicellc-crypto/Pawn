'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Check, Globe, Warning, X } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { absoluteTimestamp } from '@/lib/format/datetime'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import type { ApprovalRow, DecideError } from '@/lib/storefront/approval-server'
import { decideWebsiteAction } from './actions'

const goldBtn =
  'inline-flex items-center gap-1 rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50'
const plainBtn =
  'inline-flex items-center gap-1 rounded-xl border border-border px-3 py-2 text-xs font-semibold text-foreground hover:bg-background disabled:opacity-50'
const inputCls =
  'w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none'

/**
 * Admin > Website approvals. No <form>: every button calls its action
 * directly. Waiting sites first, then those never sent for review, then the
 * decided ones.
 */
export default function WebsiteApprovalsContent({ rows }: { rows: ApprovalRow[] | null }) {
  const { t } = useI18n()
  const a = t.adminApprovals
  if (rows === null) {
    return (
      <div className="mx-auto max-w-4xl p-6">
        <h1 className="font-display text-2xl font-bold text-foreground">{a.title}</h1>
        <p className="mt-4 text-sm text-danger">{a.loadFailed}</p>
      </div>
    )
  }
  const waiting = rows
    .filter((r) => r.approval === 'pending' && r.requestedAt)
    .sort((x, y) => (x.requestedAt ?? '').localeCompare(y.requestedAt ?? ''))
  const notAsked = rows.filter((r) => r.approval === 'pending' && !r.requestedAt)
  const approved = rows.filter((r) => r.approval === 'approved')
  const declined = rows.filter((r) => r.approval === 'declined')
  return (
    <div className="mx-auto max-w-4xl space-y-8 p-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-foreground">{a.title}</h1>
        <p className="mt-1 text-sm text-muted">{a.subtitle}</p>
      </div>
      <Group title={a.waiting} empty={a.noneWaiting} rows={waiting} />
      <Group title={a.notAsked} empty={null} rows={notAsked} help={a.notAskedHelp} />
      <Group title={a.approved} empty={a.noneApproved} rows={approved} />
      <Group title={a.declined} empty={null} rows={declined} />
    </div>
  )
}

function Group({ title, rows, empty, help }: { title: string; rows: ApprovalRow[]; empty: string | null; help?: string }) {
  if (rows.length === 0 && empty === null) return null
  return (
    <section className="space-y-3">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">
        {title} ({rows.length})
      </h2>
      {help ? <p className="text-xs text-muted">{help}</p> : null}
      {rows.length === 0 ? <p className="text-sm text-muted">{empty}</p> : rows.map((r) => <SiteRow key={r.id} row={r} />)}
    </section>
  )
}

function SiteRow({ row }: { row: ApprovalRow }) {
  const { t } = useI18n()
  const a = t.adminApprovals
  const router = useRouter()
  const tz = useShopTimeZone()
  const [mode, setMode] = useState<'idle' | 'decline'>('idle')
  const [reason, setReason] = useState('')
  const [err, setErr] = useState<DecideError | null>(null)
  const [pending, start] = useTransition()
  const when = (iso: string) => absoluteTimestamp(iso, tz)

  const decide = (decision: 'approve' | 'decline') => {
    setErr(null)
    if (decision === 'approve' && !window.confirm(a.approveConfirm.replace('{name}', row.name))) return
    start(async () => {
      const r = await decideWebsiteAction({
        siteId: row.id,
        decision,
        reason: decision === 'decline' ? reason : null,
        expect: row.approval === 'approved' ? 'approved' : 'pending',
      })
      if (!r.ok) {
        setErr(r.error)
        return
      }
      setMode('idle')
      setReason('')
      router.refresh()
    })
  }

  return (
    <article className="space-y-3 rounded-xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Globe size={18} /> {row.name}
          </h3>
          <Link href={`/admin/tenants/${row.tenantId}`} className="text-sm text-blue hover:underline">
            {row.storeName}
          </Link>
        </div>
        <span className="rounded-full border border-border px-3 py-1 text-xs font-semibold text-muted">{a.states[row.approval]}</span>
      </div>
      <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-xs sm:grid-cols-[10rem_1fr]">
        <dt className="text-muted">{a.hosts}</dt>
        <dd className="font-mono text-foreground">{row.hosts.length ? row.hosts.join(' · ') : '—'}</dd>
        <dt className="text-muted">{a.orderPage}</dt>
        <dd className="break-all font-mono text-foreground">{row.orderPageTemplate ?? '—'}</dd>
        {row.productPageTemplate ? (
          <>
            <dt className="text-muted">{a.productPage}</dt>
            <dd className="break-all font-mono text-foreground">{row.productPageTemplate}</dd>
          </>
        ) : null}
        <dt className="text-muted">{a.style}</dt>
        <dd className="text-foreground">{row.style}</dd>
        <dt className="text-muted">{a.added}</dt>
        <dd className="text-foreground">{when(row.createdAt)}</dd>
        {row.requestedAt ? (
          <>
            <dt className="text-muted">{a.asked}</dt>
            <dd className="text-foreground">
              {when(row.requestedAt)}
              {row.requestedBy ? ` · ${row.requestedBy}` : ''}
            </dd>
          </>
        ) : null}
        {row.decidedAt ? (
          <>
            <dt className="text-muted">{a.decided}</dt>
            <dd className="text-foreground">
              {when(row.decidedAt)} · {row.decidedBy ?? (row.origin === 'builder' ? a.builder : a.grandfathered)}
            </dd>
          </>
        ) : null}
        {row.declineReason ? (
          <>
            <dt className="text-muted">{a.reason}</dt>
            <dd className="text-foreground">{row.declineReason}</dd>
          </>
        ) : null}
      </dl>

      {row.approval === 'pending' ? (
        <p className={`flex items-start gap-2 text-xs ${row.billing === 'refused' ? 'text-warning' : 'text-muted'}`}>
          {row.billing === 'refused' ? <Warning size={14} className="mt-0.5 shrink-0" /> : null}
          {a.billing[row.billing]}
        </p>
      ) : null}

      {mode === 'decline' ? (
        <div className="space-y-2">
          <label className="block space-y-1 text-sm">
            <span className="font-semibold text-foreground">{row.approval === 'approved' ? a.withdrawReason : a.declineReason}</span>
            <textarea rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} />
            <span className="block text-xs text-muted">{a.reasonHelp}</span>
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              className={`${plainBtn} text-danger`}
              disabled={pending || reason.trim().length < 3}
              onClick={() => decide('decline')}
            >
              <X size={14} /> {row.approval === 'approved' ? a.withdraw : a.decline}
            </button>
            <button type="button" className={plainBtn} disabled={pending} onClick={() => setMode('idle')}>
              {a.cancel}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {row.approval === 'pending' ? (
            <button type="button" className={goldBtn} disabled={pending} onClick={() => decide('approve')}>
              <Check size={16} /> {pending ? a.working : a.approve}
            </button>
          ) : null}
          {row.approval === 'pending' ? (
            <button type="button" className={`${plainBtn} text-danger`} disabled={pending} onClick={() => setMode('decline')}>
              <X size={14} /> {a.decline}
            </button>
          ) : null}
          {row.approval === 'approved' ? (
            <button type="button" className={`${plainBtn} text-danger`} disabled={pending} onClick={() => setMode('decline')}>
              <X size={14} /> {a.withdraw}
            </button>
          ) : null}
        </div>
      )}
      {err ? <p className="text-sm text-danger">{a.errors[err]}</p> : null}
    </article>
  )
}
