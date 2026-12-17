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
  /** The mailing address in parts (Eddy, 2026-12-17: one line printed cut off on the label). */
  street: text(120),
  street2: text(80),
  city: text(80),
  state: z
    .string()
    .trim()
    .max(2)
    .refine((v) => v === '' || /^[A-Za-z]{2}$/.test(v), { message: 'state' })
    .transform((v) => v.toUpperCase()),
  postal: z
    .string()
    .trim()
    .max(10)
    .refine((v) => v === '' || /^\d{5}(-\d{4})?$/.test(v), { message: 'postal' }),
  /** The address on ONE line, built from the parts by `withAddressText` — never typed. */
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
  street: '',
  street2: '',
  city: '',
  state: '',
  postal: '',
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
  // Saved before the parts existed: the old one-line address goes in Street
  // (split when it has the "street, city, ST ZIP" commas) until it is saved again.
  if (!hasAddressParts(out) && out.address !== '') {
    const p = addressPartsFromText(out.address)
    Object.assign(out, p)
  }
  return withAddressText(out)
}

type AddressParts = Pick<PlatformContact, 'street' | 'street2' | 'city' | 'state' | 'postal'>

function hasAddressParts(c: AddressParts): boolean {
  return [c.street, c.street2, c.city, c.state, c.postal].some((v) => v !== '')
}

/**
 * "3308 W. Columbus Dr., Tampa, FL 33607" into parts — a line break counts as
 * a comma, and the street must end at one; otherwise all of it in street.
 */
export function addressPartsFromText(text: string): AddressParts {
  const whole = text.trim().replace(/\s*[\r\n]+\s*/g, ', ')
  const m = /^(.*?),\s*([^,]+?)[,\s]+([A-Za-z]{2})\.?[,\s]+(\d{5}(?:-\d{4})?)$/.exec(whole)
  if (!m) return { street: whole, street2: '', city: '', state: '', postal: '' }
  return { street: m[1].trim(), street2: '', city: m[2].trim(), state: m[3].toUpperCase(), postal: m[4] }
}

/** The street line: street, then suite / unit after a comma. */
export function streetLine(c: AddressParts): string {
  return [c.street, c.street2].filter((v) => v !== '').join(', ')
}

/** "Tampa, FL 33607" — whatever parts are there. */
export function cityLine(c: AddressParts): string {
  const stateZip = [c.state, c.postal].filter((v) => v !== '').join(' ')
  return [c.city, stateZip].filter((v) => v !== '').join(', ')
}

/** The address as mailing lines: street line, then city line (blanks left out). */
export function addressLines(c: AddressParts): string[] {
  return [streetLine(c), cityLine(c)].filter((v) => v !== '')
}

/** The contact with `address` (one line, for footers and letterheads) built from its parts. */
export function withAddressText<T extends PlatformContact>(c: T): T {
  return { ...c, address: addressLines(c).join(', ') }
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
