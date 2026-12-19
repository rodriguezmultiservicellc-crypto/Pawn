/**
 * Social posting S2 (patches/0336). Pure: the lists the database shares, the
 * caption a post goes out with and the size a photo is fitted to (the signed
 * photo link is media-link.ts — it needs node:crypto; this file is browser-safe). The DATABASE owns the queue; nothing here
 * writes.
 */

/** How a store posts — also the CHECK on social_settings.mode (change both). */
export const SOCIAL_MODES = ['ask', 'queue', 'auto'] as const
export type SocialMode = (typeof SOCIAL_MODES)[number]

/** Also the CHECK on social_posts.status (change both). */
export const POST_STATUSES = ['pending_approval', 'queued', 'publishing', 'posted', 'failed', 'cancelled'] as const
export type PostStatus = (typeof POST_STATUSES)[number]

export function postStatusOf(raw: unknown): PostStatus {
  return (POST_STATUSES as ReadonlyArray<string>).includes(String(raw)) ? (raw as PostStatus) : 'failed'
}

/** Why a piece may not be posted — what social_item_postable() answers. */
export const ITEM_REFUSALS = ['not_found', 'firearm', 'not_available', 'held', 'hidden', 'no_price', 'no_photo'] as const
export type ItemRefusal = (typeof ITEM_REFUSALS)[number]

export function itemRefusalOf(raw: unknown): ItemRefusal | null {
  return (ITEM_REFUSALS as ReadonlyArray<string>).includes(String(raw)) ? (raw as ItemRefusal) : null
}

/** The refusals of 0336's functions, as one code the screens translate. */
export const POST_ERRORS = [
  'social_switch_off',
  'social_not_connected',
  'social_needs_reconnect',
  'social_posting_off',
  'social_caption_invalid',
  'social_item_refused',
  'social_post_exists',
  'social_post_invalid',
  'social_post_not_found',
  'social_post_changed',
  'social_settings_invalid',
] as const
export type PostError = (typeof POST_ERRORS)[number] | 'not_allowed' | 'unknown_variable' | 'failed'

/** 'social_item_refused:no_photo' → { error: 'social_item_refused', detail: 'no_photo' }. */
export function postErrorOf(message: string | null | undefined): { error: PostError; detail: string | null } {
  const [head, tail] = (message ?? '').split(':')
  const code = head.trim()
  return (POST_ERRORS as ReadonlyArray<string>).includes(code) ? { error: code as PostError, detail: tail?.trim() || null } : { error: 'failed', detail: null }
}

// ── Captions ─────────────────────────────────────────────────────────────────

export const CAPTION_VARIABLES = ['title', 'metal', 'karat', 'weight', 'price', 'sku', 'store_name', 'store_phone'] as const
export type CaptionVariable = (typeof CAPTION_VARIABLES)[number]
export type CaptionFacts = Record<CaptionVariable, string>

export const CAPTION_MAX = 2200
export const HASHTAG_MAX = 30

/** `{…}` names in a template that are not variables (refused on save). */
export function unknownVariables(template: string): string[] {
  const out = new Set<string>()
  for (const m of template.matchAll(/\{([^{}\n]*)\}/g)) {
    if (!(CAPTION_VARIABLES as ReadonlyArray<string>).includes(m[1])) out.add(m[1])
  }
  return [...out]
}

/** "gold, #Rings rings  #14k" → "#gold #Rings #14k" (letters, digits and _ only; at most 30, no repeats). */
export function cleanHashtags(raw: string): string {
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of String(raw ?? '').split(/[\s,]+/)) {
    const tag = part.replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, '')
    const key = tag.toLowerCase()
    if (!tag || seen.has(key)) continue
    seen.add(key)
    out.push(`#${tag}`)
    if (out.length >= HASHTAG_MAX) break
  }
  return out.join(' ')
}

/**
 * The caption a piece goes out with: the store's template with the piece's
 * facts. A variable with nothing to say disappears, and so does a line it
 * leaves with nothing but punctuation. The price is left out when the store
 * said so. The hashtags follow on their own paragraph. Never past 2,200
 * characters (the hashtags are kept, the text is cut).
 */
