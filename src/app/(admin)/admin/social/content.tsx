'use client'

import { useMemo, useRef, useState, useSyncExternalStore, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, ArrowRight, InstagramLogo, Plus, X } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { fitPhotoForUpload } from '@/lib/uploads/fit-photo'
import { PHOTO_ACCEPT } from '@/lib/uploads/mime'
import type { SocialError } from '@/lib/social/channels'
import type { SocialChannelView } from '@/lib/social/channels-server'
import {
  CAPTION_MAX,
  HASHTAG_MAX,
  PLATFORM_PHOTO_MAX,
  PLATFORM_UPLOAD_ERRORS,
  hashtagCount,
  platformPostState,
  type PlatformPostError,
  type PlatformPostState,
  type PlatformUploadError,
} from '@/lib/social/platform'
import type { PlatformPostView, PlatformSocialView } from '@/lib/social/platform-server'
import {
  createPlatformPostAction,
  decidePlatformPostAction,
  disconnectPlatformAccountAction,
  pickPlatformAccountAction,
  removePlatformPhotoAction,
  reschedulePlatformPostAction,
} from './actions'

const START_HREF = '/api/social/instagram/start?for=platform'

// The server draws times in ITS clock; the person reading is somewhere else.
// Times are drawn once the page is live in the browser, in the browser's clock.
const noop = () => () => {}
function useInBrowser(): boolean {
  return useSyncExternalStore(noop, () => true, () => false)
}

