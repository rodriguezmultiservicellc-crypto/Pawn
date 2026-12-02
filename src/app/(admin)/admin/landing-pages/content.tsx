'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  ArrowSquareOut,
  Check,
  Copy,
  Globe,
  PencilSimple,
  Plus,
  Power,
  Storefront,
  Trash,
} from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import {
  LANDING_CATEGORIES,
  shopPublicPages,
  type LandingCategory,
  type LandingPageInput,
  type ShopForPages,
} from '@/lib/landing-pages/model'
import { CRM_INPUT } from '../crm/LeadForm'
import { deleteLandingPageAction, saveLandingPageAction, setLandingPageActiveAction } from './actions'

export type LandingRow = {
  id: string
  tenant_id: string | null
  label: string
  url: string
  category: LandingCategory
  description: string | null
  is_active: boolean
  sort_order: number
}

const BADGE: Record<LandingCategory, string> = {
  marketing: 'bg-gold/15 text-navy',
  account: 'bg-blue/10 text-blue',
  portal: 'bg-success/10 text-success',
  shop: 'bg-navy/10 text-navy',
  other: 'bg-background text-muted',
}

const EMPTY: LandingPageInput = {
  label: '',
  url: '',
  category: 'marketing',
  tenant_id: null,
  description: '',
  sort_order: 0,
  is_active: true,
}

/** A path on this site → the full link to share. */
function fullUrl(url: string): string {
  return /^https?:\/\//i.test(url) ? url : `${window.location.origin}${url}`
}

