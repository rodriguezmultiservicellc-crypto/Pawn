/**
 * Money of the Websites add-on (patches/0257). Pure.
 *
 * `billing_addon_prices.amount_monthly` is numeric(18,4) in WHOLE CENTS (rule
 * 11; a CHECK refuses 12.345). Stripe takes integer cents. This is the ONE
 * converter between the two: string math, never a float multiplication, and
 * anything that is not a plain non-negative amount of whole cents is refused
 * (null) — never rounded.
 */

/** The yearly price of an add-on is 12 × its monthly price (Eddy, 2026-12-15, plan answer 3). */
export const YEARLY_MONTHS = 12

/** Largest amount accepted, in cents ($9,999,999.99 — far above any add-on). */
const MAX_CENTS = 999_999_999

/**
 * Dollars (a numeric from the database, as a number or a string) → integer
 * cents. `12.34` → 1234, `'12.3400'` → 1234, `5` → 500. Null for a negative,
 * a non-number, more than 2 decimals that are not zero (`12.345`), or a
 * value a float could not hold exactly (`0.30000000000000004`).
 */
export function amountToCents(amount: number | string | null | undefined): number | null {
  if (amount === null || amount === undefined) return null
  if (typeof amount === 'number' && !Number.isFinite(amount)) return null
  const text = (typeof amount === 'number' ? String(amount) : amount).trim()
  const m = /^(\d{1,7})(?:\.(\d+))?$/.exec(text)
  if (!m) return null
  const whole = m[1]
  const frac = m[2] ?? ''
  // Past the cents, only zeros (numeric(18,4) prints 12.3400).
  if (frac.length > 2 && !/^0+$/.test(frac.slice(2))) return null
  const cents = Number(whole) * 100 + Number((frac.slice(0, 2) + '00').slice(0, 2))
  if (!Number.isSafeInteger(cents) || cents > MAX_CENTS) return null
  return cents
}

/** Integer cents → the dollars text the database stores: 1234 → "12.34", 500 → "5.00". */
export function centsToAmount(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0 || cents > MAX_CENTS) throw new Error(`bad_cents:${cents}`)
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`
}

export type AmountParse = { ok: true; cents: number } | { ok: false; error: 'amount_invalid' | 'amount_fraction' }

/**
 * What the superadmin typed as a monthly price → cents. Blank = 0 (free /
 * included). "$1,234.5" is read as 1234.50. A part of a cent (12.345) is
 * refused, never rounded; so is a negative or anything that is not a number.
 */
export function parseAdminAmount(text: string): AmountParse {
  const t = text.trim().replace(/^\$/, '').replace(/,/g, '').trim()
  if (t === '') return { ok: true, cents: 0 }
  if (!/^\d{1,7}(?:\.\d*)?$/.test(t) && !/^\.\d+$/.test(t)) return { ok: false, error: 'amount_invalid' }
  const normalized = t.startsWith('.') ? `0${t}` : t.endsWith('.') ? t.slice(0, -1) : t
  const cents = amountToCents(normalized)
  if (cents === null) return { ok: false, error: /\.\d{3,}/.test(normalized) ? 'amount_fraction' : 'amount_invalid' }
  return { ok: true, cents }
}

/** The amount charged per billing interval: the monthly cents, or 12 × for a yearly subscription. */
export function centsForInterval(monthlyCents: number, interval: 'month' | 'year'): number {
  return interval === 'year' ? monthlyCents * YEARLY_MONTHS : monthlyCents
}

/** Cents as US dollars for a screen: 1234 → "$12.34", 2000 → "$20". */
export function formatAddonCents(cents: number): string {
  const whole = Math.floor(cents / 100)
  const rest = cents % 100
  const grouped = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return rest === 0 ? `$${grouped}` : `$${grouped}.${String(rest).padStart(2, '0')}`
}
