/**
 * Money (and weights, carats, rates) as the Storefront API sends them: a
 * string with four decimals, "1250.0000" — never a float on the wire
 * (rule 11). Pure. The value is the database's; this only prints it.
 */

export function dec4(v: number | string): string {
  if (typeof v === 'string' && v.trim() === '') throw new Error('not_a_number')
  const n = typeof v === 'number' ? v : Number(v.trim())
  if (!Number.isFinite(n)) throw new Error(`not_a_number: ${String(v)}`)
  const units = Math.round(n * 10_000)
  if (!Number.isSafeInteger(units)) throw new Error(`too_large: ${String(v)}`)
  const sign = units < 0 ? '-' : ''
  const abs = Math.abs(units)
  return `${sign}${Math.floor(abs / 10_000)}.${String(abs % 10_000).padStart(4, '0')}`
}

export function dec4OrNull(v: number | string | null | undefined): string | null {
  return v == null ? null : dec4(v)
}
