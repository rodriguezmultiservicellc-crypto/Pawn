import 'server-only'

import { createAdminClient } from '@/lib/supabase/admin'
import type { TutorialVideo } from './tutorials'

/**
 * How-to videos (patches/0233). RLS on, NO policy: the service role, called
 * only AFTER the caller's check (requireStaff for the published list,
 * requireSuperAdmin for the admin list).
 */

const COLS = 'id, topic, title_en, title_es, description_en, description_es, youtube_id, sort_order, is_published'

/** What staff see: published, not removed, by topic then the admin's order. */
export async function listPublishedTutorials(): Promise<TutorialVideo[]> {
  const { data, error } = await createAdminClient()
    .from('tutorial_videos')
    .select(COLS)
    .is('deleted_at', null)
    .eq('is_published', true)
    .order('sort_order')
    .order('created_at')
  if (error) {
    console.error('[tutorials] list', error.message)
    return []
  }
  return (data ?? []) as TutorialVideo[]
}

/** Every video not removed, drafts included (Admin > How-to videos). */
export async function listAllTutorials(): Promise<TutorialVideo[]> {
  const { data, error } = await createAdminClient()
    .from('tutorial_videos')
    .select(COLS)
    .is('deleted_at', null)
    .order('topic')
    .order('sort_order')
    .order('created_at')
  if (error) throw new Error(`tutorials: ${error.message}`)
  return (data ?? []) as TutorialVideo[]
}
