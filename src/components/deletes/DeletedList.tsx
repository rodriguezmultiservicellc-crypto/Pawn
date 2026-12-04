'use client'

// The Deleted list for stock or customers (patches/0159): what was deleted,
// when, by whom, why — and Restore.

import Link from 'next/link'
import { ArrowLeft, MagnifyingGlass } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { RestoreButton } from './RestoreButton'
import { useShopTimeZone } from '@/lib/format/shop-time-context'

export type DeletedRow = {
  id: string
  primary: string
  secondary: string | null
  deletedAt: string
  deletedBy: string | null
  /** A code from INVENTORY_ / CUSTOMER_DELETE_REASONS, or null (before 0159, merges, buy rollbacks). */
  reason: string | null
}

type RestoreState = { ok?: boolean; error?: string }

export function DeletedList({
  kind,
  rows,
  query,
  backHref,
  restoreAction,
}: {
  kind: 'item' | 'customer'
  rows: DeletedRow[]
  query: string
  backHref: string
  restoreAction: (prev: RestoreState, formData: FormData) => Promise<RestoreState>
}) {
  const timeZone = useShopTimeZone()
  const { t, lang } = useI18n()
  const d = t.deletes
  const reasons: Record<string, string> = kind === 'item' ? d.itemReasons : d.customerReasons

  return (
    <div className="space-y-6">
      <Link href={backHref} className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
        <ArrowLeft size={14} weight="bold" />
        {d.backToList}
      </Link>
      <h1 className="font-display text-2xl font-bold text-foreground">
        {kind === 'item' ? d.deletedTitleItems : d.deletedTitleCustomers}
      </h1>

      <form method="get" className="flex max-w-md items-center gap-2">
        <input
          type="search"
          name="q"
          defaultValue={query}
          className="block w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none"
        />
        <button
          type="submit"
          aria-label={t.common.search}
          className="rounded-xl border border-border bg-card p-2 text-foreground hover:bg-background"
        >
          <MagnifyingGlass size={16} weight="bold" />
        </button>
      </form>

      <div className="overflow-hidden rounded-xl border border-border">
        <table className="w-full text-sm">
          <thead className="bg-background text-xs text-muted">
            <tr>
              <th className="px-3 py-2 text-left font-medium" />
              <th className="px-3 py-2 text-left font-medium">{d.deletedOn}</th>
              <th className="px-3 py-2 text-left font-medium">{d.deletedBy}</th>
              <th className="px-3 py-2 text-left font-medium">{d.reasonColumn}</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-border bg-card">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="px-3 py-2">
                  <div className="font-medium text-foreground">{r.primary}</div>
                  {r.secondary ? <div className="text-xs text-muted">{r.secondary}</div> : null}
                </td>
                <td className="px-3 py-2 text-xs text-muted">
                  {new Date(r.deletedAt).toLocaleString(lang === 'es' ? 'es-US' : 'en-US', {
                    timeZone,
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </td>
                <td className="px-3 py-2 text-xs text-muted">{r.deletedBy ?? '—'}</td>
                <td className="px-3 py-2 text-xs text-foreground">
                  {r.reason ? (reasons[r.reason] ?? r.reason) : '—'}
                </td>
                <td className="px-3 py-2 text-right">
                  <RestoreButton id={r.id} action={restoreAction} />
                </td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-sm text-muted">
                  {d.noDeleted}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  )
}