export default function LandingPagesContent({ rows, shops }: { rows: LandingRow[]; shops: ShopForPages[] }) {
  const { t } = useI18n()
  const l = t.landingPagesAdmin
  const router = useRouter()
  const [busy, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ id: string | null; values: LandingPageInput } | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  const shopName = useMemo(() => new Map(shops.map((s) => [s.id, s.dba?.trim() || s.name])), [shops])
  const grouped = LANDING_CATEGORIES.map((c) => ({ c, rows: rows.filter((r) => r.category === c) })).filter(
    (g) => g.rows.length > 0,
  )
  const shopPages = shops
    .map((s) => ({ shop: s, pages: shopPublicPages(s) }))
    .filter((x) => x.pages.length > 0)

  function run(fn: () => Promise<{ ok: true } | { ok: false; error: 'invalid' | 'save_failed' }>, after?: () => void) {
    setError(null)
    start(async () => {
      const res = await fn()
      if (!res.ok) {
        setError(l.errors[res.error])
        return
      }
      after?.()
      router.refresh()
    })
  }

  function copy(key: string, url: string) {
    navigator.clipboard
      .writeText(fullUrl(url))
      .then(() => {
        setCopied(key)
        setTimeout(() => setCopied(null), 1500)
      })
      .catch(() => {})
  }

  const LinkTools = ({ k, url }: { k: string; url: string }) => (
    <span className="inline-flex items-center gap-1.5">
      <code className="max-w-[300px] truncate text-xs text-text-secondary" title={url}>{url}</code>
      <button type="button" onClick={() => copy(k, url)} className="text-muted hover:text-navy" title={copied === k ? l.copied : l.copy} aria-label={l.copy}>
        {copied === k ? <Check size={13} className="text-success" /> : <Copy size={13} />}
      </button>
      <a href={url} target="_blank" rel="noopener noreferrer" className="text-muted hover:text-navy" title={l.open} aria-label={l.open}>
        <ArrowSquareOut size={13} />
      </a>
    </span>
  )

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground">{l.title}</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">{l.subtitle}</p>
          <p className="mt-1 text-xs text-muted">
            {l.count.replace('{n}', String(rows.length)).replace('{active}', String(rows.filter((r) => r.is_active).length))}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setEditing({ id: null, values: EMPTY })}
          className="inline-flex items-center gap-2 rounded-xl bg-gold px-4 py-2.5 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg"
        >
          <Plus size={16} weight="bold" /> {l.add}
        </button>
      </header>

      {error ? <div className="rounded-xl border border-danger/30 bg-danger/5 p-3 text-sm text-danger">{error}</div> : null}

      {editing ? (
        <LandingForm
          key={editing.id ?? 'new'}
          initial={editing.values}
          isNew={editing.id === null}
          shops={shops}
          busy={busy}
          onCancel={() => setEditing(null)}
          onSave={(v) => run(() => saveLandingPageAction(editing.id, v), () => setEditing(null))}
        />
      ) : null}

      {rows.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-10 text-center">
          <Globe size={36} className="mx-auto mb-3 text-muted" />
          <p className="text-sm text-muted">{l.empty}</p>
        </div>
      ) : (
        grouped.map(({ c, rows: list }) => (
          <section key={c}>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">
              {l.category[c]} · {list.length}
            </h2>
            <div className="overflow-x-auto rounded-xl border border-border bg-card">
              <table className="w-full min-w-[860px] text-sm">
                <thead>
                  <tr className="border-b border-border bg-background/50 text-left text-[11px] uppercase tracking-wide text-muted">
                    <th className="px-4 py-2.5 font-semibold">{l.colLabel}</th>
                    <th className="px-4 py-2.5 font-semibold">{l.colUrl}</th>
                    <th className="px-4 py-2.5 font-semibold">{l.colShop}</th>
                    <th className="px-4 py-2.5 font-semibold">{l.colStatus}</th>
                    <th className="px-4 py-2.5 text-right font-semibold">{l.colActions}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {list.map((r) => (
                    <tr key={r.id} className={r.is_active ? '' : 'opacity-60'}>
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-foreground">{r.label}</div>
                        {r.description ? <div className="mt-0.5 text-xs text-text-secondary">{r.description}</div> : null}
                      </td>
                      <td className="px-4 py-2.5"><LinkTools k={r.id} url={r.url} /></td>
                      <td className="px-4 py-2.5 text-xs text-text-secondary">
                        {r.tenant_id ? shopName.get(r.tenant_id) ?? '—' : <span className="italic">{l.platformWide}</span>}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className={`inline-flex rounded-md px-2 py-0.5 text-[11px] font-semibold ${BADGE[r.category]}`}>
                          {l.category[r.category]}
                        </span>
                        {!r.is_active ? (
                          <span className="ml-1 inline-flex rounded-md bg-background px-2 py-0.5 text-[11px] font-semibold text-muted">{l.inactive}</span>
                        ) : null}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center justify-end gap-1">
                          <IconBtn
                            title={t.landingPagesAdmin.edit}
                            disabled={busy}
                            onClick={() =>
                              setEditing({
                                id: r.id,
                                values: {
                                  label: r.label,
                                  url: r.url,
                                  category: r.category,
                                  tenant_id: r.tenant_id,
                                  description: r.description ?? '',
                                  sort_order: r.sort_order,
                                  is_active: r.is_active,
                                },
                              })
                            }
                          >
                            <PencilSimple size={15} />
                          </IconBtn>
                          <IconBtn
                            title={r.is_active ? l.deactivate : l.reactivate}
                            disabled={busy}
                            onClick={() => run(() => setLandingPageActiveAction(r.id, !r.is_active))}
                          >
                            <Power size={15} />
                          </IconBtn>
                          <IconBtn
                            title={l.delete}
                            danger
                            disabled={busy}
                            onClick={() => {
                              if (window.confirm(l.confirmDelete.replace('{label}', r.label))) {
                                run(() => deleteLandingPageAction(r.id))
                              }
                            }}
                          >
                            <Trash size={15} />
                          </IconBtn>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))
      )}

      {/* Each shop's store pages, read from its settings */}
      <section>
        <h2 className="flex items-center gap-2 text-sm font-bold text-foreground">
          <Storefront size={16} /> {l.shopPagesTitle}
        </h2>
        <p className="mb-2 mt-1 text-xs text-muted">{l.shopPagesHint}</p>
        {shopPages.length === 0 ? (
          <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted">{l.shopPagesEmpty}</p>
        ) : (
          <div className="divide-y divide-border rounded-xl border border-border bg-card">
            {shopPages.map(({ shop, pages }) => (
              <div key={shop.id} className="px-4 py-3">
                <div className="text-sm font-semibold text-foreground">{shop.dba?.trim() || shop.name}</div>
                <ul className="mt-1.5 grid gap-1.5 sm:grid-cols-2">
                  {pages.map((p) => (
                    <li key={p.kind} className="flex items-center gap-2 text-xs">
                      <span className="w-28 shrink-0 text-text-secondary">{l.kind[p.kind]}</span>
                      <LinkTools k={`${shop.id}:${p.kind}`} url={p.url} />
                      <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${p.live ? 'bg-success/10 text-success' : 'bg-background text-muted'}`}>
                        {p.live ? l.live : l.notLive}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

function IconBtn({
  title,
  danger,
  disabled,
  onClick,
  children,
}: {
  title: string
  danger?: boolean
  disabled?: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={onClick}
      className={`rounded-md p-1.5 disabled:opacity-50 ${danger ? 'text-danger hover:bg-danger/5' : 'text-navy hover:bg-navy/5'}`}
    >
      {children}
    </button>
  )
}

function LandingForm({
  initial,
  isNew,
  shops,
  busy,
  onCancel,
  onSave,
}: {
  initial: LandingPageInput
  isNew: boolean
  shops: ShopForPages[]
  busy: boolean
  onCancel: () => void
  onSave: (v: LandingPageInput) => void
}) {
  const { t } = useI18n()
  const l = t.landingPagesAdmin
  const [v, setV] = useState<LandingPageInput>(initial)
  const set = <K extends keyof LandingPageInput>(k: K, val: LandingPageInput[K]) => setV((p) => ({ ...p, [k]: val }))
  const label = 'mb-1 block text-xs font-semibold text-text-secondary'

  return (
    <form
      className="space-y-4 rounded-xl border border-border bg-card p-5"
      onSubmit={(e) => {
        e.preventDefault()
        onSave(v)
      }}
    >
      <h2 className="font-display text-lg font-bold text-foreground">{isNew ? l.add : l.edit}</h2>
      <div className="grid gap-4 md:grid-cols-2">
        <label className="block">
          <span className={label}>{l.fLabel} *</span>
          <input required maxLength={120} value={v.label} onChange={(e) => set('label', e.target.value)} className={CRM_INPUT} />
        </label>
        <label className="block">
          <span className={label}>{l.fUrl} *</span>
          <input
            required
            maxLength={500}
            value={v.url}
            onChange={(e) => set('url', e.target.value)}
            placeholder="/login · https://…"
            className={`${CRM_INPUT} font-mono`}
          />
          <span className="mt-1 block text-[11px] text-muted">{l.fUrlHint}</span>
        </label>
        <label className="block">
          <span className={label}>{l.fCategory}</span>
          <select value={v.category} onChange={(e) => set('category', e.target.value as LandingCategory)} className={CRM_INPUT}>
            {LANDING_CATEGORIES.map((c) => (
              <option key={c} value={c}>{l.category[c]}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={label}>{l.fSort}</span>
          <input
            type="number"
            value={String(v.sort_order ?? 0)}
            onChange={(e) => set('sort_order', e.target.value === '' ? 0 : Number(e.target.value))}
            className={CRM_INPUT}
          />
          <span className="mt-1 block text-[11px] text-muted">{l.fSortHint}</span>
        </label>
        <label className="block md:col-span-2">
          <span className={label}>{l.fShop}</span>
          <select value={v.tenant_id ?? ''} onChange={(e) => set('tenant_id', e.target.value || null)} className={CRM_INPUT}>
            <option value="">{l.fNoShop}</option>
            {shops.map((s) => (
              <option key={s.id} value={s.id}>{s.dba?.trim() || s.name}</option>
            ))}
          </select>
        </label>
        <label className="block md:col-span-2">
          <span className={label}>{l.fDescription}</span>
          <textarea rows={2} maxLength={500} value={v.description ?? ''} onChange={(e) => set('description', e.target.value)} className={CRM_INPUT} />
        </label>
      </div>
      <label className="inline-flex items-center gap-2 text-sm">
        <input type="checkbox" checked={v.is_active} onChange={(e) => set('is_active', e.target.checked)} className="h-4 w-4 accent-gold" />
        {l.fActive}
      </label>
      <div className="flex justify-end gap-2 border-t border-border pt-3">
        <button type="button" onClick={onCancel} disabled={busy} className="rounded-xl px-4 py-2 text-sm font-semibold text-muted hover:text-foreground disabled:opacity-50">
          {l.cancel}
        </button>
        <button type="submit" disabled={busy} className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50">
          {busy ? l.saving : isNew ? l.create : l.save}
        </button>
      </div>
    </form>
  )
}
