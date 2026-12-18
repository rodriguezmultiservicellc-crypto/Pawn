'use client'

import Link from 'next/link'
import { Plus, Warning } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import type { CampaignRow } from '@/lib/campaigns/server'
import { moneyText } from '@/lib/campaigns/model'
import { LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { CampaignStatusBadge } from './status-badge'

export default function CampaignsListContent({
  campaigns,
  registrationReady,
  balanceCents,
  canBuyCredit,
}: {
  campaigns: CampaignRow[] | null
  registrationReady: boolean | null
  balanceCents: number | null
  canBuyCredit: boolean
}) {
  const { t, lang } = useI18n()
  const c = t.textCampaigns
  const day = (iso: string | null) =>
    iso ? new Date(iso).toLocaleDateString(lang === 'es' ? 'es-US' : 'en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <h1 className="font-display text-2xl font-bold text-navy">{c.title}</h1>
          <p className="mt-1 text-sm text-text-secondary">{c.subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-md border border-border bg-card px-3 py-2 text-sm">
            <span className="text-muted">{c.credit}</span>{' '}
            <span className="font-mono font-semibold text-foreground">{balanceCents == null ? '—' : moneyText(balanceCents)}</span>
          </span>
          {canBuyCredit ? (
            <Link href="/settings/text-credit" className={OUTLINE_BTN}>
              {c.addCredit}
            </Link>
          ) : null}
          <Link href="/campaigns/templates" className={OUTLINE_BTN}>
            {c.templates.button}
          </Link>
          <Link href="/campaigns/new" className={`${PRIMARY_BTN} h-11`}>
            <Plus size={14} weight="bold" />
            {c.newCampaign}
          </Link>
        </div>
      </header>

      {registrationReady === false ? (
        <p className="flex gap-2 rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm text-foreground">
          <Warning size={18} className="mt-0.5 shrink-0 text-warning" />
          {c.notRegistered}
        </p>
      ) : null}

      {campaigns === null ? (
        <p className="rounded-xl border border-border bg-card p-6 text-sm text-danger">{c.loadFailed}</p>
      ) : campaigns.length === 0 ? (
        <p className="rounded-xl border border-border bg-card p-10 text-center text-sm text-muted">{c.none}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left">
                <th className={`px-4 py-2 ${LABEL}`}>{c.cols.name}</th>
                <th className={`px-4 py-2 ${LABEL}`}>{c.cols.status}</th>
                <th className={`px-4 py-2 text-right ${LABEL}`}>{c.cols.sent}</th>
                <th className={`px-4 py-2 text-right ${LABEL}`}>{c.cols.waiting}</th>
                <th className={`px-4 py-2 text-right ${LABEL}`}>{c.cols.notSent}</th>
                <th className={`px-4 py-2 text-right ${LABEL}`}>{c.cols.cost}</th>
                <th className={`px-4 py-2 ${LABEL}`}>{c.cols.started}</th>
              </tr>
            </thead>
            <tbody>
              {campaigns.map((x) => (
                <tr key={x.id} className="border-b border-border last:border-0 hover:bg-background">
                  <td className="px-4 py-2">
                    <Link href={`/campaigns/${x.id}`} className="font-semibold text-blue hover:underline">
                      {x.name}
                    </Link>
                  </td>
                  <td className="px-4 py-2">
                    <CampaignStatusBadge status={x.status} paused={x.paused_reason} />
                  </td>
                  <td className="px-4 py-2 text-right font-mono">{x.counts.sent + x.counts.unknown}</td>
                  <td className="px-4 py-2 text-right font-mono">{x.counts.queued + x.counts.sending}</td>
                  <td className="px-4 py-2 text-right font-mono">{x.counts.skipped + x.counts.failed}</td>
                  <td className="px-4 py-2 text-right font-mono">{moneyText(x.counts.chargedCents)}</td>
                  <td className="whitespace-nowrap px-4 py-2 text-muted">{day(x.started_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
