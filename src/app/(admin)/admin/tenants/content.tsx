'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import type { TenantType } from '@/types/database-aliases'
import { switchTenantAction } from '@/lib/tenant-switch-action'
import { convertToChainAction, copySetupAction } from './convert-actions'

export type TenantRow = {
  id: string
  name: string
  dba: string | null
  tenant_type: TenantType
  has_pawn: boolean
  has_repair: boolean
  has_retail: boolean
  parent_tenant_id: string | null
  is_active: boolean
  created_at: string
}

type FlashCreated = {
  tenantId: string
  licenseKey: string
  tenantName: string
}

export default function TenantsContent({
  tenants,
  flash,
}: {
  tenants: TenantRow[]
  flash: FlashCreated | null
}) {
  const { t } = useI18n()

  const [pendingTenantId, setPendingTenantId] = useState<string | null>(null)
  const [openError, setOpenError] = useState<string | null>(null)
  const router = useRouter()
  const tt = t.admin.tenants
  const nameOf = (id: string | null) => {
    const x = tenants.find((r) => r.id === id)
    return x ? x.dba?.trim() || x.name : ''
  }
  // Rule 51: turning a single store into a chain (patches/0175).
  const [converting, setConverting] = useState<{ id: string; hqName: string } | null>(null)
  const [convertMsg, setConvertMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [convertBusy, startConvert] = useTransition()
  // Rule 51: copy setup from a sister branch (patches/0176).
  const [copyInto, setCopyInto] = useState<{ id: string; from: string } | null>(null)
  const siblingsOf = (id: string) => {
    const me = tenants.find((r) => r.id === id)
    return tenants.filter((r) => r.id !== id && r.tenant_type === 'shop' && !!me?.parent_tenant_id && r.parent_tenant_id === me.parent_tenant_id)
  }
  function copySetup() {
    if (!copyInto?.from) {
      setConvertMsg({ ok: false, text: tt.copyErrors.invalid })
      return
    }
    const job = copyInto
    setConvertMsg(null)
    startConvert(async () => {
      const res = await copySetupAction(job.from, job.id)
      if (!res.ok) {
        setConvertMsg({ ok: false, text: tt.copyErrors[res.error] })
        return
      }
      const parts = Object.entries(res.counts)
        .filter(([, n]) => n > 0)
        .map(([k, n]) => `${n} ${tt.copyCounts[k as keyof typeof tt.copyCounts] ?? k}`)
      setCopyInto(null)
      setConvertMsg({ ok: true, text: `${tt.copied.replace('{name}', nameOf(job.id))} ${parts.join(' · ')}` })
      router.refresh()
    })
  }

  function convert() {
    if (!converting) return
    const shop = converting
    setConvertMsg(null)
    startConvert(async () => {
      const res = await convertToChainAction(shop.id, shop.hqName)
      if (!res.ok) {
        setConvertMsg({ ok: false, text: tt.convertErrors[res.error] })
        return
      }
      setConverting(null)
      setConvertMsg({ ok: true, text: tt.converted.replace('{name}', nameOf(shop.id)).replace('{hq}', shop.hqName.trim()) })
      router.refresh()
    })
  }

  // Build the onboard URL identically on server and client (no `typeof window`
  // branch — that caused a hydration mismatch). NEXT_PUBLIC_APP_URL is
  // inlined at build time, so this resolves to the same string in both
  // render passes.
  const origin = process.env.NEXT_PUBLIC_APP_URL ?? ''
  const onboardUrl = flash
    ? `${origin}/onboard?token=${encodeURIComponent(flash.licenseKey)}`
    : null

  // switchTenantAction then full-page navigate to /dashboard so the
  // new cookie is read by getCtx() on the next request. router.push() doesn't
  // always re-run the proxy + server layout against the new cookie reliably.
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

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="font-display text-2xl font-bold">{t.admin.tenants.title}</h1>
        <Link
          href="/admin/tenants/new"
          className="rounded-md bg-gold px-4 py-2 text-navy font-medium hover:bg-gold-2"
        >
          {t.admin.tenants.newTenant}
        </Link>
      </div>

      {flash ? (
        <div className="rounded-lg border border-success/40 bg-success/5 p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-success">
                {t.admin.newTenant.successTitle} — {flash.tenantName}
              </div>
              <p className="mt-1 text-sm text-foreground/90">
                {t.admin.newTenant.successBody}
              </p>
            </div>
            <button
              type="button"
              onClick={() => openTenant(flash.tenantId)}
              disabled={pendingTenantId === flash.tenantId}
              className="shrink-0 rounded-md bg-navy px-3 py-1.5 text-white text-sm font-medium hover:opacity-90 disabled:opacity-50"
            >
              {pendingTenantId === flash.tenantId
                ? t.common.opening
                : t.common.open}
            </button>
          </div>
          <div className="mt-3 rounded-md bg-card border border-border p-3 font-mono text-xs break-all">
            {onboardUrl}
          </div>
        </div>
      ) : null}

      {openError ? (
        <div className="rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
          {openError}
        </div>
      ) : null}

      {converting ? (
        <div className="space-y-3 rounded-xl border border-gold/40 bg-gold/5 p-4">
          <h2 className="font-display text-lg font-bold text-foreground">
            {tt.makeChainTitle.replace('{name}', nameOf(converting.id))}
          </h2>
          <p className="max-w-2xl text-sm text-text-secondary">{tt.makeChainBody}</p>
          <label className="block max-w-sm">
            <span className="mb-1 block text-xs font-semibold text-text-secondary">{tt.hqName}</span>
            <input
              value={converting.hqName}
              maxLength={120}
              onChange={(e) => setConverting({ ...converting, hqName: e.target.value })}
              className="w-full rounded-xl border border-border bg-card px-3 py-2 text-sm focus:border-blue focus:outline-none"
            />
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={convert}
              disabled={convertBusy}
              className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
            >
              {convertBusy ? tt.converting : tt.convert}
            </button>
            <button
              type="button"
              onClick={() => setConverting(null)}
              disabled={convertBusy}
              className="rounded-xl px-4 py-2 text-sm font-semibold text-muted hover:text-foreground"
            >
              {tt.cancel}
            </button>
          </div>
        </div>
      ) : null}

      {copyInto ? (
        <div className="space-y-3 rounded-xl border border-gold/40 bg-gold/5 p-4">
          <h2 className="font-display text-lg font-bold text-foreground">
            {tt.copySetupTitle.replace('{name}', nameOf(copyInto.id))}
          </h2>
          <p className="max-w-3xl text-sm text-text-secondary">{tt.copySetupBody}</p>
          <label className="block max-w-sm">
            <span className="mb-1 block text-xs font-semibold text-text-secondary">{tt.copyFrom}</span>
            <select
              value={copyInto.from}
              onChange={(e) => setCopyInto({ ...copyInto, from: e.target.value })}
              className="w-full rounded-xl border border-border bg-card px-3 py-2 text-sm focus:border-blue focus:outline-none"
            >
              <option value="">—</option>
              {siblingsOf(copyInto.id).map((r) => (
                <option key={r.id} value={r.id}>{r.dba?.trim() || r.name}</option>
              ))}
            </select>
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={copySetup}
              disabled={convertBusy}
              className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
            >
              {convertBusy ? tt.copying : tt.copyGo}
            </button>
            <button
              type="button"
              onClick={() => setCopyInto(null)}
              disabled={convertBusy}
              className="rounded-xl px-4 py-2 text-sm font-semibold text-muted hover:text-foreground"
            >
              {tt.cancel}
            </button>
          </div>
        </div>
      ) : null}

      {convertMsg ? (
        <div className={`rounded-md border px-3 py-2 text-sm ${convertMsg.ok ? 'border-success/30 bg-success/5 text-success' : 'border-danger/30 bg-danger/5 text-danger'}`}>
          {convertMsg.text}
        </div>
      ) : null}

      {tenants.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-12 text-center">
          <p className="text-muted">{t.admin.tenants.empty}</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">{t.admin.newTenant.name}</th>
                <th className="px-4 py-3 font-medium">
                  {t.admin.tenants.tenantType}
                </th>
                <th className="px-4 py-3 font-medium">
                  {t.admin.tenants.modules}
                </th>
                <th className="px-4 py-3 font-medium">
                  {t.admin.tenants.created}
                </th>
                <th className="px-4 py-3" aria-label="actions" />
              </tr>
            </thead>
            <tbody>
              {tenants.map((tn) => (
                <tr key={tn.id} className="border-b border-border last:border-0">
                  <td className="px-4 py-3">
                    <div className="font-medium text-foreground">{tn.name}</div>
                    {tn.dba ? (
                      <div className="text-xs text-muted">{tn.dba}</div>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 text-foreground">
                    {tn.tenant_type === 'chain_hq'
                      ? t.admin.tenants.typeChainHq
                      : tn.tenant_type === 'shop'
                      ? t.admin.tenants.typeShop
                      : t.admin.tenants.typeStandalone}
                    {tn.tenant_type === 'shop' && tn.parent_tenant_id ? (
                      <div className="text-xs text-muted">{tt.underHq.replace('{hq}', nameOf(tn.parent_tenant_id))}</div>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 text-foreground">
                    <div className="flex flex-wrap gap-1">
                      {tn.has_pawn ? (
                        <ModuleChip label={t.admin.tenants.pawn} />
                      ) : null}
                      {tn.has_repair ? (
                        <ModuleChip label={t.admin.tenants.repair} />
                      ) : null}
                      {tn.has_retail ? (
                        <ModuleChip label={t.admin.tenants.retail} />
                      ) : null}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-muted">
                    {new Date(tn.created_at).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex flex-wrap items-center justify-end gap-2">
                    {tn.tenant_type === 'standalone' && tn.is_active ? (
                      <button
                        type="button"
                        onClick={() => {
                          setConvertMsg(null)
                          setConverting({ id: tn.id, hqName: `${tn.dba?.trim() || tn.name} HQ` })
                        }}
                        className="rounded-md border border-gold/50 bg-gold/10 px-3 py-1 text-sm font-semibold text-navy hover:bg-gold/20"
                      >
                        {tt.makeChain}
                      </button>
                    ) : null}
                    {tn.tenant_type === 'shop' && siblingsOf(tn.id).length ? (
                      <button
                        type="button"
                        onClick={() => {
                          setConvertMsg(null)
                          setConverting(null)
                          setCopyInto({ id: tn.id, from: '' })
                        }}
                        className="rounded-md border border-border bg-card px-3 py-1 text-sm text-foreground hover:bg-background"
                      >
                        {tt.copySetup}
                      </button>
                    ) : null}
                    {/* Which links this store's side menu shows (patches/0178). */}
                    <Link
                      href={`/admin/tenants/${tn.id}/menu`}
                      className="rounded-md border border-border bg-card px-3 py-1 text-sm text-foreground hover:bg-background"
                    >
                      {tt.menuLink}
                    </Link>
                    {tn.tenant_type === 'chain_hq' ? (
                      <Link
                        href={`/admin/tenants/new?parent=${tn.id}`}
                        className="rounded-md border border-border bg-card px-3 py-1 text-sm text-foreground hover:bg-background"
                      >
                        {tt.addBranch}
                      </Link>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => openTenant(tn.id)}
                      disabled={pendingTenantId === tn.id}
                      className="rounded-md border border-border bg-card px-3 py-1 text-sm text-foreground hover:bg-background hover:text-foreground disabled:opacity-50"
                    >
                      {pendingTenantId === tn.id
                        ? t.common.opening
                        : t.common.open}
                    </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function ModuleChip({ label }: { label: string }) {
  return (
    <span className="rounded-full border border-border bg-background px-2 py-0.5 text-xs text-foreground">
      {label}
    </span>
  )
}
