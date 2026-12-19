'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, ChatText, Copy, Pulse, Storefront, UsersThree } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { shortDate } from '@/lib/format/money'
import { switchTenantAction } from '@/lib/tenant-switch-action'
import { Footer, Modal } from '@/components/pos/Modal'
import type { AdminTenantDetail, ModuleKey } from '@/lib/admin/tenants-server'
import { TENANT_CONTACT_FIELDS } from '@/lib/validations/tenant-profile'
import { ExportJobsPanel } from '@/components/data-export/ExportJobsPanel'
import type { ExportJob } from '@/lib/data-export/server'
import type { TextingView } from '@/lib/twilio/onboarding-server'
import { TextingSetupPanel } from '@/components/admin/TextingSetupPanel'
import { VoiceAnsweringPanel } from '@/components/admin/VoiceAnsweringPanel'
import { RepairPartnersPanel } from '@/components/admin/RepairPartnersPanel'
import type { PartnershipView, StoreChoice } from '@/lib/repair/partners-server'
import type { VoiceAdminView } from '@/lib/voice/calls-server'
import { adminExportDownloadAction, adminRequestExportAction, deleteTenantAction, restoreTenantAction, saveTenantModulesAction, saveTenantProfileAction, setTenantActiveAction } from './actions'
import { followPlanStoreTypeAction, setTenantStoreTypeAction } from './menu/actions'
import { convertToChainAction, copySetupAction } from '../convert-actions'

export type TenantPageTab = 'store' | 'modules' | 'chain' | 'billing' | 'texting' | 'data'

const MODULES: ModuleKey[] = ['has_pawn', 'has_repair', 'has_retail', 'has_firearms']
const inputCls =
  'w-full rounded-xl border bg-background px-4 py-2.5 text-sm text-foreground outline-none transition-colors focus:border-blue'
const cardCls = 'rounded-xl border border-border bg-card p-5'

