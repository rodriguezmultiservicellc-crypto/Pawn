/**
 * Website wishes waiting for staff (patches/0277). Pure.
 *
 * LEAD_STATUSES is the CHECK on storefront_wish_leads.status — change both.
 */

export const LEAD_STATUSES = ['open', 'linked', 'dismissed', 'withdrawn'] as const
export type LeadStatus = (typeof LEAD_STATUSES)[number]

/** How many waiting wishes the page lists (newest heart first). */
export const WAITING_SHOWN = 200

/**
 * A shopper's name as the website sent it → first / last for the New
 * customer form (the clerk checks them). One word = a first name only.
 */
export function splitShopperName(name: string | null): { first_name: string; last_name: string } {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return { first_name: '', last_name: '' }
  if (words.length === 1) return { first_name: words[0], last_name: '' }
  return { first_name: words[0], last_name: words.slice(1).join(' ') }
}

/** (813) 555-0199 for a stored 10-digit phone; anything else as it is. */
export function phoneShown(digits: string | null): string {
  if (!digits) return ''
  return /^\d{10}$/.test(digits) ? `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}` : digits
}