function LocalTime({ iso }: { iso: string }) {
  const { lang } = useI18n()
  const live = useInBrowser()
  if (!live) return <time dateTime={iso} />
  return <time dateTime={iso}>{new Date(iso).toLocaleString(lang === 'es' ? 'es-US' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' })}</time>
}

/** A datetime-local value (the browser's own clock) for a moment. */
function localInputValue(ms: number): string {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000)
  return d.toISOString().slice(0, 16)
}

/** What a datetime-local box holds → an ISO moment (null = not a time). */
function isoOfLocal(v: string): string | null {
  const ms = Date.parse(v)
  return v && Number.isFinite(ms) ? new Date(ms).toISOString() : null
}

export default function AdminSocialContent({
  view,
  error,
  connected,
}: {
  view: PlatformSocialView
  error: SocialError | null
  connected: 'connected' | 'reconnected' | 'pick' | null
}) {
  const { t } = useI18n()
  const x = t.adminSocial
  const usable = view.channels.accounts.filter((a) => a.status === 'connected')

  return (
    <div className="max-w-4xl space-y-5">
      <header>
        <h1 className="flex items-center gap-2 font-display text-2xl font-bold text-foreground">
          <InstagramLogo size={24} weight="bold" />
          {x.title}
        </h1>
        <p className="mt-1 text-sm text-text-secondary">{x.subtitle}</p>
      </header>

      {error ? (
        <p role="alert" className="rounded-xl border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
          {x.accountErrors[error]}
        </p>
      ) : connected ? (
        <p role="status" className="rounded-xl border border-success/40 bg-success/5 px-4 py-3 text-sm font-semibold text-success">
          {connected === 'pick' ? x.pickNow : x.reconnectedOk}
        </p>
      ) : null}

      <AccountsCard view={view} />
      {view.channels.configured && !view.publishReady ? (
        <p className="rounded-xl border border-warning/40 bg-warning/5 px-4 py-3 text-sm text-foreground">{x.publishNotReady}</p>
      ) : null}
      {usable.length > 0 ? <Composer accounts={usable} /> : null}
      <PostsCard posts={view.posts} nowMs={view.loadedAtMs} />
    </div>
  )
}

// ── Accounts ─────────────────────────────────────────────────────────────────

function AccountsCard({ view }: { view: PlatformSocialView }) {
  const { t } = useI18n()
  const x = t.adminSocial
  const router = useRouter()
  const [pending, start] = useTransition()
  const [failed, setFailed] = useState<SocialError | null>(null)
  const [confirming, setConfirming] = useState<string | null>(null)
  const { configured, accounts, pending: waiting } = view.channels

  function run(fn: () => Promise<{ ok: true } | { ok: false; error: SocialError }>) {
    setFailed(null)
    start(async () => {
      const r = await fn()
      if (!r.ok) return setFailed(r.error)
      setConfirming(null)
      router.replace('/admin/social')
      router.refresh()
    })
  }

  return (
    <section className="rounded-xl border border-border bg-card p-5">
      <h2 className="font-semibold text-foreground">{x.accountsTitle}</h2>
      {failed ? (
        <p role="alert" className="mt-2 text-sm text-danger">
          {x.accountErrors[failed]}
        </p>
      ) : null}

      {!configured ? (
        <p className="mt-2 text-sm text-text-secondary">{x.notSetUp}</p>
      ) : (
        <div className="mt-3 space-y-4">
          {waiting ? (
            <div className="rounded-md border border-gold/50 bg-gold/5 p-3">
              <h3 className="text-sm font-semibold text-foreground">{x.pickTitle}</h3>
              <p className="mt-1 text-sm text-text-secondary">{x.pickHelp}</p>
              <ul className="mt-2 divide-y divide-border">
                {waiting.pending.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                    <span className="font-semibold text-foreground">@{a.username}</span>
                    <button type="button" disabled={pending} onClick={() => run(() => pickPlatformAccountAction(waiting.id, a.id))} className={`${PRIMARY_BTN} h-9 px-3 text-sm`}>
                      {pending ? x.saving : x.pickBtn}
                    </button>
                  </li>
                ))}
              </ul>
              <button type="button" disabled={pending} onClick={() => run(() => disconnectPlatformAccountAction(waiting.id))} className={`${OUTLINE_BTN} mt-2 h-9 px-3`}>
                {x.cancelPick}
              </button>
            </div>
          ) : null}

          {accounts.length === 0 && !waiting ? <p className="text-sm text-text-secondary">{x.noAccounts}</p> : null}
          <ul className="space-y-3">
            {accounts.map((a) => (
              <AccountRow
                key={a.id}
                account={a}
                pending={pending}
                confirming={confirming === a.id}
                onAsk={() => setConfirming(a.id)}
                onKeep={() => setConfirming(null)}
                onDisconnect={() => run(() => disconnectPlatformAccountAction(a.id))}
              />
            ))}
          </ul>

          <div>
            {/* A plain link: the sign-in leaves Sol and comes back to the callback. */}
            <a href={START_HREF} className={`${accounts.length ? OUTLINE_BTN : `${PRIMARY_BTN} h-11`} inline-flex items-center gap-2`}>
              <InstagramLogo size={18} weight="bold" />
              {accounts.length ? x.connectAnotherBtn : x.connectBtn}
            </a>
            <p className="mt-2 text-sm text-text-secondary">{x.connectHelp}</p>
          </div>
        </div>
      )}
    </section>
  )
}

