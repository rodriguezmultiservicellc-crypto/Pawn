'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { InstagramLogo } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { CAPTION_MAX } from '@/lib/social/posts'
import type { ItemSocialView } from '@/lib/social/posts-server'
import { postItemAction } from '@/app/(staff)/inventory/social-actions'
import { PostStatusTag, usePostError } from './post-parts'

/**
 * The item page's Instagram card (patches/0336): what was posted of this
 * piece, and "Post to Instagram" with the caption to check first. Shown only
 * with the store's switch, a connected account and 'inventory.social_post'.
 */
export function ItemSocialCard({ itemId, view }: { itemId: string; view: ItemSocialView }) {
  const { t } = useI18n()
  const x = t.socialPosts
  const router = useRouter()
  const errorText = usePostError()
  const [pending, start] = useTransition()
  const [open, setOpen] = useState(false)
  const [caption, setCaption] = useState(view.caption)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  const live = view.posts.find((p) => p.status === 'pending_approval' || p.status === 'queued' || p.status === 'publishing')
  const blocked = view.needsReconnect ? x.needsReconnect : !view.postingOn ? x.postingOff : view.refusal ? x.refusals[view.refusal] : live ? x.alreadyQueued : null

  function submit() {
    setError(null)
    if (!caption.trim()) return setError(x.errors.social_caption_invalid)
    start(async () => {
      const r = await postItemAction({ itemId, caption })
      if (!r.ok) return setError(errorText(r))
      setOpen(false)
      setDone(r.status === 'pending_approval' ? x.sentForApproval : x.queuedOk)
      router.refresh()
    })
  }

  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-semibold text-foreground">
          <InstagramLogo size={18} weight="bold" className="text-text-secondary" />
          {x.cardTitle}
          {view.username ? <span className="font-normal text-text-secondary">@{view.username}</span> : null}
        </h2>
        <Link href="/inventory/social" className="text-sm font-semibold text-blue hover:underline">
          {x.queueLink}
        </Link>
      </div>

      {view.posts.length > 0 ? (
        <ul className="mt-2 space-y-1 text-sm">
          {view.posts.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-2">
              <PostStatusTag status={p.status} />
              <span className="text-text-secondary">{(p.postedAt ?? p.createdAt).slice(0, 10)}</span>
              {p.permalink ? (
                <a href={p.permalink} target="_blank" rel="noreferrer" className="font-semibold text-blue hover:underline">
                  {x.viewOnInstagram}
                </a>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {done ? (
        <p role="status" className="mt-2 text-sm font-semibold text-success">
          {done}
        </p>
      ) : null}
      {blocked ? <p className="mt-2 text-sm text-text-secondary">{blocked}</p> : null}

      {!blocked && !open ? (
        <button type="button" onClick={() => setOpen(true)} className={`${OUTLINE_BTN} mt-3 inline-flex items-center gap-2`}>
          <InstagramLogo size={16} weight="bold" />
          {view.posts.some((p) => p.status === 'posted') ? x.postAgainBtn : x.postBtn}
        </button>
      ) : null}

      {!blocked && open ? (
        <div className="mt-3 space-y-3 rounded-md border border-border bg-background p-3">
          <p className="text-sm text-text-secondary">
            {(view.photoCount > 1 ? x.willCarousel : x.willPhoto).replace('{n}', String(view.photoCount))}
            {view.waitsForApproval ? ` ${x.needsApprovalNote}` : ''}
          </p>
          <label className="block">
            <span className={`block ${LABEL}`}>{x.caption}</span>
            <textarea value={caption} maxLength={CAPTION_MAX} rows={7} onChange={(e) => setCaption(e.target.value)} className={`${INPUT} mt-1 h-auto py-2`} />
            <span className="mt-1 block text-xs text-text-secondary">{x.captionCount.replace('{n}', String(caption.length)).replace('{max}', String(CAPTION_MAX))}</span>
          </label>
          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={pending} onClick={submit} className={PRIMARY_BTN}>
              {pending ? x.saving : view.waitsForApproval ? x.sendForApprovalBtn : x.postNowBtn}
            </button>
            <button type="button" disabled={pending} onClick={() => setOpen(false)} className={OUTLINE_BTN}>
              {x.cancel}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  )
}
