'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Megaphone, PencilSimple, Plus, Trash } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { shortDate } from '@/lib/format/money'
import {
  ANNOUNCEMENT_DISPLAY,
  ANNOUNCEMENT_MODULES,
  ANNOUNCEMENT_PRIORITIES,
  ANNOUNCEMENT_TARGETS,
  announcementState,
  localized,
  type Announcement,
  type AnnouncementInput,
  type AnnouncementModule,
  type AnnouncementState,
} from '@/lib/announcements/model'
import { AnnouncementBody, PRIORITY_STYLE } from '@/components/announcements/AnnouncementView'
import { CRM_INPUT, fromLocalInput, toLocalInput } from '../crm/LeadForm'
import { deleteAnnouncementAction, saveAnnouncementAction, type AnnouncementResult } from './actions'
import { useShopTimeZone } from '@/lib/format/shop-time-context'

type Shop = { id: string; name: string }

const STATE_BADGE: Record<AnnouncementState, string> = {
  live: 'bg-success/10 text-success',
  scheduled: 'bg-info/10 text-info',
  draft: 'bg-background text-muted',
  inactive: 'bg-background text-muted',
  expired: 'bg-background text-muted',
}

const EMPTY: AnnouncementInput = {
  title: '',
  title_es: '',
  body: '',
  body_es: '',
  link_url: '',
  link_label: '',
  link_label_es: '',
  priority: 'info',
  target_type: 'all',
  target_module: null,
  target_tenant_ids: [],
  display_mode: 'banner',
  is_active: true,
  starts_at: '',
  expires_at: '',
}

function toInput(a: Announcement): AnnouncementInput {
  return {
    title: a.title,
    title_es: a.title_es ?? '',
    body: a.body ?? '',
    body_es: a.body_es ?? '',
    link_url: a.link_url ?? '',
    link_label: a.link_label ?? '',
    link_label_es: a.link_label_es ?? '',
    priority: a.priority,
    target_type: a.target_type,
    target_module: a.target_module,
    target_tenant_ids: a.target_tenant_ids,
    display_mode: a.display_mode,
    is_active: a.is_active,
    starts_at: a.starts_at ?? '',
    expires_at: a.expires_at ?? '',
  }
}

