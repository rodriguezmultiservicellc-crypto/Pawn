/**
 * How-to videos (patches/0233; Eddy, 2026-12-10). Pure — the browser may
 * import it. TUTORIAL_TOPICS is ALSO a CHECK in 0233: change both.
 */
import { z } from 'zod'

export const TUTORIAL_TOPICS = [
  'getting_started',
  'customers',
  'inventory',
  'pawn',
  'buys',
  'pos',
  'layaways',
  'repair',
  'reports',
  'settings',
  'team',
] as const
export type TutorialTopic = (typeof TUTORIAL_TOPICS)[number]

export function isTutorialTopic(v: unknown): v is TutorialTopic {
  return typeof v === 'string' && (TUTORIAL_TOPICS as ReadonlyArray<string>).includes(v)
}

const ID = /^[A-Za-z0-9_-]{11}$/

/**
 * The 11-character video id from anything the admin pastes: the id itself,
 * youtube.com/watch?v=…, youtu.be/…, /shorts/…, /embed/…, /live/…,
 * m.youtube.com, youtube-nocookie.com. Null when it is not a YouTube video.
 */
export function youtubeId(input: string): string | null {
  const s = input.trim()
  if (ID.test(s)) return s
  let u: URL
  try {
    u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`)
  } catch {
    return null
  }
  const host = u.hostname.replace(/^(www|m|music)\./, '')
  if (host === 'youtu.be') {
    const id = u.pathname.split('/')[1] ?? ''
    return ID.test(id) ? id : null
  }
  if (host !== 'youtube.com' && host !== 'youtube-nocookie.com') return null
  const v = u.searchParams.get('v')
  if (v && ID.test(v)) return v
  const [, kind, id] = u.pathname.split('/')
  return ['shorts', 'embed', 'live', 'v'].includes(kind ?? '') && ID.test(id ?? '') ? id : null
}

/** What the admin form sends, checked on the server. */
export const tutorialInputSchema = z.object({
  topic: z.enum(TUTORIAL_TOPICS),
  title_en: z.string().trim().min(1).max(160),
  title_es: z.string().trim().max(160).optional().default(''),
  description_en: z.string().trim().max(1000).optional().default(''),
  description_es: z.string().trim().max(1000).optional().default(''),
  video: z.string().trim().min(1).max(300),
  sort_order: z.coerce.number().int().min(0).max(9999).default(0),
  is_published: z.boolean().default(true),
})
export type TutorialInput = z.input<typeof tutorialInputSchema>

/** A video as the pages show it. */
export type TutorialVideo = {
  id: string
  topic: TutorialTopic
  title_en: string
  title_es: string | null
  description_en: string | null
  description_es: string | null
  youtube_id: string
  sort_order: number
  is_published: boolean
}

/** Title / description in the reader's language (Spanish blank = English). */
export function tutorialText(v: TutorialVideo, lang: string): { title: string; description: string } {
  const es = lang === 'es'
  return {
    title: (es && v.title_es?.trim()) || v.title_en,
    description: (es && v.description_es?.trim()) || v.description_en || '',
  }
}

/** The player address: no tracking cookies until the person presses play. */
export function embedUrl(id: string): string {
  return `https://www.youtube-nocookie.com/embed/${id}?rel=0`
}

/** The video's picture, for the list before it is played. */
export function thumbnailUrl(id: string): string {
  return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
}
