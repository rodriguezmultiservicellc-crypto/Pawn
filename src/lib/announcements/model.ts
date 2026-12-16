import { z } from 'zod'

/**
 * Announcements from Sol Jewelry Suite to shops' staff (patches/0173). Pure: the
 * targeting / timing / language rules, shared by the admin screen, the staff
 * banner and bell, and the tests. The lists are ALSO CHECKs in 0173 —
 * change both.
 */

export const ANNOUNCEMENT_PRIORITIES = ['info', 'warning', 'urgent'] as const
export const ANNOUNCEMENT_TARGETS = ['all', 'module', 'specific'] as const
export const ANNOUNCEMENT_MODULES = ['pawn', 'repair', 'retail', 'firearms'] as const
export const ANNOUNCEMENT_DISPLAY = ['banner', 'bell_only', 'hidden'] as const

export type AnnouncementPriority = (typeof ANNOUNCEMENT_PRIORITIES)[number]
export type AnnouncementTarget = (typeof ANNOUNCEMENT_TARGETS)[number]
export type AnnouncementModule = (typeof ANNOUNCEMENT_MODULES)[number]
export type AnnouncementDisplay = (typeof ANNOUNCEMENT_DISPLAY)[number]

export type Announcement = {
  id: string
  title: string
  title_es: string | null
  body: string | null
  body_es: string | null
  link_url: string | null
  link_label: string | null
  link_label_es: string | null
  priority: AnnouncementPriority
  target_type: AnnouncementTarget
  target_module: AnnouncementModule | null
  target_tenant_ids: string[]
  display_mode: AnnouncementDisplay
  is_active: boolean
  starts_at: string | null
  expires_at: string | null
  created_at: string
}

/** What a shop is, for targeting. */
export type TenantModules = {
  id: string
  has_pawn: boolean
  has_repair: boolean
  has_retail: boolean
  has_firearms: boolean
}

export function matchesTenant(a: Pick<Announcement, 'target_type' | 'target_module' | 'target_tenant_ids'>, t: TenantModules): boolean {
  if (a.target_type === 'all') return true
  if (a.target_type === 'specific') return a.target_tenant_ids.includes(t.id)
  switch (a.target_module) {
    case 'pawn':
      return t.has_pawn
    case 'repair':
      return t.has_repair
    case 'retail':
      return t.has_retail
    case 'firearms':
      return t.has_firearms
    default:
      return false
  }
}

export type AnnouncementState = 'draft' | 'inactive' | 'scheduled' | 'expired' | 'live'

/** Where an announcement stands at `now` (ISO). */
export function announcementState(
  a: Pick<Announcement, 'display_mode' | 'is_active' | 'starts_at' | 'expires_at'>,
  now: string,
): AnnouncementState {
  if (a.display_mode === 'hidden') return 'draft'
  if (!a.is_active) return 'inactive'
  const n = Date.parse(now)
  if (a.starts_at && Date.parse(a.starts_at) > n) return 'scheduled'
  if (a.expires_at && Date.parse(a.expires_at) <= n) return 'expired'
  return 'live'
}

/** The text in the reader's language; Spanish falls back to English when left blank. */
export function localized(a: Announcement, lang: 'en' | 'es') {
  const es = lang === 'es'
  return {
    title: (es && a.title_es?.trim()) || a.title,
    body: (es && a.body_es?.trim()) || a.body || '',
    linkLabel: (es && a.link_label_es?.trim()) || a.link_label || '',
  }
}

const PRIORITY_RANK: Record<AnnouncementPriority, number> = { urgent: 3, warning: 2, info: 1 }

/** The one banner to show: highest priority, then newest. */
export function bannerPick<T extends Pick<Announcement, 'priority' | 'created_at' | 'display_mode'>>(list: T[]): T | null {
  const banners = list.filter((a) => a.display_mode === 'banner')
  if (!banners.length) return null
  return [...banners].sort(
    (a, b) => PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority] || (a.created_at < b.created_at ? 1 : -1),
  )[0]!
}

const opt = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null))
const optInstant = z
  .union([z.literal(''), z.null(), z.undefined(), z.iso.datetime({ offset: true })])
  .transform((v) => (v ? v : null))

export const announcementInputSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    title_es: opt(200),
    body: opt(4000),
    body_es: opt(4000),
    link_url: z
      .string()
      .trim()
      .max(500)
      .nullish()
      .transform((v) => (v ? v : null))
      .refine((v) => v === null || /^(https?:\/\/\S+|\/\S*)$/i.test(v), { message: 'link' }),
    link_label: opt(80),
    link_label_es: opt(80),
    priority: z.enum(ANNOUNCEMENT_PRIORITIES),
    target_type: z.enum(ANNOUNCEMENT_TARGETS),
    target_module: z.enum(ANNOUNCEMENT_MODULES).nullish().transform((v) => v ?? null),
    target_tenant_ids: z.array(z.uuid()).max(500),
    display_mode: z.enum(ANNOUNCEMENT_DISPLAY),
    is_active: z.boolean(),
    starts_at: optInstant,
    expires_at: optInstant,
  })
  .transform((v) => ({
    ...v,
    target_module: v.target_type === 'module' ? v.target_module : null,
    target_tenant_ids: v.target_type === 'specific' ? [...new Set(v.target_tenant_ids)] : [],
  }))
  .refine((v) => v.target_type !== 'module' || v.target_module !== null, { message: 'module', path: ['target_module'] })
  .refine((v) => v.target_type !== 'specific' || v.target_tenant_ids.length > 0, { message: 'shops', path: ['target_tenant_ids'] })
  .refine((v) => !v.starts_at || !v.expires_at || Date.parse(v.expires_at) > Date.parse(v.starts_at), {
    message: 'window',
    path: ['expires_at'],
  })

export type AnnouncementInput = z.input<typeof announcementInputSchema>
