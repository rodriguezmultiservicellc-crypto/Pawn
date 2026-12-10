/**
 * Chain warnings (patches/0224; Eddy, 2026-12-10, modeled on Luna Azul's
 * multi-agency client flags, limited to one chain). A store files a warning
 * about a customer; the chain's chain_admin (or the superadmin) approves it;
 * from then on any store of the chain whose customer matches it — same ID
 * number, phone or email — gets a BLOCKING customer alert on every
 * transaction (rule 61). Pure: identity normalizing + matching.
 */

export type FlagIdentity = {
  id_number: string | null
  phone: string | null
  email: string | null
}

export const CHAIN_FLAG_REASON_MAX = 1000

/** "D123-456 78" → "D12345678"; under 3 characters = none. */
export function normIdNumber(v: string | null | undefined): string | null {
  const s = (v ?? '').toUpperCase().replace(/[\s-]/g, '')
  return s.length >= 3 ? s.slice(0, 40) : null
}

/** The last 10 digits; fewer than 10 digits = none. */
export function normPhone(v: string | null | undefined): string | null {
  const d = (v ?? '').replace(/\D/g, '')
  return d.length >= 10 ? d.slice(-10) : null
}

export function normEmail(v: string | null | undefined): string | null {
  const s = (v ?? '').trim().toLowerCase()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s.slice(0, 320) : null
}

/** What a flag on this customer would match on. */
export function flagIdentityOf(c: {
  id_number: string | null
  phone: string | null
  email: string | null
}): FlagIdentity {
  return { id_number: normIdNumber(c.id_number), phone: normPhone(c.phone), email: normEmail(c.email) }
}

/** The values to look a customer up by: both phones, the ID, the email. */
export function customerMatchKeys(c: {
  id_number: string | null
  phone: string | null
  phone_alt?: string | null
  email: string | null
}): { ids: string[]; phones: string[]; emails: string[] } {
  const ids = [normIdNumber(c.id_number)].filter((v): v is string => !!v)
  const phones = [...new Set([normPhone(c.phone), normPhone(c.phone_alt)].filter((v): v is string => !!v))]
  const emails = [normEmail(c.email)].filter((v): v is string => !!v)
  return { ids, phones, emails }
}

/** Does a flag match this customer? Any one of ID, phone, email. */
export function flagMatches(
  flag: FlagIdentity,
  keys: { ids: string[]; phones: string[]; emails: string[] },
): boolean {
  return (
    (!!flag.id_number && keys.ids.includes(flag.id_number)) ||
    (!!flag.phone && keys.phones.includes(flag.phone)) ||
    (!!flag.email && keys.emails.includes(flag.email))
  )
}