export function buildCaption(template: string, facts: CaptionFacts, opts: { includePrice: boolean; hashtags: string }): string {
  const lines = template.split('\n').map((line) => {
    let had = false
    let filled = false
    const text = line.replace(/\{([a-z_]+)\}/g, (whole, name: string) => {
      if (!(CAPTION_VARIABLES as ReadonlyArray<string>).includes(name)) return whole
      had = true
      const v = name === 'price' && !opts.includePrice ? '' : (facts[name as CaptionVariable] ?? '').trim()
      if (v) filled = true
      return v
    })
    // A line whose variables all came up empty says nothing: drop it.
    if (had && !filled) return null
    return text.replace(/[ \t]+/g, ' ').replace(/^[\s·|,\-–—:]+|[\s·|,\-–—:]+$/g, '')
  })
  const body = lines
    .filter((l): l is string => l !== null)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  const tags = cleanHashtags(opts.hashtags)
  if (!tags) return body.slice(0, CAPTION_MAX)
  const room = CAPTION_MAX - tags.length - 2
  return `${body.slice(0, Math.max(room, 0)).trimEnd()}\n\n${tags}`.trim()
}

/** 'yellow_gold' → 'Yellow gold'. */
export function metalWord(metal: string | null | undefined): string {
  const s = String(metal ?? '').replace(/_/g, ' ').trim()
  return s ? s[0].toUpperCase() + s.slice(1) : ''
}

export function weightText(grams: number | null | undefined): string {
  if (grams == null || !Number.isFinite(grams) || grams <= 0) return ''
  return `${Number(grams.toFixed(2))} g`
}

/** A caption a person typed or edited: trimmed, 1–2,200 characters, else null. */
export function cleanCaption(raw: unknown): string | null {
  const s = String(raw ?? '').replace(/\r\n/g, '\n').trim()
  return s.length >= 1 && s.length <= CAPTION_MAX ? s : null
}

export type SocialSettingsInput = { mode: SocialMode; captionTemplate: string; includePrice: boolean; hashtags: string }

export function cleanSettings(raw: {
  mode?: unknown
  captionTemplate?: unknown
  includePrice?: unknown
  hashtags?: unknown
}): { ok: true; value: SocialSettingsInput } | { ok: false; error: 'social_settings_invalid' | 'unknown_variable'; detail?: string } {
  const mode = String(raw.mode)
  const template = String(raw.captionTemplate ?? '').replace(/\r\n/g, '\n').trim()
  if (!(SOCIAL_MODES as ReadonlyArray<string>).includes(mode)) return { ok: false, error: 'social_settings_invalid' }
  if (template.length < 1 || template.length > 1500) return { ok: false, error: 'social_settings_invalid' }
  const unknown = unknownVariables(template)
  if (unknown.length) return { ok: false, error: 'unknown_variable', detail: unknown[0].slice(0, 40) }
  const hashtags = cleanHashtags(String(raw.hashtags ?? ''))
  if (hashtags.length > 600) return { ok: false, error: 'social_settings_invalid' }
  return { ok: true, value: { mode: mode as SocialMode, captionTemplate: template, includePrice: raw.includePrice !== false, hashtags } }
}

export const DEFAULT_SOCIAL_SETTINGS: SocialSettingsInput = {
  mode: 'ask',
  captionTemplate: '{title}\n{price}\n\n{store_name} · {store_phone}',
  includePrice: true,
  hashtags: '',
}

// ── The size a photo is fitted to ────────────────────────────────────────────
// Instagram: JPEG, width 320–1440, aspect 4:5 (0.8) … 1.91:1. A carousel is
// cropped to its FIRST photo's shape, so every carousel photo goes out square.

export const IG_MIN_WIDTH = 320
export const IG_MAX_WIDTH = 1440
export const IG_MIN_ASPECT = 0.8
export const IG_MAX_ASPECT = 1.91

/** The canvas (white, the photo fitted inside, never cropped). */
export function fitPlan(width: number, height: number, carousel: boolean): { width: number; height: number } {
  const w = Math.max(1, Math.round(width))
  const h = Math.max(1, Math.round(height))
  const clampW = (x: number) => Math.min(Math.max(Math.round(x), IG_MIN_WIDTH), IG_MAX_WIDTH)
  if (carousel) {
    const side = clampW(Math.max(w, h))
    return { width: side, height: side }
  }
  const aspect = Math.min(Math.max(w / h, IG_MIN_ASPECT), IG_MAX_ASPECT)
  // Wide enough to hold the photo at its own size, inside Instagram's range.
  const cw = clampW(Math.max(w, h * aspect))
  return { width: cw, height: Math.round(cw / aspect) }
}
