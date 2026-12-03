'use client'

import Link from 'next/link'
import { useI18n } from '@/lib/i18n/context'
import type { SolPawnLink, TxnKind, TxnRow } from '@/lib/stripe/financials'

/** Shared by the Stripe page and a deposit's page. */

const STATUS_TONE: Record<string, string> = {
  paid: 'bg-success/10 text-success',
  available: 'bg-success/10 text-success',
  in_transit: 'bg-info/10 text-info',
  pending: 'bg-warning/10 text-warning',
  canceled: 'bg-muted/10 text-muted',
  failed: 'bg-danger/10 text-danger',
}

export function StatusPill({ status }: { status: string }) {
  const { t } = useI18n()
  const labels = t.reports.stripe.status as Record<string, string>
  return (
    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_TONE[status] ?? 'bg-muted/10 text-muted'}`}>
      {labels[status] ?? status}
    </span>
  )
}

export function TxnKindLabel({ kind }: { kind: TxnKind }) {
  const { t } = useI18n()
  return <span>{t.reports.stripe.kind[kind]}</span>
}

export function SolPawnCell({ link }: { link: SolPawnLink | undefined }) {
  if (!link) return <span className="text-muted">—</span>
  return (
    <Link href={link.href} className="text-blue hover:text-blue-2 hover:underline">
      {link.label}
    </Link>
  )
}

export function cardText(card: TxnRow['card']): string {
  if (!card) return '—'
  const brand = card.brand ? card.brand.charAt(0).toUpperCase() + card.brand.slice(1) : ''
  return `${brand} ····${card.last4}`.trim()
}
