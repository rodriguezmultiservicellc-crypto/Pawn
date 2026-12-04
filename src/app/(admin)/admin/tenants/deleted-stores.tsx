'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { shortDate } from '@/lib/format/money'
import type { DeletedTenant } from '@/lib/admin/tenants-server'
import { restoreTenantAction } from './[id]/actions'

/**
 * Admin → Tenants → Deleted (patches/0200): the soft-deleted stores, when and
 * why, with Restore. A restored store comes back DISABLED.
 */
export function DeletedStores({ stores }: { stores: DeletedTenant[] }) {
  const { t } = useI18n()
  const tt = t.admin.tenants
  const tl = tt.list
  const timeZone = useShopTimeZone()
  const router = useRouter()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [, start] = useTransition()
  const typeLabel = (k: DeletedTenant['tenantType']) =>
    k === 'chain_hq' ? tt.typeChainHq : k === 'shop' ? tt.typeShop : tt.typeStandalone

  function restore(s: DeletedTenant) {
    setBusyId(s.id)
    setMsg(null)
    start(async () => {
      const res = await restoreTenantAction(s.id)
      setBusyId(null)
      setMsg(res.ok ? { ok: true, text: tl.restored.replace('{name}', s.name) } : { ok: false, text: tt.page.errors[res.error] })
      if (res.ok) router.refresh()
    })
  }

  return (
    <div className="space-y-3 pt-2">
      <p className="text-sm text-text-secondary">{tl.deletedIntro}</p>
      {msg ? <p className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</p> : null}
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-border text-xs uppercase tracking-wide text-muted">
              <th className="px-4 py-3 font-semibold">{tl.colStore}</th>
              <th className="px-4 py-3 font-semibold">{tl.colType}</th>
              <th className="px-4 py-3 font-semibold">{tl.colDeleted}</th>
              <th className="px-4 py-3 font-semibold">{tl.colReason}</th>
              <th className="px-4 py-3" aria-label="actions" />
            </tr>
          </thead>
          <tbody>
            {stores.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-muted">
                  {tl.deletedEmpty}
                </td>
              </tr>
            ) : (
              stores.map((s) => (
                <tr key={s.id} className="border-b border-border last:border-0">
                  <td className="px-4 py-3">
                    <Link href={`/admin/tenants/${s.id}`} className="font-semibold text-foreground hover:underline">
                      {s.name}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-foreground">{typeLabel(s.tenantType)}</td>
                  <td className="px-4 py-3 font-mono text-xs text-muted">{shortDate(s.deletedAt, timeZone)}</td>
                  <td className="px-4 py-3 text-text-secondary">{s.reason ?? '—'}</td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => restore(s)}
                      disabled={busyId === s.id}
                      className="rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-background disabled:opacity-50"
                    >
                      {busyId === s.id ? tl.restoring : tl.restore}
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
