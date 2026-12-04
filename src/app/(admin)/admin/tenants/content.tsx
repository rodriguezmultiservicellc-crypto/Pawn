'use client'

import { Fragment, useState } from 'react'
import Link from 'next/link'
import {
  ArrowElbowDownRight,
  CaretDown,
  CaretRight,
  CreditCard,
  FolderOpen,
  FolderSimple,
  MagnifyingGlass,
  Plus,
  Stack,
  Storefront,
} from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { shortDate } from '@/lib/format/money'
import { switchTenantAction } from '@/lib/tenant-switch-action'
import {
  displayName,
  filterTenants,
  groupChains,
  tabCounts,
  type ActiveFilter,
  type AdminTenantRow,
} from '@/lib/admin/tenant-list'
import type { DeletedTenant, StoreTypeOption } from '@/lib/admin/tenants-server'
import { DeletedStores } from './deleted-stores'

type FlashCreated = { tenantId: string; licenseKey: string; tenantName: string }

export default function TenantsContent({
  rows,
  storeTypes,
  tab,
  flash,
  deleted,
  showDeleted,
}: {
  rows: AdminTenantRow[]
  storeTypes: StoreTypeOption[]
  /** 'all' | 'none' | a store type id (from ?type=). */
  tab: string
  flash: FlashCreated | null
  /** Soft-deleted stores (patches/0200), shown on ?view=deleted with Restore. */
  deleted: DeletedTenant[]
  showDeleted: boolean
}) {
  const { t } = useI18n()
  const tt = t.admin.tenants
  const tl = tt.list
  const timeZone = useShopTimeZone()
  const subStatus = t.adminDash.subStatus as Record<string, string>
  const [search, setSearch] = useState('')
  const [active, setActive] = useState<ActiveFilter>('all')
  // Chains start OPEN (every store in sight); the arrow folds one away.
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [pendingTenantId, setPendingTenantId] = useState<string | null>(null)
  const [openError, setOpenError] = useState<string | null>(null)

  const counts = tabCounts(rows)
  const shown = filterTenants(rows, { tab, search, active })
  const entries = groupChains(rows, shown)
  // A search opens every folder, so a matching branch is never hidden.
  const isOpen = (id: string) => search.trim() !== '' || !collapsed.has(id)
  const toggle = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const typeName = new Map(storeTypes.map((s) => [s.id, s.name]))

  // NEXT_PUBLIC_APP_URL is inlined at build time: the same string on the
  // server and in the browser (no hydration mismatch).
  const origin = process.env.NEXT_PUBLIC_APP_URL ?? ''
  const onboardUrl = flash ? `${origin}/onboard?token=${encodeURIComponent(flash.licenseKey)}` : null

  // Switch the active-store cookie, then a full navigation so getCtx reads it.
  async function openTenant(tenantId: string) {
    setPendingTenantId(tenantId)
    setOpenError(null)
    try {
      const res = await switchTenantAction(tenantId)
      if (res.error) {
        setOpenError(res.error)
        setPendingTenantId(null)
        return
      }
      window.location.assign('/dashboard')
    } catch {
      setOpenError('network_error')
      setPendingTenantId(null)
    }
  }

  const tabs: Array<{ value: string; label: string }> = [
    { value: 'all', label: tl.tabAll },
    ...storeTypes.map((s) => ({ value: s.id, label: s.name })),
    { value: 'none', label: tl.tabNone },
  ]

  const typeLabel = (r: AdminTenantRow) =>
    r.tenant_type === 'chain_hq' ? tt.typeChainHq : r.tenant_type === 'shop' ? tt.typeShop : tt.typeStandalone

  function row(r: AdminTenantRow, opts: { indent?: boolean; chain?: { open: boolean; count: number } } = {}) {
    return (
      <tr key={r.id} className={`border-b border-border last:border-0 hover:bg-background/60 ${opts.indent ? 'bg-background/30' : ''}`}>
        <td className="px-4 py-3">
          <div className={`flex items-center gap-3 ${opts.indent ? 'pl-8' : ''}`}>
            {opts.indent ? <ArrowElbowDownRight size={14} className="-ml-5 shrink-0 text-muted" /> : null}
            {opts.chain ? (
              <button
                type="button"
                onClick={() => toggle(r.id)}
                aria-expanded={opts.chain.open}
                title={opts.chain.open ? tl.collapse : tl.expand}
                className="-ml-1 rounded-md p-1 text-muted hover:bg-background hover:text-foreground"
              >
                {opts.chain.open ? <CaretDown size={14} /> : <CaretRight size={14} />}
              </button>
            ) : null}
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue/10 text-blue">
              {opts.chain ? (opts.chain.open ? <FolderOpen size={18} /> : <FolderSimple size={18} />) : <Storefront size={18} />}
            </span>
            <div className="min-w-0">
              <Link href={`/admin/tenants/${r.id}`} className="font-semibold text-foreground hover:underline">
                {displayName(r)}
              </Link>
              {opts.chain && opts.chain.count > 0 ? (
                <span className="ml-2 rounded-full bg-gold/15 px-1.5 py-0.5 text-[11px] font-semibold text-navy">
                  {tl.branchCount.replace('{n}', String(opts.chain.count))}
                </span>
              ) : null}
              <div className="truncate text-xs text-muted">{r.dba?.trim() ? r.name : (r.email ?? '—')}</div>
            </div>
          </div>
        </td>
        <td className="px-4 py-3 text-sm text-text-secondary">{[r.city, r.state].filter(Boolean).join(', ') || '—'}</td>
        <td className="px-4 py-3">
          <div className="text-sm text-foreground">{typeLabel(r)}</div>
          {r.store_type_id ? (
            <span className="mt-0.5 inline-flex rounded-full bg-navy/5 px-2 py-0.5 text-[11px] font-semibold text-navy">
              {typeName.get(r.store_type_id) ?? '—'}
            </span>
          ) : null}
        </td>
        <td className="px-4 py-3">
          <div className="text-sm text-foreground">{r.plan ?? tl.noPlan}</div>
          {r.subscriptionStatus ? (
            <div className="text-[11px] text-muted">{subStatus[r.subscriptionStatus] ?? r.subscriptionStatus}</div>
          ) : null}
        </td>
        <td className="px-4 py-3">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${
              r.is_active ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger'
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${r.is_active ? 'bg-success' : 'bg-danger'}`} />
            {r.is_active ? tl.active : tl.disabled}
          </span>
        </td>
        <td className="px-4 py-3 font-mono text-xs text-muted">{shortDate(r.created_at, timeZone)}</td>
        <td className="px-4 py-3 text-right">
          <div className="flex items-center justify-end gap-2">
            <Link
              href={`/admin/tenants/${r.id}`}
              className="rounded-lg px-3 py-1.5 text-xs font-semibold text-blue hover:bg-blue/5"
            >
              {tl.view}
            </Link>
            {r.tenant_type !== 'chain_hq' && r.is_active ? (
              <button
                type="button"
                onClick={() => openTenant(r.id)}
                disabled={pendingTenantId === r.id}
                className="rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-background disabled:opacity-50"
              >
                {pendingTenantId === r.id ? t.common.opening : t.common.open}
              </button>
            ) : null}
          </div>
        </td>
      </tr>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold text-navy">{tt.title}</h1>
          <p className="mt-1 text-sm text-text-secondary">{tl.subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/admin/store-types"
            className="inline-flex items-center gap-2 rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-navy hover:bg-background"
          >
            <Stack size={16} /> {tl.storeTypes}
          </Link>
          <Link
            href="/admin/billing"
            className="inline-flex items-center gap-2 rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-navy hover:bg-background"
          >
            <CreditCard size={16} /> {tl.billing}
          </Link>
          <Link
            href="/admin/tenants/new"
            className="inline-flex items-center gap-2 rounded-xl bg-gold px-4 py-2.5 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg"
          >
            <Plus size={16} weight="bold" /> {tt.newTenant}
          </Link>
        </div>
      </div>

      {flash ? (
        <div className="rounded-xl border border-success/40 bg-success/5 p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-success">
                {t.admin.newTenant.successTitle} — {flash.tenantName}
              </div>
              <p className="mt-1 text-sm text-foreground/90">{t.admin.newTenant.successBody}</p>
            </div>
            <button
              type="button"
              onClick={() => openTenant(flash.tenantId)}
              disabled={pendingTenantId === flash.tenantId}
              className="shrink-0 rounded-xl bg-navy px-3 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
            >
              {pendingTenantId === flash.tenantId ? t.common.opening : t.common.open}
            </button>
          </div>
          <div className="mt-3 break-all rounded-xl border border-border bg-card p-3 font-mono text-xs">{onboardUrl}</div>
        </div>
      ) : null}

      {openError ? (
        <div className="rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">{openError}</div>
      ) : null}

      {/* Store-type tabs: links, so the view survives a refresh and the back button. */}
      <nav className="-mb-px flex items-center gap-1 overflow-x-auto border-b border-border">
        {tabs.map((tb) => {
          const on = !showDeleted && tb.value === tab
          return (
            <Link
              key={tb.value}
              href={tb.value === 'all' ? '/admin/tenants' : `/admin/tenants?type=${tb.value}`}
              className={`-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-sm transition-colors ${
                on ? 'border-gold font-bold text-navy' : 'border-transparent font-semibold text-text-secondary hover:text-navy'
              }`}
            >
              {tb.label}
              <span
                className={`ml-2 inline-flex rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${on ? 'bg-gold/15 text-navy' : 'bg-background text-muted'}`}
              >
                {counts.get(tb.value) ?? 0}
              </span>
            </Link>
          )
        })}
        <Link
          href="/admin/tenants?view=deleted"
          className={`-mb-px ml-auto whitespace-nowrap border-b-2 px-4 py-2.5 text-sm transition-colors ${
            showDeleted ? 'border-gold font-bold text-navy' : 'border-transparent font-semibold text-text-secondary hover:text-navy'
          }`}
        >
          {tl.deletedTab}
          <span className="ml-2 inline-flex rounded-full bg-background px-1.5 py-0.5 text-[11px] font-semibold text-muted">{deleted.length}</span>
        </Link>
      </nav>

      {showDeleted ? (
        <DeletedStores stores={deleted} />
      ) : (
      <>
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative max-w-sm flex-1">
          <MagnifyingGlass size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tl.search}
            className="w-full rounded-xl border border-border bg-card py-2.5 pl-9 pr-4 text-sm outline-none focus:border-blue"
          />
        </div>
        <div className="flex gap-1 rounded-xl border border-border bg-card p-1">
          {(['all', 'active', 'disabled'] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setActive(f)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${active === f ? 'bg-navy text-white' : 'text-muted hover:text-foreground'}`}
            >
              {f === 'all' ? tl.filterAll : f === 'active' ? tl.filterActive : tl.filterDisabled}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-left text-sm">
            <thead>
              <tr className="border-b border-border text-xs uppercase tracking-wide text-muted">
                <th className="px-4 py-3 font-semibold">{tl.colStore}</th>
                <th className="px-4 py-3 font-semibold">{tl.colLocation}</th>
                <th className="px-4 py-3 font-semibold">{tl.colType}</th>
                <th className="px-4 py-3 font-semibold">{tl.colPlan}</th>
                <th className="px-4 py-3 font-semibold">{tl.colStatus}</th>
                <th className="px-4 py-3 font-semibold">{tl.colJoined}</th>
                <th className="px-4 py-3" aria-label="actions" />
              </tr>
            </thead>
            <tbody>
              {entries.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-sm text-muted">
                    {rows.length === 0 ? tt.empty : tl.noMatch}
                  </td>
                </tr>
              ) : (
                entries.map((e) => {
                  if (e.kind === 'row') return row(e.row)
                  if (e.kind === 'chain') {
                    const open = isOpen(e.row.id)
                    return (
                      <Fragment key={e.row.id}>
                        {row(e.row, { chain: { open, count: e.branches.length } })}
                        {open ? e.branches.map((b) => row(b, { indent: true })) : null}
                      </Fragment>
                    )
                  }
                  const open = isOpen(e.hqId)
                  return (
                    <Fragment key={`folder-${e.hqId}`}>
                      <tr className="cursor-pointer border-b border-border bg-background/40 hover:bg-background/70" onClick={() => toggle(e.hqId)}>
                        <td colSpan={7} className="px-4 py-3">
                          <div className="flex items-center gap-2 text-sm font-semibold text-navy">
                            {open ? <CaretDown size={14} className="text-muted" /> : <CaretRight size={14} className="text-muted" />}
                            {open ? <FolderOpen size={16} className="text-gold" /> : <FolderSimple size={16} className="text-gold" />}
                            {e.hqName}
                            <span className="rounded-full bg-gold/15 px-1.5 py-0.5 text-[11px] font-semibold text-navy">{e.branches.length}</span>
                          </div>
                        </td>
                      </tr>
                      {open ? e.branches.map((b) => row(b, { indent: true })) : null}
                    </Fragment>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      </>
      )}
    </div>
  )
}
