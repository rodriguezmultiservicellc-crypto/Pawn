'use client'

import { useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { InstagramLogo } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { CAPTION_MAX, CAPTION_VARIABLES, SOCIAL_MODES, buildCaption, type CaptionFacts, type PostStatus, type SocialMode } from '@/lib/social/posts'
import type { PostView, QueueView } from '@/lib/social/posts-server'
import { PostStatusTag, usePostError } from '@/components/social/post-parts'
import { decidePostAction, saveSocialSettingsAction } from '../social-actions'

type Tab = 'waiting' | 'posted' | 'problems'
const TAB_STATUSES: Record<Tab, PostStatus[]> = {
  waiting: ['pending_approval', 'queued', 'publishing'],
  posted: ['posted'],
  problems: ['failed', 'cancelled'],
}

export default function SocialQueueContent({ view, canManage, isOwner }: { view: QueueView; canManage: boolean; isOwner: boolean }) {
  const { t } = useI18n()
  const x = t.socialPosts
  const [tab, setTab] = useState<Tab>('waiting')
  const counts = useMemo(() => {
    const c: Record<Tab, number> = { waiting: 0, posted: 0, problems: 0 }
    for (const p of view.posts) for (const k of Object.keys(TAB_STATUSES) as Tab[]) if (TAB_STATUSES[k].includes(p.status)) c[k]++
    return c
  }, [view.posts])
  const shown = view.posts.filter((p) => TAB_STATUSES[tab].includes(p.status))
  const ch = view.channel

  return (
    <div className="space-y-5">
      <header>
        <Link href="/inventory" className="text-sm font-semibold text-blue hover:underline">
          {t.nav.inventory}
        </Link>
        <h1 className="mt-1 flex items-center gap-2 font-display text-2xl font-bold text-foreground">
          <InstagramLogo size={24} weight="bold" />
          {x.queueTitle}
        </h1>
        <p className="mt-1 max-w-3xl text-sm text-text-secondary">{x.queueSubtitle}</p>
      </header>

      {!ch ? (
        <p className="rounded-xl border border-warning/40 bg-warning/5 px-4 py-3 text-sm">
          {x.notConnected}{' '}
          {isOwner ? (
            <Link href="/settings/social" className="font-semibold text-blue hover:underline">
              {x.connectLink}
            </Link>
          ) : (
            x.askOwner
          )}
        </p>
      ) : ch.status === 'needs_reconnect' ? (
        <p role="alert" className="rounded-xl border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
          {x.needsReconnect}{' '}
          {isOwner ? (
            <Link href="/settings/social" className="font-semibold underline">
              {x.connectLink}
            </Link>
          ) : (
            x.askOwner
          )}
        </p>
      ) : (
        <p className="text-sm text-text-secondary">
          {x.connectedAs.replace('{name}', ch.username ?? '')} · {x.postedToday.replace('{n}', String(view.postedToday))}
        </p>
      )}

      <div role="tablist" className="flex flex-wrap gap-2">
        {(Object.keys(TAB_STATUSES) as Tab[]).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={`rounded-xl border px-4 py-2 text-sm font-semibold transition-colors ${tab === k ? 'border-navy bg-navy text-white' : 'border-border bg-card text-text-secondary hover:text-foreground'}`}
          >
            {x.tabs[k]} ({counts[k]})
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="rounded-xl border border-border bg-card px-4 py-3 text-sm text-text-secondary">{x.emptyTab}</p>
      ) : (
        <div className="space-y-3">
          {shown.map((p) => (
            <PostRow key={p.id} post={p} canManage={canManage} />
          ))}
        </div>
      )}

      {canManage ? <SettingsCard view={view} /> : null}
    </div>
  )
}