export default function TenantDetailContent({
  detail,
  tab,
  appUrl,
  exports,
  texting,
  voice,
  repairPartners,
}: {
  /** Repair partners (patches/0334), on the Modules tab. */
  repairPartners: { partnerships: PartnershipView[]; choices: StoreChoice[] } | null
  detail: AdminTenantDetail
  tab: TenantPageTab
  appUrl: string
  /** This store's data exports (patches/0201), loaded on the Data tab. */
  exports: ExportJob[]
  /** "Set up texting" (patches/0301), loaded on the Texting tab. */
  texting: TextingView | null
  /** AI phone answering (patches/0317), on the Modules tab. */
  voice: VoiceAdminView | null
}) {
  const { t } = useI18n()
  const tt = t.admin.tenants
  const tp = tt.page
  const router = useRouter()
  const timeZone = useShopTimeZone()
  const d = detail
  const tn = d.tenant
  const name = tn.dba?.trim() || tn.name
  const subStatus = t.adminDash.subStatus as Record<string, string>
  const roles = t.admin.menuEditor.roles as Record<string, string>
  const errors = tp.errors as Record<string, string>
  const typeLabel = tn.tenant_type === 'chain_hq' ? tt.typeChainHq : tn.tenant_type === 'shop' ? tt.typeShop : tt.typeStandalone
  const storeTypeName = d.storeTypes.find((s) => s.id === tn.store_type_id)?.name ?? null
  const enabledModules = MODULES.filter((m) => tn[m]).map((m) => tp.modules[m])
  const activeStaff = d.members.filter((m) => m.isActive).length

  const [busy, start] = useTransition()
  const [opening, setOpening] = useState(false)
  const [topMsg, setTopMsg] = useState<string | null>(null)
  const [disabling, setDisabling] = useState(false)
  const [typed, setTyped] = useState('')
  const [disableErr, setDisableErr] = useState<string | null>(null)
  // Soft delete (patches/0200): only a disabled store, with a reason.
  const [deleting, setDeleting] = useState(false)
  const [reason, setReason] = useState('')
  const [deleteErr, setDeleteErr] = useState<string | null>(null)

  function softDelete() {
    setDeleteErr(null)
    start(async () => {
      const res = await deleteTenantAction(tn.id, reason)
      if (!res.ok) {
        setDeleteErr(errors[res.error])
        return
      }
      setDeleting(false)
      router.push('/admin/tenants?view=deleted')
    })
  }

  function restore() {
    setTopMsg(null)
    start(async () => {
      const res = await restoreTenantAction(tn.id)
      if (!res.ok) setTopMsg(errors[res.error])
      else router.refresh()
    })
  }

  async function openStore() {
    setOpening(true)
    const res = await switchTenantAction(tn.id)
    if (res.error) {
      setTopMsg(res.error)
      setOpening(false)
      return
    }
    window.location.assign('/dashboard')
  }

  function setActive(active: boolean) {
    setDisableErr(null)
    start(async () => {
      const res = await setTenantActiveAction(tn.id, active, typed)
      if (!res.ok) {
        // Re-enabling a location above the plan (rule 76): the plan's locations, or a billing refusal.
        const limit = /^plan_location_limit:(\d+)$/.exec(res.error)
        const billing = t.planUsers.errors as Record<string, string>
        const text = limit
          ? t.admin.newTenant.planErrors.maxLocations.replace('{count}', limit[1])
          : (errors[res.error] ?? billing[res.error] ?? errors.failed)
        if (active) setTopMsg(text)
        else setDisableErr(text)
        return
      }
      setDisabling(false)
      setTyped('')
      router.refresh()
    })
  }

  const tabs: Array<{ key: TenantPageTab; label: string }> = [
    { key: 'store', label: tp.tabs.store },
    { key: 'modules', label: tp.tabs.modules },
    { key: 'chain', label: tp.tabs.chain },
    { key: 'billing', label: tp.tabs.billing },
    { key: 'texting', label: tp.tabs.texting },
    { key: 'data', label: tp.tabs.data },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4">
        <Link href="/admin/tenants" aria-label={tp.back} className="text-muted transition-colors hover:text-foreground">
          <ArrowLeft size={20} />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-3xl font-bold text-navy">{name}</h1>
          <p className="mt-1 text-sm text-text-secondary">
            {tp.subtitle}
            {tn.dba?.trim() ? ` · ${tn.name}` : ''}
          </p>
        </div>
        {tn.tenant_type !== 'chain_hq' && tn.is_active ? (
          <button
            type="button"
            onClick={openStore}
            disabled={opening}
            className="rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-background disabled:opacity-50"
          >
            {opening ? t.common.opening : tp.openAs}
          </button>
        ) : null}
        {tn.is_active ? (
          <button
            type="button"
            onClick={() => {
              setTyped('')
              setDisableErr(null)
              setDisabling(true)
            }}
            className="rounded-xl border border-danger/30 bg-danger/5 px-4 py-2 text-sm font-semibold text-danger hover:bg-danger/10"
          >
            {tp.disable}
          </button>
        ) : tn.deleted_at ? (
          <button
            type="button"
            onClick={restore}
            disabled={busy}
            className="rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-background disabled:opacity-50"
          >
            {tt.list.restore}
          </button>
        ) : (
          <>
          <button
            type="button"
            onClick={() => {
              setReason('')
              setDeleteErr(null)
              setDeleting(true)
            }}
            className="rounded-xl border border-danger/30 bg-danger/5 px-4 py-2 text-sm font-semibold text-danger hover:bg-danger/10"
          >
            {tp.delete}
          </button>
          <button
            type="button"
            onClick={() => setActive(true)}
            disabled={busy}
            className="rounded-xl border border-success/30 bg-success/5 px-4 py-2 text-sm font-semibold text-success hover:bg-success/10 disabled:opacity-50"
          >
            {busy ? tp.enabling : tp.enable}
          </button>
          </>
        )}
      </div>

      {tn.deleted_at ? (
        <div className="rounded-xl border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
          <span className="font-semibold">{tp.deletedBanner.replace('{date}', shortDate(tn.deleted_at, timeZone))}</span>
          {tn.deleted_reason ? <span className="text-foreground"> — {tn.deleted_reason}</span> : null}
        </div>
      ) : null}

      {topMsg ? <div className="rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">{topMsg}</div> : null}

      {/* At a glance: what this store IS and HAS. */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-background/50 p-3">
        <Pill label={tp.overview.type} value={typeLabel} />
        <Pill label={tp.overview.storeType} value={storeTypeName ?? '—'} />
        <Pill label={tp.overview.plan} value={d.plan ?? tt.list.noPlan} />
        <Pill
          label={tp.overview.status}
          value={d.subscription ? (subStatus[d.subscription.status] ?? d.subscription.status) : '—'}
        />
        <Pill label={tp.overview.staff} value={String(activeStaff)} />
        <div className="flex flex-wrap items-center gap-1.5 pl-1">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-text-secondary">{tp.overview.modules}</span>
          {enabledModules.length ? (
            enabledModules.map((m) => (
              <span key={m} className="rounded-full border border-navy/10 bg-navy/5 px-2 py-0.5 text-[11px] text-navy">
                {m}
              </span>
            ))
          ) : (
            <span className="text-[11px] text-muted">{tp.overview.none}</span>
          )}
        </div>
      </div>

      <nav className="-mb-px flex gap-1 overflow-x-auto border-b border-border">
        {tabs.map((x) => (
          <Link
            key={x.key}
            href={x.key === 'store' ? `/admin/tenants/${tn.id}` : `/admin/tenants/${tn.id}?tab=${x.key}`}
            className={`-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors ${
              tab === x.key ? 'border-gold text-navy' : 'border-transparent text-muted hover:text-navy'
            }`}
          >
            {x.label}
          </Link>
        ))}
      </nav>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {tab === 'store' ? <ProfileCard detail={d} /> : null}
          {tab === 'store' ? <RulesCard detail={d} /> : null}
          {tab === 'modules' ? <ModulesCard detail={d} /> : null}
          {tab === 'modules' && voice ? <VoiceAnsweringPanel tenantId={d.tenant.id} view={voice} /> : null}
          {tab === 'modules' && repairPartners ? (
            <RepairPartnersPanel tenantId={d.tenant.id} partnerships={repairPartners.partnerships} choices={repairPartners.choices} />
          ) : null}
          {tab === 'chain' ? <ChainCard detail={d} /> : null}
          {tab === 'billing' ? <BillingCard detail={d} /> : null}
          {tab === 'texting' ? (
            texting ? (
              <TextingSetupPanel tenantId={tn.id} view={texting} />
            ) : (
              <div className="rounded-xl border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">{tp.texting.unavailable}</div>
            )
          ) : null}
          {tab === 'data' ? (
            <div className="rounded-xl border border-border bg-card p-5">
              <h2 className="mb-1 font-semibold text-navy">{t.dataExport.title}</h2>
              <p className="mb-4 text-sm text-text-secondary">{tp.dataIntro}</p>
              <ExportJobsPanel
                jobs={exports}
                onRequest={() => adminRequestExportAction(tn.id)}
                onDownload={(jobId) => adminExportDownloadAction(tn.id, jobId)}
              />
            </div>
          ) : null}
        </div>

        <aside className="space-y-4">
          <StatusCard detail={d} appUrl={appUrl} typeLabel={typeLabel} />
          <div className={cardCls}>
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-navy">
              <UsersThree size={16} className="text-muted" /> {tp.team.title.replace('{n}', String(d.members.length))}
            </h3>
            {d.members.length === 0 ? (
              <p className="text-sm text-muted">{tp.team.empty}</p>
            ) : (
              <ul className="space-y-2">
                {d.members.map((m) => (
                  <li key={m.userId} className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-foreground">{m.name}</div>
                      <div className="truncate text-xs text-muted">
                        {roles[m.role] ?? (m.role === 'client' ? tp.team.client : m.role)}
                        {m.username ? ` · @${m.username}` : m.email ? ` · ${m.email}` : ''}
                        {m.isActive ? '' : ` · ${tp.team.inactive}`}
                      </div>
                    </div>
                    <span className={`h-2 w-2 shrink-0 rounded-full ${m.isActive ? 'bg-success' : 'bg-danger'}`} />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className={cardCls}>
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-navy">
              <ChatText size={16} className="text-muted" /> {tp.messages.title}
            </h3>
            <dl className="space-y-2 text-sm">
              <Line label={tp.messages.month} value={d.messages.sentMonth} />
              <Line label={tp.messages.all} value={d.messages.sentAll} />
              <Line label={tp.messages.textEmail} value={`${d.messages.textAll.toLocaleString('en-US')} / ${d.messages.emailAll.toLocaleString('en-US')}`} />
              {d.messages.failedAll > 0 ? <Line label={tp.messages.failed} value={d.messages.failedAll} danger /> : null}
            </dl>
          </div>
          <div className={cardCls}>
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-navy">
              <Pulse size={16} className="text-muted" /> {tp.activity.title}
            </h3>
            <dl className="space-y-2 text-sm">
              <Line label={tp.activity.customers} value={d.activity.customers} />
              {tn.has_pawn ? <Line label={tp.activity.openLoans} value={d.activity.openLoans} /> : null}
              {tn.has_repair ? <Line label={tp.activity.openRepairs} value={d.activity.openRepairs} /> : null}
              {tn.has_retail ? <Line label={tp.activity.activeLayaways} value={d.activity.activeLayaways} /> : null}
              {tn.has_retail ? <Line label={tp.activity.sales30} value={d.activity.sales30} /> : null}
            </dl>
          </div>
        </aside>
      </div>

      {deleting ? (
        <Modal title={tp.deleteDialog.title.replace('{name}', name)} onClose={() => setDeleting(false)}>
          <p className="text-sm text-text-secondary">{tp.deleteDialog.body}</p>
          <label className="mt-4 block space-y-1">
            <span className="text-sm font-semibold text-foreground">{tp.deleteDialog.reason}</span>
            <textarea
              value={reason}
              autoFocus
              rows={2}
              maxLength={500}
              onChange={(e) => setReason(e.target.value)}
              className={`${inputCls} border-border`}
            />
          </label>
          {deleteErr ? <p className="mt-2 text-sm text-danger">{deleteErr}</p> : null}
          <Footer>
            <button
              type="button"
              onClick={() => setDeleting(false)}
              className="rounded-xl border border-border bg-card px-4 py-2 text-sm text-foreground hover:bg-background"
            >
              {tp.disableDialog.cancel}
            </button>
            <button
              type="button"
              onClick={softDelete}
              disabled={busy || !reason.trim()}
              className="rounded-xl bg-danger px-4 py-2 text-sm font-bold text-white hover:opacity-90 disabled:opacity-50"
            >
              {busy ? tp.deleteDialog.working : tp.deleteDialog.confirm}
            </button>
          </Footer>
        </Modal>
      ) : null}

      {disabling ? (
        <Modal title={tp.disableDialog.title.replace('{name}', name)} onClose={() => setDisabling(false)}>
          <p className="text-sm text-text-secondary">{tp.disableDialog.body}</p>
          <label className="mt-4 block space-y-1">
            <span className="text-sm font-semibold text-foreground">{tp.disableDialog.typeName}</span>
            <input
              value={typed}
              autoFocus
              onChange={(e) => setTyped(e.target.value)}
              placeholder={name}
              className={`${inputCls} border-border`}
            />
          </label>
          {disableErr ? <p className="mt-2 text-sm text-danger">{disableErr}</p> : null}
          <Footer>
            <button
              type="button"
              onClick={() => setDisabling(false)}
              className="rounded-xl border border-border bg-card px-4 py-2 text-sm text-foreground hover:bg-background"
            >
              {tp.disableDialog.cancel}
            </button>
            <button
              type="button"
              onClick={() => setActive(false)}
              disabled={busy || !typed.trim()}
              className="rounded-xl bg-danger px-4 py-2 text-sm font-bold text-white hover:opacity-90 disabled:opacity-50"
            >
              {busy ? tp.disableDialog.working : tp.disableDialog.confirm}
            </button>
          </Footer>
        </Modal>
      ) : null}
    </div>
  )

}

// ── Side card: status, license key, onboarding link ─────────────────────
function StatusCard({ detail, appUrl, typeLabel }: { detail: AdminTenantDetail; appUrl: string; typeLabel: string }) {
  const { tp, timeZone } = usePageText()
  const s = tp.statusCard
  const [copied, setCopied] = useState(false)
  const key = detail.tenant.license_key
  const onboard = key ? `${appUrl}/onboard?token=${encodeURIComponent(key)}` : null
  return (
    <div className={cardCls}>
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-navy">
        <Storefront size={16} className="text-muted" /> {s.title}
      </h3>
      <dl className="space-y-2 text-sm">
        <div className="flex justify-between gap-2">
          <dt className="text-muted">{s.active}</dt>
          <dd className={`font-semibold ${detail.tenant.is_active ? 'text-success' : 'text-danger'}`}>
            {detail.tenant.is_active ? s.yes : s.no}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted">{s.type}</dt>
          <dd className="font-semibold text-navy">{typeLabel}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted">{s.joined}</dt>
          <dd className="font-mono text-navy">{shortDate(detail.tenant.created_at, timeZone)}</dd>
        </div>
        {key ? (
          <div className="flex justify-between gap-2">
            <dt className="text-muted">{s.license}</dt>
            <dd className="truncate font-mono text-xs text-navy">{key}</dd>
          </div>
        ) : null}
      </dl>
      {onboard ? (
        <div className="mt-3 space-y-1">
          <div className="text-xs font-semibold text-text-secondary">{s.onboard}</div>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-lg border border-border bg-background px-2 py-1 text-[11px]">{onboard}</code>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(onboard).then(() => {
                  setCopied(true)
                  setTimeout(() => setCopied(false), 1500)
                })
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs font-semibold text-foreground hover:bg-background"
            >
              <Copy size={12} /> {copied ? s.copied : s.copy}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

// ── Store tab: name + contact ───────────────────────────────────────────
function ProfileCard({ detail }: { detail: AdminTenantDetail }) {
  const { tp, errors, router } = usePageText()
  const p = tp.profile
  const [state, setState] = useState<{ ok?: boolean; error?: string; fieldErrors?: Record<string, string> }>({})
  const [saving, startSave] = useTransition()
  const labels: Record<(typeof TENANT_CONTACT_FIELDS)[number], string> = {
    name: p.name,
    dba: p.dba,
    email: p.email,
    phone: p.phone,
    address: p.address,
    city: p.city,
    state: p.state,
    zip: p.zip,
    agency_store_id: p.agencyStoreId,
  }
  const err = (k: string) => !!state.fieldErrors?.[k]
  return (
    <form
      className={cardCls}
      onSubmit={(e) => {
        e.preventDefault()
        const fd = new FormData(e.currentTarget)
        const to = String(fd.get('name') ?? '').trim()
        if (to && to !== detail.tenant.name.trim() && !window.confirm(p.renameConfirm.replace('{from}', detail.tenant.name).replace('{to}', to))) return
        setState({})
        startSave(async () => {
          const res = await saveTenantProfileAction(detail.tenant.id, fd)
          setState(res.error ? { error: errors[res.error] } : res.fieldErrors ? { fieldErrors: res.fieldErrors, error: p.invalid } : { ok: true })
          if (res.ok) router.refresh()
        })
      }}
    >
      <h2 className="mb-4 font-semibold text-navy">{p.title}</h2>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {TENANT_CONTACT_FIELDS.map((k) => (
          <label key={k} className={`block space-y-1 ${k === 'address' ? 'sm:col-span-2' : ''}`}>
            <span className="text-sm font-semibold text-text-secondary">{labels[k]}</span>
            <input
              name={k}
              defaultValue={detail.tenant[k] ?? ''}
              required={k === 'name'}
              maxLength={k === 'state' ? 2 : 200}
              type={k === 'email' ? 'email' : 'text'}
              aria-invalid={err(k)}
              className={`${inputCls} ${err(k) ? 'border-danger' : 'border-border'} ${k === 'state' ? 'uppercase' : ''}`}
            />
          </label>
        ))}
        <label className="block space-y-1 sm:col-span-2">
          <span className="text-sm font-semibold text-text-secondary">{p.notes}</span>
          <textarea
            name="notes"
            rows={3}
            maxLength={2000}
            defaultValue={detail.tenant.notes ?? ''}
            className={`${inputCls} ${err('notes') ? 'border-danger' : 'border-border'}`}
          />
          <span className="text-xs text-muted">{p.notesHint}</span>
        </label>
      </div>
      <div className="mt-4 flex items-center gap-3">
        <button
          type="submit"
          disabled={saving}
          className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50"
        >
          {saving ? p.saving : p.save}
        </button>
        {state.ok ? <span className="text-sm text-success">{p.saved}</span> : null}
        {state.error ? <span className="text-sm text-danger">{state.error}</span> : null}
      </div>
    </form>
  )
}

function RulesCard({ detail }: { detail: AdminTenantDetail }) {
  const { tp } = usePageText()
  const r = tp.rules
  return (
    <div className={cardCls}>
      <h2 className="mb-3 font-semibold text-navy">{r.title}</h2>
      <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-muted">{r.jurisdiction}</dt>
          <dd className="font-semibold text-foreground">
            {detail.jurisdictionName ? `${detail.jurisdictionName} (${detail.tenant.jurisdiction_code})` : r.notSet}
          </dd>
        </div>
        <div>
          <dt className="text-muted">{r.timezone}</dt>
          <dd className="font-mono text-foreground">{detail.tenant.timezone}</dd>
        </div>
      </dl>
      <p className="mt-3 text-xs text-muted">{r.where}</p>
    </div>
  )
}

// ── Modules tab ─────────────────────────────────────────────────────────
function ModulesCard({ detail }: { detail: AdminTenantDetail }) {
  const { tt, tp, errors, router } = usePageText()
  const m = tp.modules
  const [vals, setVals] = useState({
    has_pawn: detail.tenant.has_pawn,
    has_repair: detail.tenant.has_repair,
    has_retail: detail.tenant.has_retail,
    has_firearms: detail.tenant.has_firearms,
    share_market_data: detail.tenant.share_market_data,
    has_clienteling: detail.tenant.has_clienteling,
    has_phone_system: detail.tenant.has_phone_system,
    has_social_posting: detail.tenant.has_social_posting,
    has_shipping_labels: detail.tenant.has_shipping_labels,
  })
  const [msg, setMsg] = useState<{ ok: boolean; lines: string[] } | null>(null)
  const [saving, startSave] = useTransition()
  // '' = its own menu, '__plan__' = follow its plan's type (patches/0292), else a type id.
  const savedType = detail.tenant.store_type_follows_plan ? '__plan__' : (detail.tenant.store_type_id ?? '')
  const [typeId, setTypeId] = useState(savedType)
  const [typeMsg, setTypeMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const menuErrors = tt.menuPage.errors as Record<string, string>

  function save() {
    setMsg(null)
    startSave(async () => {
      const res = await saveTenantModulesAction(detail.tenant.id, vals)
      if (res.ok) {
        setMsg({ ok: true, lines: [m.saved] })
        router.refresh()
      } else if (res.error === 'module_in_use') {
        setMsg({
          ok: false,
          lines: [m.inUseIntro, ...Object.entries(res.blockers).map(([k, n]) => m.inUse[k as ModuleKey].replace('{n}', String(n)))],
        })
      } else {
        setMsg({ ok: false, lines: [errors[res.error]] })
      }
    })
  }

  function saveType() {
    setTypeMsg(null)
    startSave(async () => {
      const res =
        typeId === '__plan__'
          ? await followPlanStoreTypeAction(detail.tenant.id)
          : await setTenantStoreTypeAction(detail.tenant.id, typeId || null)
      if (!res.ok) {
        setTypeMsg({ ok: false, text: menuErrors[res.error] ?? errors.failed })
        return
      }
      setTypeMsg({
        ok: true,
        text: res.leftType ? tt.menuPage.typeLeftCopy.replace('{type}', res.leftType) : tt.menuPage.typeSaved,
      })
      router.refresh()
    })
  }

  return (
    <>
      <div className={cardCls}>
        <h2 className="mb-1 font-semibold text-navy">{m.title}</h2>
        <p className="mb-4 text-sm text-text-secondary">{m.intro}</p>
        <div className="grid gap-2.5">
          {MODULES.map((k) => (
            <label key={k} className="flex items-center gap-3 rounded-xl border border-border px-4 py-3 text-sm text-foreground">
              <input
                type="checkbox"
                checked={vals[k]}
                onChange={(e) => setVals({ ...vals, [k]: e.target.checked })}
                className="h-4 w-4"
              />
              {m[k]}
            </label>
          ))}
          <label className="flex items-start gap-3 rounded-xl border border-border px-4 py-3 text-sm text-foreground">
            <input
              type="checkbox"
              checked={vals.share_market_data}
              onChange={(e) => setVals({ ...vals, share_market_data: e.target.checked })}
              className="mt-0.5 h-4 w-4"
            />
            <span>
              {m.share_market_data}
              <span className="block text-xs text-muted">{m.shareHint}</span>
            </span>
          </label>
          <label className="flex items-start gap-3 rounded-xl border border-border px-4 py-3 text-sm text-foreground">
            <input
              type="checkbox"
              checked={vals.has_clienteling}
              onChange={(e) => setVals({ ...vals, has_clienteling: e.target.checked })}
              className="mt-0.5 h-4 w-4"
            />
            <span>
              {m.has_clienteling}
              <span className="block text-xs text-muted">{m.clientelingHint}</span>
            </span>
          </label>
          <label className="flex items-start gap-3 rounded-xl border border-border px-4 py-3 text-sm text-foreground">
            <input
              type="checkbox"
              checked={vals.has_phone_system}
              onChange={(e) => setVals({ ...vals, has_phone_system: e.target.checked })}
              className="mt-0.5 h-4 w-4"
            />
            <span>
              {m.has_phone_system}
              <span className="block text-xs text-muted">{m.phoneSystemHint}</span>
            </span>
          </label>
          <label className="flex items-start gap-3 rounded-xl border border-border px-4 py-3 text-sm text-foreground">
            <input
              type="checkbox"
              checked={vals.has_social_posting}
              onChange={(e) => setVals({ ...vals, has_social_posting: e.target.checked })}
              className="mt-0.5 h-4 w-4"
            />
            <span>
              {m.has_social_posting}
              <span className="block text-xs text-muted">{m.socialPostingHint}</span>
            </span>
          </label>
          <label className="flex items-start gap-3 rounded-xl border border-border px-4 py-3 text-sm text-foreground">
            <input
              type="checkbox"
              checked={vals.has_shipping_labels}
              onChange={(e) => setVals({ ...vals, has_shipping_labels: e.target.checked })}
              className="mt-0.5 h-4 w-4"
            />
            <span>
              {m.has_shipping_labels}
              <span className="block text-xs text-muted">{m.shippingLabelsHint}</span>
            </span>
          </label>
        </div>
        <div className="mt-3 text-xs text-muted">
          {m.police}: <span className="font-mono">{detail.tenant.police_report_format}</span>
        </div>
        {msg ? (
          <div className={`mt-3 space-y-0.5 text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>
            {msg.lines.map((l) => (
              <p key={l}>{l}</p>
            ))}
          </div>
        ) : null}
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="mt-4 rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50"
        >
          {m.save}
        </button>
      </div>

      <div className={cardCls}>
        <h2 className="mb-1 font-semibold text-navy">{m.storeType}</h2>
        <p className="mb-3 text-sm text-text-secondary">{m.storeTypeHint}</p>
        <div className="flex flex-wrap items-center gap-2">
          <select value={typeId} onChange={(e) => setTypeId(e.target.value)} className={`${inputCls} max-w-xs border-border`}>
            <option value="__plan__">
              {m.storeTypeFollowPlan}
              {detail.tenant.store_type_follows_plan && detail.tenant.store_type_id
                ? ` (${detail.storeTypes.find((s) => s.id === detail.tenant.store_type_id)?.name ?? '—'})`
                : ''}
            </option>
            <option value="">{m.storeTypeNone}</option>
            {detail.storeTypes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={saveType}
            disabled={saving || typeId === savedType}
            className="rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-background disabled:opacity-50"
          >
            {tp.profile.save}
          </button>
          <Link href={`/admin/tenants/${detail.tenant.id}/menu`} className="text-sm font-semibold text-blue hover:underline">
            {m.menu}
          </Link>
        </div>
        {typeMsg ? <p className={`mt-2 text-sm ${typeMsg.ok ? 'text-success' : 'text-danger'}`}>{typeMsg.text}</p> : null}
      </div>
    </>
  )
}

// ── Chain tab: where it sits; make a chain; copy setup; add a branch ────
function ChainCard({ detail }: { detail: AdminTenantDetail }) {
  const { tt, tp, router } = usePageText()
  const name = detail.tenant.dba?.trim() || detail.tenant.name
  const c = tp.chain
  const tnn = detail.tenant
  const [hqName, setHqName] = useState(`${name} HQ`)
  const [from, setFrom] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [working, startWork] = useTransition()

  function convert() {
    setMsg(null)
    startWork(async () => {
      const res = await convertToChainAction(tnn.id, hqName)
      if (!res.ok) {
        setMsg({ ok: false, text: tt.convertErrors[res.error] })
        return
      }
      setMsg({ ok: true, text: tt.converted.replace('{name}', name).replace('{hq}', hqName.trim()) })
      router.refresh()
    })
  }

  function copy() {
    if (!from) {
      setMsg({ ok: false, text: tt.copyErrors.invalid })
      return
    }
    setMsg(null)
    startWork(async () => {
      const res = await copySetupAction(from, tnn.id)
      if (!res.ok) {
        setMsg({ ok: false, text: tt.copyErrors[res.error] })
        return
      }
      const parts = Object.entries(res.counts)
        .filter(([, n]) => n > 0)
        .map(([k, n]) => `${n} ${tt.copyCounts[k as keyof typeof tt.copyCounts] ?? k}`)
      setFrom('')
      setMsg({ ok: true, text: `${tt.copied.replace('{name}', name)} ${parts.join(' · ')}` })
      router.refresh()
    })
  }

  return (
    <div className={`${cardCls} space-y-5`}>
      <div>
        <h2 className="mb-1 font-semibold text-navy">{c.title}</h2>
        <p className="text-sm text-text-secondary">
          {tnn.tenant_type === 'chain_hq' ? (
            c.isHq
          ) : tnn.tenant_type === 'shop' && detail.hq ? (
            <>
              {c.isBranch.split('{hq}')[0]}
              <Link href={`/admin/tenants/${detail.hq.id}?tab=chain`} className="font-semibold text-blue hover:underline">
                {detail.hq.name}
              </Link>
              {c.isBranch.split('{hq}')[1]}
            </>
          ) : (
            c.standalone
          )}
        </p>
      </div>

      {tnn.tenant_type === 'chain_hq' ? (
        <div>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-foreground">{c.branches}</h3>
            <Link
              href={`/admin/tenants/new?parent=${tnn.id}`}
              className="rounded-xl border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-background"
            >
              {tt.addBranch}
            </Link>
          </div>
          {detail.branches.length === 0 ? (
            <p className="text-sm text-muted">{c.noBranches}</p>
          ) : (
            <ul className="divide-y divide-border rounded-xl border border-border">
              {detail.branches.map((b) => (
                <li key={b.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
                  <Link href={`/admin/tenants/${b.id}`} className="font-semibold text-foreground hover:underline">
                    {b.name}
                  </Link>
                  {b.isActive ? null : <span className="text-xs text-danger">{c.inactive}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {tnn.tenant_type === 'standalone' && tnn.is_active ? (
        <div className="space-y-3 rounded-xl border border-gold/40 bg-gold/5 p-4">
          <h3 className="font-display text-lg font-bold text-foreground">{tt.makeChainTitle.replace('{name}', name)}</h3>
          <p className="text-sm text-text-secondary">{tt.makeChainBody}</p>
          <label className="block max-w-sm space-y-1">
            <span className="text-xs font-semibold text-text-secondary">{tt.hqName}</span>
            <input value={hqName} maxLength={120} onChange={(e) => setHqName(e.target.value)} className={`${inputCls} border-border`} />
          </label>
          <button
            type="button"
            onClick={convert}
            disabled={working}
            className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
          >
            {working ? tt.converting : tt.convert}
          </button>
        </div>
      ) : null}

      {tnn.tenant_type === 'shop' && detail.siblings.length ? (
        <div className="space-y-3 rounded-xl border border-gold/40 bg-gold/5 p-4">
          <h3 className="font-display text-lg font-bold text-foreground">{tt.copySetupTitle.replace('{name}', name)}</h3>
          <p className="text-sm text-text-secondary">{tt.copySetupBody}</p>
          <label className="block max-w-sm space-y-1">
            <span className="text-xs font-semibold text-text-secondary">{tt.copyFrom}</span>
            <select value={from} onChange={(e) => setFrom(e.target.value)} className={`${inputCls} border-border`}>
              <option value="">—</option>
              {detail.siblings.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={copy}
            disabled={working}
            className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
          >
            {working ? tt.copying : tt.copyGo}
          </button>
        </div>
      ) : null}

      {msg ? <p className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</p> : null}
    </div>
  )
}

// ── Billing tab ─────────────────────────────────────────────────────────
function BillingCard({ detail }: { detail: AdminTenantDetail }) {
  const { t, tp, timeZone, subStatus } = usePageText()
  const b = tp.billing
  const s = detail.subscription
  const cycles = t.settingsHub.billing.cycles as Record<string, string>
  return (
    <div className={cardCls}>
      <h2 className="mb-3 font-semibold text-navy">{b.title}</h2>
      {s ? (
        <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          <Field label={b.plan} value={detail.plan ?? '—'} />
          <Field label={b.status} value={subStatus[s.status] ?? s.status} />
          <Field label={b.cycle} value={cycles[s.billing_cycle] ?? s.billing_cycle} />
          {s.trial_ends_at ? <Field label={b.trialEnds} value={shortDate(s.trial_ends_at, timeZone)} /> : null}
          {s.current_period_end ? <Field label={b.periodEnds} value={shortDate(s.current_period_end, timeZone)} /> : null}
        </dl>
      ) : (
        <p className="text-sm text-muted">{b.none}</p>
      )}
      <Link href="/admin/billing" className="mt-4 inline-block text-sm font-semibold text-blue hover:underline">
        {b.manage}
      </Link>
    </div>
  )
}

/** The words and tools every card of this page uses. */
function usePageText() {
  const { t } = useI18n()
  const tt = t.admin.tenants
  return {
    t,
    tt,
    tp: tt.page,
    errors: tt.page.errors as Record<string, string>,
    router: useRouter(),
    timeZone: useShopTimeZone(),
    subStatus: t.adminDash.subStatus as Record<string, string>,
  }
}

function Pill({ label, value }: { label: string; value: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1">
      <span className="text-[10px] font-semibold uppercase tracking-wider text-text-secondary">{label}</span>
      <span className="text-xs font-bold text-navy">{value}</span>
    </span>
  )
}

function Line({ label, value, danger }: { label: string; value: number | string; danger?: boolean }) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-muted">{label}</dt>
      <dd className={`font-semibold ${danger ? 'text-danger' : 'text-navy'}`}>
        {typeof value === 'number' ? value.toLocaleString('en-US') : value}
      </dd>
    </div>
  )
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted">{label}</dt>
      <dd className="font-semibold text-foreground">{value}</dd>
    </div>
  )
}
