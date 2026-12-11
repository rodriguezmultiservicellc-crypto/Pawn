'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Eye, EyeSlash, PencilSimple, Plus, Trash } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import {
  TUTORIAL_TOPICS,
  thumbnailUrl,
  youtubeId,
  type TutorialTopic,
  type TutorialVideo,
} from '@/lib/help/tutorials'
import { FOCUS, INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import {
  createTutorialAction,
  removeTutorialAction,
  setTutorialPublishedAction,
  updateTutorialAction,
  type TutorialResult,
} from './actions'

/** The form as typed (sent as a TutorialInput). */
type Form = {
  topic: TutorialTopic
  title_en: string
  title_es: string
  description_en: string
  description_es: string
  video: string
  sort_order: number
  is_published: boolean
}

const EMPTY: Form = {
  topic: 'getting_started',
  title_en: '',
  title_es: '',
  description_en: '',
  description_es: '',
  video: '',
  sort_order: 0,
  is_published: true,
}

function inputOf(v: TutorialVideo): Form {
  return {
    topic: v.topic,
    title_en: v.title_en,
    title_es: v.title_es ?? '',
    description_en: v.description_en ?? '',
    description_es: v.description_es ?? '',
    video: v.youtube_id,
    sort_order: v.sort_order,
    is_published: v.is_published,
  }
}

/** Admin > How-to videos (patches/0233). */
export default function TutorialsAdminContent({ videos }: { videos: TutorialVideo[] }) {
  const { t } = useI18n()
  const a = t.adminTutorials
  const router = useRouter()
  const [pending, start] = useTransition()
  // null = closed; '' = adding; an id = editing that one.
  const [editing, setEditing] = useState<string | null>(null)
  const [form, setForm] = useState<Form>(EMPTY)
  const [removing, setRemoving] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const run = (fn: () => Promise<TutorialResult>, done?: () => void) => {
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

  const openForm = (v: TutorialVideo | null) => {
    setMsg(null)
    setEditing(v ? v.id : '')
    setForm(v ? inputOf(v) : EMPTY)
  }

  const save = () =>
    run(
      () => (editing ? updateTutorialAction(editing, form) : createTutorialAction(form)),
      () => setEditing(null),
    )

  const parsedId = form.video ? youtubeId(form.video) : null
  const byTopic = TUTORIAL_TOPICS.map((topic) => ({ topic, list: videos.filter((v) => v.topic === topic) })).filter(
    (g) => g.list.length > 0,
  )

  const field = (key: keyof Form, label: string, opts?: { area?: boolean; placeholder?: string }) => (
    <label className="block">
      <span className={`mb-1 block ${LABEL}`}>{label}</span>
      {opts?.area ? (
        <textarea
          value={String(form[key])}
          onChange={(e) => setForm({ ...form, [key]: e.target.value })}
          rows={2}
          maxLength={1000}
          className={`${INPUT} h-auto py-2`}
        />
      ) : (
        <input
          value={String(form[key])}
          onChange={(e) => setForm({ ...form, [key]: e.target.value })}
          placeholder={opts?.placeholder}
          maxLength={key === 'video' ? 300 : 160}
          className={INPUT}
        />
      )}
    </label>
  )

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <h1 className="font-display text-2xl font-bold text-foreground">{a.title}</h1>
          <p className="mt-1 text-sm text-muted">{a.subtitle}</p>
        </div>
        {editing === null ? (
          <button type="button" onClick={() => openForm(null)} className={`${PRIMARY_BTN} h-11`}>
            <Plus size={14} weight="bold" />
            {a.add}
          </button>
        ) : null}
      </header>

      {msg ? (
        <p role="status" className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>
          {msg.text}
        </p>
      ) : null}

      {editing !== null ? (
        <section className="space-y-4 rounded-xl border border-border bg-card p-5">
          <h2 className="font-semibold text-foreground">{editing ? a.editTitle : a.addTitle}</h2>
          <div className="grid gap-4 md:grid-cols-[1fr_220px]">
            <div className="space-y-4">
              {field('video', a.video, { placeholder: 'https://www.youtube.com/watch?v=…' })}
              <p className={`text-xs ${form.video && !parsedId ? 'text-danger' : 'text-muted'}`}>
                {form.video && !parsedId ? a.badVideo : a.videoHelp}
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className={`mb-1 block ${LABEL}`}>{a.topic}</span>
                  <select
                    value={form.topic}
                    onChange={(e) => setForm({ ...form, topic: e.target.value as TutorialTopic })}
                    className={INPUT}
                  >
                    {TUTORIAL_TOPICS.map((tp) => (
                      <option key={tp} value={tp}>
                        {t.tutorials.topics[tp]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className={`mb-1 block ${LABEL}`}>{a.order}</span>
                  <input
                    type="number"
                    min={0}
                    max={9999}
                    value={form.sort_order}
                    onChange={(e) => setForm({ ...form, sort_order: Number(e.target.value) || 0 })}
                    className={INPUT}
                  />
                </label>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                {field('title_en', a.titleEn)}
                {field('title_es', a.titleEs)}
                {field('description_en', a.descEn, { area: true })}
                {field('description_es', a.descEs, { area: true })}
              </div>
              <label className="inline-flex items-center gap-2 text-sm text-foreground">
                <input
                  type="checkbox"
                  checked={form.is_published}
                  onChange={(e) => setForm({ ...form, is_published: e.target.checked })}
                  className={`h-4 w-4 accent-navy ${FOCUS}`}
                />
                {a.published}
              </label>
            </div>
            <div>
              {parsedId ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={thumbnailUrl(parsedId)} alt="" className="aspect-video w-full rounded-lg border border-border object-cover" />
              ) : (
                <div className="flex aspect-video w-full items-center justify-center rounded-lg border border-dashed border-border text-xs text-muted">
                  {a.noPreview}
                </div>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={save}
              disabled={pending || !parsedId || !form.title_en.trim()}
              className={`${PRIMARY_BTN} h-11`}
            >
              {pending ? a.saving : a.save}
            </button>
            <button type="button" onClick={() => setEditing(null)} disabled={pending} className={OUTLINE_BTN}>
              {a.cancel}
            </button>
          </div>
        </section>
      ) : null}

      {byTopic.length === 0 ? (
        <p className="rounded-xl border border-border bg-card p-10 text-center text-sm text-muted">{a.none}</p>
      ) : (
        byTopic.map((g) => (
          <section key={g.topic} className="space-y-2">
            <h2 className={LABEL}>{t.tutorials.topics[g.topic]}</h2>
            <ul className="space-y-2">
              {g.list.map((v) => (
                <li key={v.id} className="flex items-center gap-4 rounded-xl border border-border bg-card p-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={thumbnailUrl(v.youtube_id)} alt="" className="aspect-video w-32 shrink-0 rounded-md object-cover" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-foreground">{v.title_en}</p>
                    <p className="truncate text-xs text-muted">{v.title_es || a.noSpanish}</p>
                    <p className="font-mono text-[11px] text-muted">
                      #{v.sort_order} · {v.youtube_id}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${
                      v.is_published ? 'bg-success/10 text-success' : 'bg-border text-muted'
                    }`}
                  >
                    {v.is_published ? a.live : a.draft}
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => run(() => setTutorialPublishedAction(v.id, !v.is_published))}
                      disabled={pending}
                      title={v.is_published ? a.unpublish : a.publish}
                      aria-label={v.is_published ? a.unpublish : a.publish}
                      className={`inline-flex h-9 w-9 items-center justify-center rounded-md text-muted hover:bg-background hover:text-foreground ${FOCUS}`}
                    >
                      {v.is_published ? <EyeSlash size={16} /> : <Eye size={16} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => openForm(v)}
                      disabled={pending}
                      title={a.edit}
                      aria-label={a.edit}
                      className={`inline-flex h-9 w-9 items-center justify-center rounded-md text-muted hover:bg-background hover:text-foreground ${FOCUS}`}
                    >
                      <PencilSimple size={16} />
                    </button>
                    {removing === v.id ? (
                      <button
                        type="button"
                        onClick={() => run(() => removeTutorialAction(v.id), () => setRemoving(null))}
                        disabled={pending}
                        className="rounded-md bg-danger px-2 py-1 text-xs font-semibold text-white"
                      >
                        {a.confirmRemove}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setRemoving(v.id)}
                        disabled={pending}
                        title={a.remove}
                        aria-label={a.remove}
                        className={`inline-flex h-9 w-9 items-center justify-center rounded-md text-danger hover:bg-danger/10 ${FOCUS}`}
                      >
                        <Trash size={16} />
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  )
}
