'use server'

import { revalidatePath } from 'next/cache'
import { requireSuperAdmin } from '@/lib/supabase/guards'
import { tutorialInputSchema, youtubeId, type TutorialInput } from '@/lib/help/tutorials'

/**
 * Admin > How-to videos (patches/0233). Superadmin only; the table has RLS
 * on with no policy, so the service role AFTER requireSuperAdmin(). A video
 * is removed with deleted_at, never deleted.
 */

export type TutorialResult = { ok: true } | { ok: false; error: 'invalid' | 'bad_video' | 'not_found' | 'failed' }

const UUID = /^[0-9a-f-]{36}$/i

function refresh() {
  revalidatePath('/admin/tutorials')
  revalidatePath('/help/videos')
}

type TutorialRow = {
  topic: string
  title_en: string
  title_es: string | null
  description_en: string | null
  description_es: string | null
  youtube_id: string
  sort_order: number
  is_published: boolean
}

function rowFrom(input: TutorialInput): { ok: true; row: TutorialRow } | { ok: false; error: 'invalid' | 'bad_video' } {
  const parsed = tutorialInputSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'invalid' }
  const id = youtubeId(parsed.data.video)
  if (!id) return { ok: false, error: 'bad_video' }
  const d = parsed.data
  return {
    ok: true,
    row: {
      topic: d.topic,
      title_en: d.title_en,
      title_es: d.title_es || null,
      description_en: d.description_en || null,
      description_es: d.description_es || null,
      youtube_id: id,
      sort_order: d.sort_order,
      is_published: d.is_published,
    },
  }
}

export async function createTutorialAction(input: TutorialInput): Promise<TutorialResult> {
  const { admin, userId } = await requireSuperAdmin()
  const made = rowFrom(input)
  if (!made.ok) return { ok: false, error: made.error }
  const { error } = await admin.from('tutorial_videos').insert({ ...made.row, created_by: userId })
  if (error) {
    console.error('[admin.tutorials] create', error.message)
    return { ok: false, error: 'failed' }
  }
  refresh()
  return { ok: true }
}

export async function updateTutorialAction(id: string, input: TutorialInput): Promise<TutorialResult> {
  const { admin } = await requireSuperAdmin()
  if (!UUID.test(id)) return { ok: false, error: 'invalid' }
  const made = rowFrom(input)
  if (!made.ok) return { ok: false, error: made.error }
  const { data, error } = await admin
    .from('tutorial_videos')
    .update(made.row)
    .eq('id', id)
    .is('deleted_at', null)
    .select('id')
  if (error) {
    console.error('[admin.tutorials] update', error.message)
    return { ok: false, error: 'failed' }
  }
  if (!data?.length) return { ok: false, error: 'not_found' }
  refresh()
  return { ok: true }
}

export async function setTutorialPublishedAction(id: string, published: boolean): Promise<TutorialResult> {
  const { admin } = await requireSuperAdmin()
  if (!UUID.test(id)) return { ok: false, error: 'invalid' }
  const { data, error } = await admin
    .from('tutorial_videos')
    .update({ is_published: published })
    .eq('id', id)
    .is('deleted_at', null)
    .select('id')
  if (error || !data?.length) return { ok: false, error: error ? 'failed' : 'not_found' }
  refresh()
  return { ok: true }
}

export async function removeTutorialAction(id: string): Promise<TutorialResult> {
  const { admin } = await requireSuperAdmin()
  if (!UUID.test(id)) return { ok: false, error: 'invalid' }
  const { data, error } = await admin
    .from('tutorial_videos')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id)
    .is('deleted_at', null)
    .select('id')
  if (error || !data?.length) return { ok: false, error: error ? 'failed' : 'not_found' }
  refresh()
  return { ok: true }
}
