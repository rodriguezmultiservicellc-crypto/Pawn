'use client'

import Link from 'next/link'
import { useI18n } from '@/lib/i18n/context'
import { shortDateTime } from '@/lib/format/money'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { deviceName } from '@/lib/auth/sign-in-devices'
import { FOCUS, INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'

export type LoginRow = {
  id: string
  when: string
  name: string
  /** @username or email. */
  login: string | null
  superadmin: boolean
  stores: string[]
  userAgent: string | null
  ip: string | null
  endedAt: string | null
  endedReason: string | null
}

type Filters = { q: string; store: string; from: string; to: string }

/** Admin > Login history (patches/0232): the table and its filters. */
export default function LoginHistoryContent({
  rows,
  total,
  page,
  pageSize,
  filters,
  stores,
}: {
  rows: LoginRow[]
  total: number
  page: number
  pageSize: number
  filters: Filters
  stores: Array<{ id: string; name: string }>
}) {
  const { t } = useI18n()
  const h = t.adminLoginHistory
  const tl = t.logins
  const timeZone = useShopTimeZone()
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const TH = 'px-4 py-3 text-left text-xs font-semibold uppercase tracking-[0.08em] text-muted'

  const href = (p: number) => {
    const params = new URLSearchParams()
    for (const [k, v] of Object.entries(filters)) if (v) params.set(k, v)
    if (p > 1) params.set('page', String(p))
    const qs = params.toString()
    return qs ? `/admin/login-history?${qs}` : '/admin/login-history'
  }

  const device = (ua: string | null) => {
    const d = deviceName(ua)
    return d.browser && d.os
      ? tl.deviceOn.replace('{browser}', d.browser).replace('{os}', d.os)
      : (d.browser ?? d.os ?? tl.deviceUnknown)
  }

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display text-2xl font-bold text-foreground">{h.title}</h1>
        <p className="mt-1 text-sm text-muted">{h.subtitle}</p>
      </header>

      {/* A plain GET form: the view lives in the address. */}
      <form method="get" className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className={`mb-1 block ${LABEL}`}>{h.search}</span>
          <input name="q" defaultValue={filters.q} placeholder={h.searchPlaceholder} className={`${INPUT} w-64`} />
        </label>
        <label className="block">
          <span className={`mb-1 block ${LABEL}`}>{h.store}</span>
          <select name="store" defaultValue={filters.store} className={`${INPUT} w-56`}>
            <option value="">{h.allStores}</option>
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={`mb-1 block ${LABEL}`}>{h.from}</span>
          <input type="date" name="from" defaultValue={filters.from} className={`${INPUT} w-40`} />
        </label>
        <label className="block">
          <span className={`mb-1 block ${LABEL}`}>{h.to}</span>
          <input type="date" name="to" defaultValue={filters.to} className={`${INPUT} w-40`} />
        </label>
        <button type="submit" className={`${PRIMARY_BTN} h-11`}>
          {h.apply}
        </button>
        {Object.values(filters).some(Boolean) ? (
          <Link href="/admin/login-history" className={OUTLINE_BTN}>
            {h.clear}
          </Link>
        ) : null}
      </form>

      <p className="text-sm text-muted">{h.count.replace('{n}', total.toLocaleString())}</p>

      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full min-w-[900px] border-collapse text-sm">
          <thead className="bg-background">
            <tr className="border-b border-border">
              <th className={TH}>{h.cols.when}</th>
              <th className={TH}>{h.cols.person}</th>
              <th className={TH}>{h.cols.stores}</th>
              <th className={TH}>{h.cols.device}</th>
              <th className={TH}>{h.cols.ip}</th>
              <th className={TH}>{h.cols.status}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-muted">
                  {h.none}
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id} className="border-b border-border align-top last:border-b-0">
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-foreground">
                    {shortDateTime(r.when, timeZone)}
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-foreground">
                      {r.name}
                      {r.superadmin ? (
                        <span className="ml-2 rounded bg-navy px-1.5 py-0.5 text-[10px] font-bold text-white">ADMIN</span>
                      ) : null}
                    </p>
                    {r.login ? <p className="text-xs text-muted">{r.login}</p> : null}
                  </td>
                  <td className="px-4 py-3 text-xs text-foreground">{r.stores.join(', ') || '—'}</td>
                  <td className="px-4 py-3 text-foreground">{device(r.userAgent)}</td>
                  <td className="px-4 py-3 font-mono text-xs text-muted">{r.ip ?? '—'}</td>
                  <td className="px-4 py-3">
                    {r.endedAt ? (
                      <span className="text-xs text-muted">
                        {(h.reasons as Record<string, string>)[r.endedReason ?? ''] ?? h.reasons.signed_out}
                        <br />
                        <span className="font-mono">{shortDateTime(r.endedAt, timeZone)}</span>
                      </span>
                    ) : (
                      <span className="whitespace-nowrap rounded-full bg-success/10 px-2 py-0.5 text-xs font-semibold text-success">
                        {h.active}
                      </span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {pages > 1 ? (
        <nav className="flex items-center gap-3 text-sm">
          {page > 1 ? (
            <Link href={href(page - 1)} className={`${OUTLINE_BTN} ${FOCUS}`}>
              {h.prev}
            </Link>
          ) : null}
          <span className="text-muted">{h.pageOf.replace('{page}', String(page)).replace('{pages}', String(pages))}</span>
          {page < pages ? (
            <Link href={href(page + 1)} className={`${OUTLINE_BTN} ${FOCUS}`}>
              {h.next}
            </Link>
          ) : null}
        </nav>
      ) : null}
    </div>
  )
}