function AccountRow({
  account: a,
  pending,
  confirming,
  onAsk,
  onKeep,
  onDisconnect,
}: {
  account: SocialChannelView
  pending: boolean
  confirming: boolean
  onAsk: () => void
  onKeep: () => void
  onDisconnect: () => void
}) {
  const { t } = useI18n()
  const x = t.adminSocial
  return (
    <li className="rounded-md border border-border p-3">
      <div className="flex flex-wrap items-center gap-3">
        {a.pictureUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- the account's own picture on Meta's CDN
          <img src={a.pictureUrl} alt="" referrerPolicy="no-referrer" className="h-11 w-11 rounded-full border border-border object-cover" />
        ) : (
          <span className="flex h-11 w-11 items-center justify-center rounded-full border border-border bg-background">
            <InstagramLogo size={20} />
          </span>
        )}
        <div>
          <div className="font-semibold text-foreground">@{a.username}</div>
          {a.connectedAt ? <div className="text-sm text-text-secondary">{x.connectedOn.replace('{d}', a.connectedAt.slice(0, 10))}</div> : null}
        </div>
        <span className={`ml-auto rounded-md px-2 py-0.5 text-xs font-semibold ${a.status === 'connected' ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger'}`}>
          {a.status === 'connected' ? x.statusConnected : x.statusNeedsReconnect}
        </span>
      </div>
      {a.status === 'needs_reconnect' ? (
        <div className="mt-2 rounded-md border border-danger/30 bg-danger/5 p-3 text-sm">
          <p className="text-danger">{x.needsReconnectHelp}</p>
          <a href={START_HREF} className={`${PRIMARY_BTN} mt-2 inline-flex h-9 items-center px-3 text-sm`}>
            {x.reconnectBtn}
          </a>
        </div>
      ) : null}
      {a.tokenExpiresAt ? <p className="mt-2 text-sm text-warning">{x.expiresOn.replace('{d}', a.tokenExpiresAt.slice(0, 10))}</p> : null}
      <div className="mt-2">
        {!confirming ? (
          <button type="button" onClick={onAsk} className={`${OUTLINE_BTN} h-9 px-3`}>
            {x.disconnectBtn}
          </button>
        ) : (
          <div className="rounded-md border border-border bg-background p-3 text-sm">
            <p className="text-foreground">{x.disconnectConfirm.replace('{name}', a.username ?? '')}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" disabled={pending} onClick={onDisconnect} className={`${OUTLINE_BTN} h-9 px-3 text-danger`}>
                {pending ? x.saving : x.disconnectBtn}
              </button>
              <button type="button" disabled={pending} onClick={onKeep} className={`${OUTLINE_BTN} h-9 px-3`}>
                {x.keep}
              </button>
            </div>
          </div>
        )}
      </div>
    </li>
  )
}

// ── The composer ─────────────────────────────────────────────────────────────

type Photo = { key: string; preview: string; path: string | null; state: 'uploading' | 'ready' | 'error'; error?: PlatformUploadError }

