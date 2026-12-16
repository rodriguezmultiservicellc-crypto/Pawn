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
