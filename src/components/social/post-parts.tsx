'use client'

import { useI18n } from '@/lib/i18n/context'
import type { PostError, PostStatus } from '@/lib/social/posts'

/** A refusal of a posting action → words for the screen. */
export function usePostError() {
  const { t } = useI18n()
  const x = t.socialPosts
  return (r: { error: PostError; detail?: string | null }): string => {
    if (r.error === 'social_item_refused') return (x.refusals as Record<string, string>)[r.detail ?? ''] ?? x.refusals.unknown
    if (r.error === 'unknown_variable') return x.errors.unknown_variable.replace('{name}', r.detail ?? '')
    return (x.errors as Record<string, string>)[r.error] ?? x.errors.failed
  }
}

export function PostStatusTag({ status }: { status: PostStatus }) {
  const { t } = useI18n()
  const tone =
    status === 'posted'
      ? 'bg-success/10 text-success'
      : status === 'failed'
        ? 'bg-danger/10 text-danger'
        : status === 'cancelled'
          ? 'bg-background text-text-secondary'
          : status === 'pending_approval'
            ? 'bg-warning/10 text-warning'
            : 'bg-info/10 text-info'
  return <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${tone}`}>{t.socialPosts.statuses[status]}</span>
}
