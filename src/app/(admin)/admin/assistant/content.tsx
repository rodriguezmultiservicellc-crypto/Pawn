'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Check, PencilSimple, Plus, ThumbsDown, Trash, WarningCircle } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { ASSISTANT_MODELS, CAP_RANGE, MEMORY_RANGE } from '@/lib/assistant/config'
import type { AdminAssistant, KnowledgeRow } from '@/lib/assistant/admin-server'
import { FOCUS, INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import {
  markAssistantReviewedAction,
  removeAssistantKnowledgeAction,
  saveAssistantConfigAction,
  saveAssistantKnowledgeAction,
  setStoreAssistantAction,
  type AssistantAdminResult,
} from './actions'

type Tab = 'review' | 'stores' | 'settings' | 'knowledge' | 'guides'
const TABS: ReadonlyArray<Tab> = ['review', 'stores', 'settings', 'knowledge', 'guides']
const CARD = 'rounded-xl border border-border bg-card p-5'

const usd = (n: number | null) => (n === null ? '—' : n < 0.005 && n > 0 ? '< $0.01' : `$${n.toFixed(2)}`)

type KnowledgeForm = { title: string; body: string; is_active: boolean; sort_order: number }
const EMPTY_KNOWLEDGE: KnowledgeForm = { title: '', body: '', is_active: true, sort_order: 0 }

/** Admin > Assistant (patches/0235, CLAUDE.md rule 67). */
export default function AssistantAdminContent({ data }: { data: AdminAssistant }) {
  const { t } = useI18n()
  const a = t.adminAssistant
  const router = useRouter()
  const [tab, setTab] = useState<Tab>('review')
  const [pending, start] = useTransition()
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [config, setConfig] = useState({
    model: data.config.model,
    dailyCap: String(data.config.dailyCap),
    memoryTurns: String(data.config.memoryTurns),
  })
  // null = closed; '' = adding; an id = editing that one.
  const [editing, setEditing] = useState<string | null>(null)
  const [form, setForm] = useState<KnowledgeForm>(EMPTY_KNOWLEDGE)
  const [removing, setRemoving] = useState<string | null>(null)

  const run = (fn: () => Promise<AssistantAdminResult>, done?: () => void) => {
    setMsg(null)
    start(async () => {
      const r = await fn()
      if (!r.ok) {
        setMsg({ ok: false, text: a.errors[r.error] })
        return
      }
      done?.()
      setMsg({ ok: true, text: a.saved })
      router.refresh()
    })
  }

  const openKnowledge = (k: KnowledgeRow | null) => {
    setMsg(null)
    setEditing(k ? k.id : '')
    setForm(k ? { title: k.title, body: k.body, is_active: k.is_active, sort_order: k.sort_order } : EMPTY_KNOWLEDGE)
  }

  const tabCount: Partial<Record<Tab, number>> = {
    review: data.review.length,
    stores: data.stores.filter((s) => s.has_assistant).length,
    knowledge: data.knowledge.length,
    guides: data.guides.length,
  }

  return (
    <div className="space-y-6">
      <header className="max-w-3xl">
        <h1 className="font-display text-2xl font-bold text-foreground">{a.title}</h1>
        <p className="mt-1 text-sm text-muted">{a.subtitle}</p>
      </header>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(
          [
            [a.stats.answers, String(data.totals.answers)],
            [a.stats.unanswered, String(data.totals.unanswered)],
            [a.stats.thumbs, `${data.totals.up} / ${data.totals.down}`],
            [a.stats.cost, usd(data.totals.cost)],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className={CARD}>
            <dt className={LABEL}>{label}</dt>
            <dd className="mt-1 font-mono text-2xl font-semibold text-foreground">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="-mt-3 text-xs text-muted">{a.stats.window}</p>

      <div role="tablist" className="flex flex-wrap gap-1 border-b border-border">
        {TABS.map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => {
              setTab(k)
              setMsg(null)
            }}
            className={`-mb-px rounded-t-md border-b-2 px-4 py-2 text-sm font-semibold ${
              tab === k ? 'border-gold text-foreground' : 'border-transparent text-muted hover:text-foreground'
            } ${FOCUS}`}
          >
            {a.tabs[k]}
            {tabCount[k] !== undefined ? <span className="ml-1.5 font-mono text-xs text-muted">{tabCount[k]}</span> : null}
          </button>
        ))}
      </div>

      {msg ? (
        <p role="status" className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>
          {msg.text}
        </p>
      ) : null}

      {tab === 'review' ? (
        <section className="space-y-3">
          <p className="max-w-3xl text-sm text-text-secondary">{a.review.intro}</p>
          {data.review.length === 0 ? <p className={`${CARD} text-sm text-muted`}>{a.review.empty}</p> : null}
          {data.review.map((r) => (
            <article key={r.id} className={`${CARD} space-y-3`}>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                {r.unanswered ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-warning/10 px-2 py-0.5 font-semibold text-warning">
                    <WarningCircle size={13} weight="bold" />
                    {a.review.unanswered}
                  </span>
                ) : null}
                {r.feedback === -1 ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-danger/10 px-2 py-0.5 font-semibold text-danger">
                    <ThumbsDown size={13} weight="bold" />
                    {a.review.thumbsDown}
                  </span>
                ) : null}
                <span className="font-semibold text-foreground">{r.store}</span>
                <span>{new Date(r.created_at).toLocaleString()}</span>
                {r.page_path ? <span className="font-mono">{r.page_path}</span> : null}
              </div>
              <div>
                <p className={LABEL}>{a.review.asked}</p>
                <p className="mt-1 whitespace-pre-wrap text-sm text-foreground">{r.asked || '—'}</p>
              </div>
              {r.missing_topic ? (
                <div>
                  <p className={LABEL}>{a.review.missing}</p>
                  <p className="mt-1 text-sm text-foreground">{r.missing_topic}</p>
                </div>
              ) : null}
              <details>
                <summary className={`cursor-pointer text-sm font-semibold text-blue ${FOCUS}`}>{a.review.answered}</summary>
                <p className="mt-2 whitespace-pre-wrap rounded-md bg-background p-3 text-sm text-text-secondary">{r.answered}</p>
              </details>
              <p className="text-xs text-muted">
                {a.review.guides}: <span className="font-mono">{r.guides_read.join(', ') || '—'}</span> · {a.review.lookups}:{' '}
                <span className="font-mono">{r.tools_used.join(', ') || '—'}</span>
              </p>
              <button
                type="button"
                disabled={pending}
                onClick={() => run(() => markAssistantReviewedAction(r.id))}
                className={OUTLINE_BTN}
              >
                <Check size={14} weight="bold" />
                {a.review.done}
              </button>
            </article>
          ))}
        </section>
      ) : null}

      {tab === 'stores' ? (
        <section className="space-y-3">
          <p className="max-w-3xl text-sm text-text-secondary">{a.stores.intro}</p>
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left">
                  {[a.stores.store, a.stores.on, a.stats.answers, a.stats.unanswered, a.stats.thumbs, a.stats.cost].map((h) => (
                    <th key={h} className={`px-4 py-3 ${LABEL}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.stores.map((s) => (
                  <tr key={s.id} className="border-b border-border last:border-0">
                    <td className="px-4 py-3 text-foreground">
                      {s.name}
                      {s.is_active ? null : <span className="ml-2 text-xs text-muted">{a.stores.disabled}</span>}
                    </td>
                    <td className="px-4 py-3">
                      <label className="inline-flex items-center gap-2">
                        <input
                          type="checkbox"
                          className="h-4 w-4"
                          checked={s.has_assistant}
                          disabled={pending}
                          onChange={(e) => run(() => setStoreAssistantAction(s.id, e.target.checked))}
                          aria-label={`${a.stores.on}: ${s.name}`}
                        />
                      </label>
                    </td>
                    <td className="px-4 py-3 font-mono">{s.answers30}</td>
                    <td className="px-4 py-3 font-mono">{s.unanswered30}</td>
                    <td className="px-4 py-3 font-mono">
                      {s.up30} / {s.down30}
                    </td>
                    <td className="px-4 py-3 font-mono">{usd(s.cost30)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {tab === 'settings' ? (
        <section className={`${CARD} max-w-xl space-y-4`}>
          <label className="block">
            <span className={`mb-1 block ${LABEL}`}>{a.settings.model}</span>
            <select
              value={config.model}
              disabled={pending}
              onChange={(e) => setConfig({ ...config, model: e.target.value })}
              className={INPUT}
            >
              {ASSISTANT_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label} — {a.settings.price.replace('{in}', String(m.inputPerM)).replace('{out}', String(m.outputPerM))}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-xs text-muted">{a.settings.modelHint}</span>
          </label>
          <label className="block">
            <span className={`mb-1 block ${LABEL}`}>{a.settings.cap}</span>
            <input
              type="number"
              inputMode="numeric"
              min={CAP_RANGE.min}
              max={CAP_RANGE.max}
              value={config.dailyCap}
              disabled={pending}
              onChange={(e) => setConfig({ ...config, dailyCap: e.target.value })}
              className={`${INPUT} font-mono`}
            />
            <span className="mt-1 block text-xs text-muted">{a.settings.capHint}</span>
          </label>
          <label className="block">
            <span className={`mb-1 block ${LABEL}`}>{a.settings.memory}</span>
            <input
              type="number"
              inputMode="numeric"
              min={MEMORY_RANGE.min}
              max={MEMORY_RANGE.max}
              value={config.memoryTurns}
              disabled={pending}
              onChange={(e) => setConfig({ ...config, memoryTurns: e.target.value })}
              className={`${INPUT} font-mono`}
            />
            <span className="mt-1 block text-xs text-muted">{a.settings.memoryHint}</span>
          </label>
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              run(() =>
                saveAssistantConfigAction({
                  model: config.model,
                  dailyCap: Number(config.dailyCap),
                  memoryTurns: Number(config.memoryTurns),
                }),
              )
            }
            className={`${PRIMARY_BTN} h-11`}
          >
            {pending ? a.saving : a.save}
          </button>
        </section>
      ) : null}

      {tab === 'knowledge' ? (
        <section className="space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <p className="max-w-3xl text-sm text-text-secondary">{a.knowledge.intro}</p>
            {editing === null ? (
              <button type="button" onClick={() => openKnowledge(null)} className={`${PRIMARY_BTN} h-11`}>
                <Plus size={14} weight="bold" />
                {a.knowledge.add}
              </button>
            ) : null}
          </div>

          {editing !== null ? (
            <div className={`${CARD} max-w-3xl space-y-4`}>
              <label className="block">
                <span className={`mb-1 block ${LABEL}`}>{a.knowledge.titleField}</span>
                <input
                  value={form.title}
                  maxLength={160}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  className={INPUT}
                />
              </label>
              <label className="block">
                <span className={`mb-1 block ${LABEL}`}>{a.knowledge.body}</span>
                <textarea
                  value={form.body}
                  rows={8}
                  maxLength={6000}
                  onChange={(e) => setForm({ ...form, body: e.target.value })}
                  className={`${INPUT} h-auto py-2`}
                />
                <span className="mt-1 block text-xs text-muted">{a.knowledge.bodyHint}</span>
              </label>
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 text-sm text-foreground">
                  <input
                    type="checkbox"
                    className="h-4 w-4"
                    checked={form.is_active}
                    onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                  />
                  {a.knowledge.active}
                </label>
                <label className="inline-flex items-center gap-2 text-sm text-foreground">
                  {a.knowledge.order}
                  <input
                    type="number"
                    min={0}
                    max={9999}
                    value={form.sort_order}
                    onChange={(e) => setForm({ ...form, sort_order: Number(e.target.value) || 0 })}
                    className={`${INPUT} w-24 font-mono`}
                  />
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={pending || !form.title.trim() || !form.body.trim()}
                  onClick={() => run(() => saveAssistantKnowledgeAction(editing || null, form), () => setEditing(null))}
                  className={`${PRIMARY_BTN} h-11`}
                >
                  {pending ? a.saving : a.save}
                </button>
                <button type="button" disabled={pending} onClick={() => setEditing(null)} className={OUTLINE_BTN}>
                  {a.cancel}
                </button>
              </div>
            </div>
          ) : null}

          {data.knowledge.length === 0 && editing === null ? (
            <p className={`${CARD} text-sm text-muted`}>{a.knowledge.empty}</p>
          ) : null}
          {data.knowledge.map((k) => (
            <article key={k.id} className={`${CARD} space-y-2`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <h3 className="font-semibold text-foreground">
                  {k.title}
                  {k.is_active ? null : <span className="ml-2 text-xs font-normal text-muted">{a.knowledge.off}</span>}
                </h3>
                <div className="flex gap-2">
                  <button type="button" disabled={pending} onClick={() => openKnowledge(k)} className={OUTLINE_BTN}>
                    <PencilSimple size={14} weight="bold" />
                    {a.edit}
                  </button>
                  {removing === k.id ? (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => run(() => removeAssistantKnowledgeAction(k.id), () => setRemoving(null))}
                      className={`${OUTLINE_BTN} border-danger text-danger`}
                    >
                      {a.knowledge.confirmRemove}
                    </button>
                  ) : (
                    <button type="button" disabled={pending} onClick={() => setRemoving(k.id)} className={OUTLINE_BTN}>
                      <Trash size={14} weight="bold" />
                      {a.remove}
                    </button>
                  )}
                </div>
              </div>
              <p className="whitespace-pre-wrap text-sm text-text-secondary">{k.body}</p>
            </article>
          ))}
        </section>
      ) : null}

      {tab === 'guides' ? (
        <section className="space-y-3">
          <p className="max-w-3xl text-sm text-text-secondary">{a.guides.intro}</p>
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {data.guides.map((g) => (
              <li key={g.slug} className="px-4 py-3">
                <p className="text-sm font-semibold text-foreground">
                  {g.title} <span className="ml-1 font-mono text-xs font-normal text-muted">{g.slug}</span>
                </p>
                <p className="mt-0.5 text-sm text-text-secondary">{g.summary}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}