function PostRow({ post: p, canManage }: { post: PostView; canManage: boolean }) {
  const { t } = useI18n()
  const x = t.socialPosts
  const router = useRouter()
  const errorText = usePostError()
  const [pending, start] = useTransition()
  const [editing, setEditing] = useState(false)
  const [caption, setCaption] = useState(p.caption)
  const [error, setError] = useState<string | null>(null)
  const canEdit = canManage && (p.status === 'pending_approval' || p.status === 'queued' || p.status === 'failed')

  function run(action: 'approve' | 'edit' | 'cancel' | 'retry', withCaption: boolean) {
    setError(null)
    start(async () => {
      const r = await decidePostAction({ postId: p.id, action, caption: withCaption ? caption : null })
      if (!r.ok) return setError(errorText(r))
      setEditing(false)
      router.refresh()
    })
  }

  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <PostStatusTag status={p.status} />
        <Link href={`/inventory/${p.itemId}`} className="font-semibold text-blue hover:underline">
          {p.itemTitle}
        </Link>
        {p.sku ? <span className="font-mono text-sm text-text-secondary">{p.sku}</span> : null}
        <span className="text-sm text-text-secondary">{p.format === 'carousel' ? x.formatCarousel : x.formatPhoto}</span>
        {p.source === 'auto' ? <span className="rounded-md bg-background px-2 py-0.5 text-xs font-semibold text-text-secondary">{x.autoTag}</span> : null}
        <span className="ml-auto text-sm text-text-secondary">{(p.postedAt ?? p.createdAt).slice(0, 10)}</span>
      </div>
      {editing ? (
        <label className="mt-2 block">
          <span className={`block ${LABEL}`}>{x.caption}</span>
          <textarea value={caption} maxLength={CAPTION_MAX} rows={6} onChange={(e) => setCaption(e.target.value)} className={`${INPUT} mt-1 h-auto py-2`} />
        </label>
      ) : (
        <p className="mt-2 whitespace-pre-line text-sm text-foreground">{p.caption}</p>
      )}
      {p.status === 'failed' || (p.status === 'queued' && p.errorCode) ? (
        <p className="mt-1 text-sm text-danger">
          {x.whyFailed.replace('{n}', String(p.attempts))} {p.errorText ?? p.errorCode ?? ''}
        </p>
      ) : null}
      {p.status === 'cancelled' && p.errorCode ? <p className="mt-1 text-sm text-text-secondary">{(x.cancelReasons as Record<string, string>)[p.errorCode] ?? x.cancelReasons.other}</p> : null}
      {p.permalink ? (
        <a href={p.permalink} target="_blank" rel="noreferrer" className="mt-1 inline-block text-sm font-semibold text-blue hover:underline">
          {x.viewOnInstagram}
        </a>
      ) : null}
      {error ? (
        <p role="alert" className="mt-1 text-sm text-danger">
          {error}
        </p>
      ) : null}
      {canEdit ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {editing ? (
            <>
              <button type="button" disabled={pending} onClick={() => run(p.status === 'pending_approval' ? 'approve' : 'edit', true)} className={`${PRIMARY_BTN} h-9 px-3`}>
                {p.status === 'pending_approval' ? x.saveAndApprove : x.saveCaption}
              </button>
              <button type="button" disabled={pending} onClick={() => setEditing(false)} className={`${OUTLINE_BTN} h-9 px-3`}>
                {x.cancel}
              </button>
            </>
          ) : (
            <>
              {p.status === 'pending_approval' ? (
                <button type="button" disabled={pending} onClick={() => run('approve', false)} className={`${PRIMARY_BTN} h-9 px-3`}>
                  {x.approveBtn}
                </button>
              ) : null}
              {p.status === 'failed' ? (
                <button type="button" disabled={pending} onClick={() => run('retry', false)} className={`${PRIMARY_BTN} h-9 px-3`}>
                  {x.retryBtn}
                </button>
              ) : null}
              <button type="button" disabled={pending} onClick={() => setEditing(true)} className={`${OUTLINE_BTN} h-9 px-3`}>
                {x.editCaptionBtn}
              </button>
              <button type="button" disabled={pending} onClick={() => run('cancel', false)} className={`${OUTLINE_BTN} h-9 px-3`}>
                {x.cancelPostBtn}
              </button>
            </>
          )}
        </div>
      ) : null}
    </div>
  )
}

function SettingsCard({ view }: { view: QueueView }) {
  const { t } = useI18n()
  const x = t.socialPosts
  const router = useRouter()
  const errorText = usePostError()
  const [pending, start] = useTransition()
  const [mode, setMode] = useState<SocialMode>(view.settings.mode)
  const [template, setTemplate] = useState(view.settings.captionTemplate)
  const [includePrice, setIncludePrice] = useState(view.settings.includePrice)
  const [hashtags, setHashtags] = useState(view.settings.hashtags)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  // What a caption looks like with these settings, on a made-up piece.
  const sample: CaptionFacts = x.sample
  const preview = buildCaption(template, sample, { includePrice, hashtags })

  function save() {
    setMsg(null)
    start(async () => {
      const r = await saveSocialSettingsAction({ mode, captionTemplate: template, includePrice, hashtags })
      if (!r.ok) return setMsg({ ok: false, text: errorText(r) })
      setMsg({ ok: true, text: x.settingsSaved })
      router.refresh()
    })
  }

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4">
      <h2 className="font-semibold text-foreground">{x.settingsTitle}</h2>
      <fieldset className="space-y-1 text-sm">
        <legend className={LABEL}>{x.modeLabel}</legend>
        {SOCIAL_MODES.map((m) => (
          <label key={m} className="flex items-start gap-2">
            <input type="radio" name="social-mode" checked={mode === m} onChange={() => setMode(m)} className="mt-1" />
            <span>
              <span className="font-semibold text-foreground">{x.modes[m]}</span>
              <span className="block text-text-secondary">{x.modeHelp[m]}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <label className="block">
          <span className={`block ${LABEL}`}>{x.templateLabel}</span>
          <textarea value={template} maxLength={1500} rows={6} onChange={(e) => setTemplate(e.target.value)} className={`${INPUT} mt-1 h-auto py-2 font-mono text-sm`} />
          <span className="mt-1 block text-xs text-text-secondary">
            {x.templateHelp} {CAPTION_VARIABLES.map((v) => `{${v}}`).join(' ')}
          </span>
        </label>
        <div>
          <span className={`block ${LABEL}`}>{x.previewLabel}</span>
          <p className="mt-1 min-h-[9rem] whitespace-pre-line rounded-md border border-border bg-background p-3 text-sm text-foreground">{preview}</p>
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={includePrice} onChange={(e) => setIncludePrice(e.target.checked)} />
        {x.includePrice}
      </label>
      <label className="block max-w-2xl">
        <span className={`block ${LABEL}`}>{x.hashtagsLabel}</span>
        <input value={hashtags} maxLength={600} onChange={(e) => setHashtags(e.target.value)} placeholder={x.hashtagsPlaceholder} className={`${INPUT} mt-1`} />
        <span className="mt-1 block text-xs text-text-secondary">{x.hashtagsHelp}</span>
      </label>
      {msg ? (
        <p role={msg.ok ? 'status' : 'alert'} className={`text-sm ${msg.ok ? 'font-semibold text-success' : 'text-danger'}`}>
          {msg.text}
        </p>
      ) : null}
      <button type="button" disabled={pending} onClick={save} className={PRIMARY_BTN}>
        {pending ? x.saving : x.saveSettings}
      </button>
    </section>
  )
}