function Composer({ accounts }: { accounts: SocialChannelView[] }) {
  const { t } = useI18n()
  const x = t.adminSocial
  const router = useRouter()
  const [pending, start] = useTransition()
  const fileInput = useRef<HTMLInputElement>(null)
  const [channelId, setChannelId] = useState(accounts[0].id)
  const [photos, setPhotos] = useState<Photo[]>([])
  const [caption, setCaption] = useState('')
  const [later, setLater] = useState(false)
  const [at, setAt] = useState('')
  // One id per press of Post: pressed twice, it is still one post.
  const [clientKey, setClientKey] = useState(() => crypto.randomUUID())
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const account = accounts.find((a) => a.id === channelId) ?? accounts[0]
  const ready = photos.filter((p) => p.state === 'ready' && p.path)
  const uploading = photos.some((p) => p.state === 'uploading')
  const tags = hashtagCount(caption)
  const when = later ? isoOfLocal(at) : null
  const canPost =
    !pending && !uploading && ready.length >= 1 && ready.length === photos.length && caption.trim().length >= 1 && caption.length <= CAPTION_MAX && tags <= HASHTAG_MAX && (!later || when !== null)

  async function addFiles(list: FileList | null) {
    const picked = list ? Array.from(list) : []
    if (fileInput.current) fileInput.current.value = ''
    const room = PLATFORM_PHOTO_MAX - photos.length
    if (picked.length === 0 || room <= 0) return
    setMsg(picked.length > room ? { ok: false, text: x.tooManyPhotos.replace('{max}', String(PLATFORM_PHOTO_MAX)) } : null)
    // One at a time: each photo is its own small request.
    for (const original of picked.slice(0, room)) {
      const file = await fitPhotoForUpload(original)
      const key = crypto.randomUUID()
      setPhotos((cur) => [...cur, { key, preview: URL.createObjectURL(file), path: null, state: 'uploading' }])
      let result: { path: string } | { error: PlatformUploadError }
      try {
        const body = new FormData()
        body.append('file', file)
        const res = await fetch('/api/admin/social/photo', { method: 'POST', body })
        const json = (await res.json().catch(() => null)) as { ok?: boolean; path?: string; error?: string } | null
        if (json?.ok && typeof json.path === 'string') result = { path: json.path }
        else result = { error: (PLATFORM_UPLOAD_ERRORS as ReadonlyArray<string>).includes(json?.error ?? '') ? (json?.error as PlatformUploadError) : res.status === 413 ? 'too_large' : 'failed' }
      } catch {
        result = { error: 'failed' }
      }
      setPhotos((cur) => cur.map((p) => (p.key !== key ? p : 'path' in result ? { ...p, path: result.path, state: 'ready' } : { ...p, state: 'error', error: result.error })))
    }
  }

  function remove(p: Photo) {
    setPhotos((cur) => cur.filter((q) => q.key !== p.key))
    URL.revokeObjectURL(p.preview)
    if (p.path) void removePlatformPhotoAction(p.path)
  }

  function move(i: number, by: -1 | 1) {
    setPhotos((cur) => {
      const j = i + by
      if (j < 0 || j >= cur.length) return cur
      const next = [...cur]
      ;[next[i], next[j]] = [next[j], next[i]]
      return next
    })
  }

  function post() {
    setMsg(null)
    start(async () => {
      const r = await createPlatformPostAction({ channelId: account.id, caption, paths: ready.map((p) => p.path as string), when, clientKey })
      if (!r.ok) return setMsg({ ok: false, text: x.postErrors[r.error] })
      for (const p of photos) URL.revokeObjectURL(p.preview)
      setPhotos([])
      setCaption('')
      setLater(false)
      setAt('')
      setClientKey(crypto.randomUUID())
      setMsg({ ok: true, text: r.scheduledFor ? x.scheduledOk : x.postedOk })
      router.refresh()
    })
  }

  return (
    <section className="rounded-xl border border-border bg-card p-5">
      <h2 className="font-semibold text-foreground">{x.composeTitle}</h2>
      <div className="mt-3 space-y-4">
        {accounts.length > 1 ? (
          <label className="block">
            <span className={LABEL}>{x.accountLabel}</span>
            <select value={account.id} onChange={(e) => setChannelId(e.target.value)} className={`${INPUT} mt-1 max-w-xs`}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  @{a.username}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className="text-sm text-text-secondary">{x.postingAs.replace('{name}', account.username ?? '')}</p>
        )}

        <div>
          <span className={LABEL}>{x.photosLabel}</span>
          <p className="mt-1 text-sm text-text-secondary">{x.photosHelp.replace('{max}', String(PLATFORM_PHOTO_MAX))}</p>
          <ul className="mt-2 flex flex-wrap gap-3">
            {photos.map((p, i) => (
              <li key={p.key} className="w-28">
                <div className="relative h-28 w-28 overflow-hidden rounded-md border border-border bg-background">
                  {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of the file just picked */}
                  <img src={p.preview} alt="" className={`h-full w-full object-cover ${p.state === 'ready' ? '' : 'opacity-40'}`} />
                  {i === 0 && p.state === 'ready' ? <span className="absolute left-1 top-1 rounded bg-navy px-1.5 py-0.5 text-[10px] font-bold text-gold">{x.photoMain}</span> : null}
                  <button type="button" onClick={() => remove(p)} aria-label={x.removePhoto} title={x.removePhoto} className="absolute right-1 top-1 rounded-full bg-card/90 p-1 text-foreground hover:bg-card">
                    <X size={14} weight="bold" />
                  </button>
                </div>
                {p.state === 'uploading' ? <p className="mt-1 text-xs text-text-secondary">{x.uploading}</p> : null}
                {p.state === 'error' ? (
                  <p role="alert" className="mt-1 text-xs text-danger">
                    {x.uploadErrors[p.error ?? 'failed']}
                  </p>
                ) : null}
                {p.state === 'ready' && photos.length > 1 ? (
                  <div className="mt-1 flex justify-between">
                    <button type="button" disabled={i === 0} onClick={() => move(i, -1)} aria-label={x.moveEarlier} title={x.moveEarlier} className="rounded p-1 text-text-secondary hover:bg-background disabled:opacity-30">
                      <ArrowLeft size={14} />
                    </button>
                    <button type="button" disabled={i === photos.length - 1} onClick={() => move(i, 1)} aria-label={x.moveLater} title={x.moveLater} className="rounded p-1 text-text-secondary hover:bg-background disabled:opacity-30">
                      <ArrowRight size={14} />
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
            {photos.length < PLATFORM_PHOTO_MAX ? (
              <li>
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  className="flex h-28 w-28 flex-col items-center justify-center gap-1 rounded-md border border-dashed border-border text-sm font-semibold text-text-secondary hover:bg-background"
                >
                  <Plus size={20} />
                  {x.addPhotos}
                </button>
              </li>
            ) : null}
          </ul>
          <input ref={fileInput} type="file" accept={PHOTO_ACCEPT} multiple hidden onChange={(e) => void addFiles(e.target.files)} />
        </div>

        <label className="block">
          <span className={LABEL}>{x.captionLabel}</span>
          <textarea value={caption} onChange={(e) => setCaption(e.target.value)} rows={6} maxLength={CAPTION_MAX} className={`${INPUT} mt-1 h-auto py-2`} />
          <span className={`mt-1 block text-xs ${tags > HASHTAG_MAX ? 'text-danger' : 'text-text-secondary'}`}>
            {x.captionCount.replace('{n}', String(caption.length)).replace('{max}', String(CAPTION_MAX))} · {x.hashtagsCount.replace('{n}', String(tags)).replace('{max}', String(HASHTAG_MAX))}
          </span>
        </label>

        <fieldset>
          <legend className={LABEL}>{x.whenLabel}</legend>
          <div className="mt-1 flex flex-wrap items-center gap-4 text-sm text-foreground">
            <label className="flex items-center gap-2">
              <input type="radio" name="social-when" checked={!later} onChange={() => setLater(false)} />
              {x.whenNow}
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="social-when"
                checked={later}
                onChange={() => {
                  setLater(true)
                  if (!at) setAt(localInputValue(Date.now() + 3600_000))
                }}
              />
              {x.whenLater}
            </label>
            {later ? <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} aria-label={x.whenLater} className={`${INPUT} w-auto`} /> : null}
          </div>
          {later ? <p className="mt-1 text-xs text-text-secondary">{x.whenHelp}</p> : null}
        </fieldset>

        {msg ? (
          <p role={msg.ok ? 'status' : 'alert'} className={`text-sm ${msg.ok ? 'font-semibold text-success' : 'text-danger'}`}>
            {msg.text}
          </p>
        ) : null}
        <button type="button" disabled={!canPost} onClick={post} className={`${PRIMARY_BTN} h-11`}>
          {pending ? x.saving : later ? x.scheduleBtn : x.postNowBtn}
        </button>
      </div>
    </section>
  )
}

// ── The posts ────────────────────────────────────────────────────────────────

type Tab = 'upcoming' | 'posted' | 'problems'
const TAB_STATES: Record<Tab, PlatformPostState[]> = {
  upcoming: ['scheduled', 'queued', 'publishing'],
  posted: ['posted'],
  problems: ['failed', 'cancelled'],
}

function PostsCard({ posts, nowMs }: { posts: PlatformPostView[]; nowMs: number }) {
  const { t } = useI18n()
  const x = t.adminSocial
  const [tab, setTab] = useState<Tab>('upcoming')
  const rows = useMemo(() => posts.map((p) => ({ post: p, state: platformPostState(p.status, p.scheduledFor, nowMs) })), [posts, nowMs])
  const count = (k: Tab) => rows.filter((r) => TAB_STATES[k].includes(r.state)).length
  const shown = rows
    .filter((r) => TAB_STATES[tab].includes(r.state))
    // What is coming up reads soonest first; the rest stay newest first.
    .sort((a, b) => (tab === 'upcoming' ? Date.parse(a.post.scheduledFor ?? a.post.createdAt) - Date.parse(b.post.scheduledFor ?? b.post.createdAt) : 0))

  return (
    <section className="rounded-xl border border-border bg-card p-5">
      <h2 className="font-semibold text-foreground">{x.postsTitle}</h2>
      <div role="tablist" className="mt-3 flex flex-wrap gap-2">
        {(Object.keys(TAB_STATES) as Tab[]).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={`rounded-full px-3 py-1.5 text-sm font-semibold ${tab === k ? 'bg-navy text-white' : 'bg-background text-text-secondary hover:text-foreground'}`}
          >
            {x.tabs[k]} ({count(k)})
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="mt-4 text-sm text-text-secondary">{x.emptyTab}</p>
      ) : (
        <ul className="mt-3 divide-y divide-border">
          {shown.map((r) => (
            <PostRow key={r.post.id} post={r.post} state={r.state} />
          ))}
        </ul>
      )}
    </section>
  )
}

const STATE_TONE: Record<PlatformPostState, string> = {
  scheduled: 'bg-warning/10 text-warning',
  queued: 'bg-info/10 text-info',
  publishing: 'bg-info/10 text-info',
  posted: 'bg-success/10 text-success',
  failed: 'bg-danger/10 text-danger',
  cancelled: 'bg-background text-text-secondary',
}

function PostRow({ post: p, state }: { post: PlatformPostView; state: PlatformPostState }) {
  const { t } = useI18n()
  const x = t.adminSocial
  const router = useRouter()
  const [pending, start] = useTransition()
  const [mode, setMode] = useState<'view' | 'caption' | 'time'>('view')
  const [caption, setCaption] = useState(p.caption)
  const [at, setAt] = useState('')
  const [failed, setFailed] = useState<PlatformPostError | null>(null)
  const canEdit = state === 'scheduled' || state === 'queued' || state === 'failed'

  function run(fn: () => Promise<{ ok: true } | { ok: false; error: PlatformPostError }>) {
    setFailed(null)
    start(async () => {
      const r = await fn()
      if (!r.ok) return setFailed(r.error)
      setMode('view')
      router.refresh()
    })
  }

  return (
    <li className="flex flex-wrap gap-4 py-4">
      <div className="h-20 w-20 shrink-0 overflow-hidden rounded-md border border-border bg-background">
        {p.thumbUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- a signed link to the post's own photo
          <img src={p.thumbUrl} alt="" className="h-full w-full object-cover" />
        ) : null}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${STATE_TONE[state]}`}>{x.states[state]}</span>
          {p.username ? <span className="font-semibold text-foreground">@{p.username}</span> : null}
          <span className="text-text-secondary">{p.photoCount === 1 ? x.onePhoto : x.photosN.replace('{n}', String(p.photoCount))}</span>
        </div>
        <p className="mt-1 text-sm text-text-secondary">
          {state === 'scheduled' && p.scheduledFor ? (
            <>
              {x.goesOut} <LocalTime iso={p.scheduledFor} />
            </>
          ) : p.postedAt ? (
            <>
              {x.postedAt} <LocalTime iso={p.postedAt} />
            </>
          ) : (
            <>
              {x.madeAt} <LocalTime iso={p.createdAt} />
            </>
          )}
        </p>

        {mode === 'caption' ? (
          <textarea value={caption} onChange={(e) => setCaption(e.target.value)} rows={5} maxLength={CAPTION_MAX} aria-label={x.captionLabel} className={`${INPUT} mt-2 h-auto py-2`} />
        ) : (
          <p className="mt-2 line-clamp-4 whitespace-pre-line text-sm text-foreground">{p.caption}</p>
        )}

        {state === 'failed' ? (
          <p className="mt-1 text-sm text-danger">
            {x.whyFailed.replace('{n}', String(p.attempts))} {p.errorText ?? p.errorCode ?? ''}
          </p>
        ) : null}
        {state === 'cancelled' && p.errorCode === 'channel_disconnected' ? <p className="mt-1 text-sm text-text-secondary">{x.cancelledDisconnected}</p> : null}
        {p.permalink ? (
          <a href={p.permalink} target="_blank" rel="noreferrer" className="mt-1 inline-block text-sm font-semibold text-blue hover:underline">
            {x.viewOnInstagram}
          </a>
        ) : null}
        {failed ? (
          <p role="alert" className="mt-1 text-sm text-danger">
            {x.postErrors[failed]}
          </p>
        ) : null}

        {canEdit ? (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {mode === 'caption' ? (
              <>
                <button type="button" disabled={pending} onClick={() => run(() => decidePlatformPostAction({ postId: p.id, action: 'edit', caption }))} className={`${PRIMARY_BTN} h-9 px-3 text-sm`}>
                  {pending ? x.saving : x.saveCaption}
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    setCaption(p.caption)
                    setMode('view')
                  }}
                  className={`${OUTLINE_BTN} h-9 px-3`}
                >
                  {x.cancel}
                </button>
              </>
            ) : mode === 'time' ? (
              <>
                <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} aria-label={x.changeTimeBtn} className={`${INPUT} h-9 w-auto`} />
                <button type="button" disabled={pending || !isoOfLocal(at)} onClick={() => run(() => reschedulePlatformPostAction(p.id, isoOfLocal(at)))} className={`${PRIMARY_BTN} h-9 px-3 text-sm`}>
                  {pending ? x.saving : x.saveTime}
                </button>
                <button type="button" disabled={pending} onClick={() => setMode('view')} className={`${OUTLINE_BTN} h-9 px-3`}>
                  {x.cancel}
                </button>
              </>
            ) : (
              <>
                {state === 'failed' ? (
                  <button type="button" disabled={pending} onClick={() => run(() => decidePlatformPostAction({ postId: p.id, action: 'retry', caption: null }))} className={`${PRIMARY_BTN} h-9 px-3 text-sm`}>
                    {x.retryBtn}
                  </button>
                ) : null}
                {state === 'scheduled' ? (
                  <>
                    <button type="button" disabled={pending} onClick={() => run(() => reschedulePlatformPostAction(p.id, null))} className={`${PRIMARY_BTN} h-9 px-3 text-sm`}>
                      {x.postNowBtn}
                    </button>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => {
                        setAt(localInputValue(Date.parse(p.scheduledFor ?? '') || Date.now() + 3600_000))
                        setMode('time')
                      }}
                      className={`${OUTLINE_BTN} h-9 px-3`}
                    >
                      {x.changeTimeBtn}
                    </button>
                  </>
                ) : null}
                <button type="button" disabled={pending} onClick={() => setMode('caption')} className={`${OUTLINE_BTN} h-9 px-3`}>
                  {x.editCaptionBtn}
                </button>
                <button type="button" disabled={pending} onClick={() => run(() => decidePlatformPostAction({ postId: p.id, action: 'cancel', caption: null }))} className={`${OUTLINE_BTN} h-9 px-3`}>
                  {x.cancelPostBtn}
                </button>
              </>
            )}
          </div>
        ) : null}
      </div>
    </li>
  )
}