export default function AnnouncementsAdminContent({
  list,
  shops,
  readCounts,
}: {
  list: Announcement[]
  shops: Shop[]
  readCounts: Record<string, number>
}) {
  const timeZone = useShopTimeZone()
  const { t, lang } = useI18n()
  const a = t.announcementsAdmin
  const router = useRouter()
  const [busy, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ id: string | null; values: AnnouncementInput } | null>(null)
  // Read the clock once, when the page mounts.
  const [now] = useState(() => new Date().toISOString())
  const shopName = new Map(shops.map((s) => [s.id, s.name]))

  function run(fn: () => Promise<AnnouncementResult>, after?: () => void) {
    setError(null)
    start(async () => {
      const res = await fn()
      if (!res.ok) {
        setError(a.errors[res.error])
        return
      }
      after?.()
      router.refresh()
    })
  }

  function targetSummary(x: Announcement): string {
    if (x.target_type === 'all') return a.targetSummary.all
    if (x.target_type === 'module') return a.targetSummary.module.replace('{module}', x.target_module ? a.module[x.target_module] : '—')
    const names = x.target_tenant_ids.slice(0, 3).map((id) => shopName.get(id) ?? id.slice(0, 6))
    const extra = x.target_tenant_ids.length > 3 ? ` +${x.target_tenant_ids.length - 3}` : ''
    return a.targetSummary.specific.replace('{n}', String(x.target_tenant_ids.length)).replace('{names}', names.join(', ') + extra)
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground">{a.title}</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">{a.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => setEditing({ id: null, values: EMPTY })}
          className="inline-flex items-center gap-2 rounded-xl bg-gold px-4 py-2.5 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg"
        >
          <Plus size={16} weight="bold" /> {a.add}
        </button>
      </header>

      {error ? <div className="rounded-xl border border-danger/30 bg-danger/5 p-3 text-sm text-danger">{error}</div> : null}

      {editing ? (
        <AnnouncementForm
          key={editing.id ?? 'new'}
          initial={editing.values}
          isNew={editing.id === null}
          shops={shops}
          busy={busy}
          onCancel={() => setEditing(null)}
          onSave={(v) => run(() => saveAnnouncementAction(editing.id, v), () => setEditing(null))}
        />
      ) : null}

      {list.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-10 text-center">
          <Megaphone size={36} className="mx-auto mb-3 text-muted" />
          <p className="text-sm text-muted">{a.empty}</p>
        </div>
      ) : (
        <ul className="space-y-3">
          {list.map((x) => {
            const st = announcementState(x, now)
            const s = PRIORITY_STYLE[x.priority]
            const PIcon = s.icon
            const text = localized(x, lang)
            return (
              <li key={x.id} className="rounded-xl border border-border bg-card p-4">
                <div className="flex items-start gap-3">
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${s.box} ${s.text}`}>
                    <PIcon size={16} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex flex-wrap items-center gap-1.5">
                      <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase ${STATE_BADGE[st]}`}>{a.state[st]}</span>
                      <span className="rounded-md bg-background px-1.5 py-0.5 text-[10px] font-semibold text-muted">{a.display[x.display_mode]}</span>
                    </div>
                    <AnnouncementBody
                      priority={x.priority}
                      title={text.title}
                      body={text.body}
                      linkUrl={x.link_url}
                      linkLabel={text.linkLabel}
                      fallbackLinkLabel={t.announcementsStaff.learnMore}
                    />
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                      <span>{targetSummary(x)}</span>
                      <span>{a.created.replace('{date}', shortDate(x.created_at, timeZone))}</span>
                      {x.starts_at ? <span>{a.startsOn.replace('{date}', shortDate(x.starts_at, timeZone))}</span> : null}
                      {x.expires_at ? <span>{a.endsOn.replace('{date}', shortDate(x.expires_at, timeZone))}</span> : null}
                      <span>{a.reads.replace('{n}', String(readCounts[x.id] ?? 0))}</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      title={a.edit}
                      aria-label={a.edit}
                      disabled={busy}
                      onClick={() => setEditing({ id: x.id, values: toInput(x) })}
                      className="rounded-md p-1.5 text-navy hover:bg-navy/5 disabled:opacity-50"
                    >
                      <PencilSimple size={15} />
                    </button>
                    <button
                      type="button"
                      title={a.delete}
                      aria-label={a.delete}
                      disabled={busy}
                      onClick={() => {
                        if (window.confirm(a.confirmDelete.replace('{title}', x.title))) run(() => deleteAnnouncementAction(x.id))
                      }}
                      className="rounded-md p-1.5 text-danger hover:bg-danger/5 disabled:opacity-50"
                    >
                      <Trash size={15} />
                    </button>
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

function AnnouncementForm({
  initial,
  isNew,
  shops,
  busy,
  onCancel,
  onSave,
}: {
  initial: AnnouncementInput
  isNew: boolean
  shops: Shop[]
  busy: boolean
  onCancel: () => void
  onSave: (v: AnnouncementInput) => void
}) {
  const { t, lang } = useI18n()
  const a = t.announcementsAdmin
  const [v, setV] = useState<AnnouncementInput>(initial)
  const [q, setQ] = useState('')
  const set = <K extends keyof AnnouncementInput>(k: K, val: AnnouncementInput[K]) => setV((p) => ({ ...p, [k]: val }))
  const label = 'mb-1 block text-xs font-semibold text-text-secondary'
  const picked = new Set(v.target_tenant_ids)
  const term = q.trim().toLowerCase()
  const shown = term ? shops.filter((s) => s.name.toLowerCase().includes(term)) : shops

  // Preview in the admin's current language, as staff would see it.
  const previewText = localized(
    {
      title: v.title || '…',
      title_es: v.title_es ?? null,
      body: v.body ?? null,
      body_es: v.body_es ?? null,
      link_label: v.link_label ?? null,
      link_label_es: v.link_label_es ?? null,
    } as Announcement,
    lang,
  )
  const ps = PRIORITY_STYLE[v.priority]
  const PIcon = ps.icon

  return (
    <form
      className="space-y-4 rounded-xl border border-border bg-card p-5"
      onSubmit={(e) => {
        e.preventDefault()
        onSave(v)
      }}
    >
      <h2 className="font-display text-lg font-bold text-foreground">{isNew ? a.add : a.edit}</h2>

      <div className="grid gap-4 md:grid-cols-2">
        <label className="block">
          <span className={label}>{a.fTitle} *</span>
          <input required maxLength={200} value={v.title} onChange={(e) => set('title', e.target.value)} className={CRM_INPUT} />
        </label>
        <label className="block">
          <span className={label}>{a.fTitleEs}</span>
          <input maxLength={200} value={v.title_es ?? ''} onChange={(e) => set('title_es', e.target.value)} className={CRM_INPUT} />
        </label>
        <label className="block">
          <span className={label}>{a.fBody}</span>
          <textarea rows={4} maxLength={4000} value={v.body ?? ''} onChange={(e) => set('body', e.target.value)} className={CRM_INPUT} />
        </label>
        <label className="block">
          <span className={label}>{a.fBodyEs}</span>
          <textarea rows={4} maxLength={4000} value={v.body_es ?? ''} onChange={(e) => set('body_es', e.target.value)} className={CRM_INPUT} />
        </label>
      </div>
      <p className="-mt-2 text-[11px] text-muted">{a.esHint}</p>

      <div className="grid gap-4 md:grid-cols-3">
        <label className="block">
          <span className={label}>{a.fLinkUrl}</span>
          <input maxLength={500} value={v.link_url ?? ''} onChange={(e) => set('link_url', e.target.value)} placeholder="https://… · /settings" className={`${CRM_INPUT} font-mono`} />
        </label>
        <label className="block">
          <span className={label}>{a.fLinkLabel}</span>
          <input maxLength={80} value={v.link_label ?? ''} onChange={(e) => set('link_label', e.target.value)} className={CRM_INPUT} />
        </label>
        <label className="block">
          <span className={label}>{a.fLinkLabelEs}</span>
          <input maxLength={80} value={v.link_label_es ?? ''} onChange={(e) => set('link_label_es', e.target.value)} className={CRM_INPUT} />
        </label>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <label className="block">
          <span className={label}>{a.fPriority}</span>
          <select value={v.priority} onChange={(e) => set('priority', e.target.value as AnnouncementInput['priority'])} className={CRM_INPUT}>
            {ANNOUNCEMENT_PRIORITIES.map((p) => (
              <option key={p} value={p}>{a.priority[p]}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={label}>{a.fDisplay}</span>
          <select value={v.display_mode} onChange={(e) => set('display_mode', e.target.value as AnnouncementInput['display_mode'])} className={CRM_INPUT}>
            {ANNOUNCEMENT_DISPLAY.map((d) => (
              <option key={d} value={d}>{a.display[d]}</option>
            ))}
          </select>
        </label>
      </div>

      <div>
        <span className={label}>{a.fTarget}</span>
        <div className="mb-2 flex flex-wrap gap-2">
          {ANNOUNCEMENT_TARGETS.map((tt) => (
            <button
              key={tt}
              type="button"
              onClick={() => set('target_type', tt)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                v.target_type === tt ? 'bg-navy text-white' : 'border border-border bg-background text-muted hover:text-foreground'
              }`}
            >
              {a.target[tt]}
            </button>
          ))}
        </div>
        {v.target_type === 'module' ? (
          <select
            value={v.target_module ?? ''}
            onChange={(e) => set('target_module', (e.target.value || null) as AnnouncementModule | null)}
            className={`${CRM_INPUT} max-w-xs`}
            aria-label={a.fModule}
          >
            <option value="">{a.fModule}…</option>
            {ANNOUNCEMENT_MODULES.map((m) => (
              <option key={m} value={m}>{a.module[m]}</option>
            ))}
          </select>
        ) : null}
        {v.target_type === 'specific' ? (
          <div className="rounded-xl border border-border bg-background p-2">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={a.fShopsSearch} className={`${CRM_INPUT} mb-2`} aria-label={a.fShopsSearch} />
            <div className="max-h-48 overflow-y-auto">
              {shown.map((s) => (
                <label key={s.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-card">
                  <input
                    type="checkbox"
                    checked={picked.has(s.id)}
                    onChange={() =>
                      set('target_tenant_ids', picked.has(s.id) ? v.target_tenant_ids.filter((x) => x !== s.id) : [...v.target_tenant_ids, s.id])
                    }
                    className="h-4 w-4 accent-gold"
                  />
                  {s.name}
                </label>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <label className="block">
          <span className={label}>{a.fStarts}</span>
          <input
            type="datetime-local"
            value={toLocalInput(v.starts_at || null)}
            onChange={(e) => set('starts_at', fromLocalInput(e.target.value) ?? '')}
            className={CRM_INPUT}
          />
        </label>
        <label className="block">
          <span className={label}>{a.fExpires}</span>
          <input
            type="datetime-local"
            value={toLocalInput(v.expires_at || null)}
            onChange={(e) => set('expires_at', fromLocalInput(e.target.value) ?? '')}
            className={CRM_INPUT}
          />
        </label>
      </div>

      <label className="inline-flex items-center gap-2 text-sm">
        <input type="checkbox" checked={v.is_active} onChange={(e) => set('is_active', e.target.checked)} className="h-4 w-4 accent-gold" />
        {a.fActive}
      </label>

      <div>
        <span className={label}>{a.preview}</span>
        <div className={`flex items-start gap-3 rounded-xl border p-4 ${ps.box}`}>
          <PIcon size={18} className={`mt-0.5 shrink-0 ${ps.text}`} />
          <AnnouncementBody
            priority={v.priority}
            title={previewText.title}
            body={previewText.body}
            linkUrl={v.link_url || null}
            linkLabel={previewText.linkLabel}
            fallbackLinkLabel={t.announcementsStaff.learnMore}
          />
        </div>
      </div>

      <div className="flex justify-end gap-2 border-t border-border pt-3">
        <button type="button" onClick={onCancel} disabled={busy} className="rounded-xl px-4 py-2 text-sm font-semibold text-muted hover:text-foreground disabled:opacity-50">
          {a.cancel}
        </button>
        <button type="submit" disabled={busy} className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50">
          {busy ? a.saving : isNew ? a.create : a.save}
        </button>
      </div>
    </form>
  )
}
