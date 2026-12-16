/**
 * Channel order amounts (rule 73): decimal strings → whole cents and back,
 * never floats. Shared by every channel's order parser. Pure.
 */

/** "12", "12.3", "12.34" (or a JSON number) → cents; anything else → null. */
export function toCents(v: unknown): number | null {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : ''
  const m = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(s)
  if (!m) return null
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'))
}

export function centsText(c: number): string {
  const neg = c < 0
  const a = Math.abs(c)
  return `${neg ? '-' : ''}${Math.floor(a / 100)}.${String(a % 100).padStart(2, '0')}`
}
