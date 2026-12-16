import { z } from 'zod'

/**
 * Sol Jewelry Suite's own contact details (patches/0173, platform_settings key
 * 'contact'), edited by the superadmin at /admin/contact. ONE place: the
 * marketing page footer, /terms, /privacy and the "no shop" page read it —
 * never type Sol Jewelry Suite's email or phone anywhere else.
 *
 * Pure (no server imports) so the admin form validates with the same schema.
 */

const text = (max: number) => z.string().trim().max(max)
const optUrl = z
  .string()
  .trim()
  .max(300)
  .refine((v) => v === '' || /^https:\/\/\S+$/i.test(v), { message: 'url' })

export const platformContactSchema = z.object({
  company: text(120),
  email: z
    .string()
    .trim()
    .max(200)
    .refine((v) => v === '' || z.email().safeParse(v).success, { message: 'email' }),
  phone: text(40),
  whatsapp: text(40),
  address: text(300),
  website: optUrl,
  instagram: optUrl,
  facebook: optUrl,
  tiktok: optUrl,
  youtube: optUrl,
})

export type PlatformContact = z.infer<typeof platformContactSchema>

export const EMPTY_CONTACT: PlatformContact = {
  company: '',
  email: '',
  phone: '',
  whatsapp: '',
  address: '',
  website: '',
  instagram: '',
  facebook: '',
  tiktok: '',
  youtube: '',
}

/** Whatever is stored, as a full contact: unknown keys dropped, bad values blank. */
export function contactFromStored(raw: unknown): PlatformContact {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const out = { ...EMPTY_CONTACT }
  for (const key of Object.keys(EMPTY_CONTACT) as (keyof PlatformContact)[]) {
    const v = obj[key]
    if (typeof v !== 'string') continue
    const one = platformContactSchema.shape[key].safeParse(v)
    if (one.success) out[key] = one.data
  }
  return out
}

/** Digits (and a leading +) for tel: / wa.me links. */
export function phoneDigits(phone: string): string {
  return phone.replace(/[^\d+]/g, '')
}

/** wa.me link for a WhatsApp number (digits only, no +), or null. */
export function whatsappLink(number: string): string | null {
  const digits = number.replace(/\D/g, '')
  return digits.length >= 8 ? `https://wa.me/${digits}` : null
}

export type SocialKey = 'instagram' | 'facebook' | 'tiktok' | 'youtube'
export const SOCIAL_KEYS: readonly SocialKey[] = ['instagram', 'facebook', 'tiktok', 'youtube']
export const SOCIAL_LABELS: Record<SocialKey, string> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  tiktok: 'TikTok',
  youtube: 'YouTube',
}
