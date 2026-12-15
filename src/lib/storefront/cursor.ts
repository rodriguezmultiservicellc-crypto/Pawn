/**
 * The opaque cursor of GET /items: the last row's changed_at AS THE DATABASE
 * PRINTED IT (microseconds kept — a millisecond JS Date would skip or repeat
 * rows) and its sku, base64url JSON. Pure.
 */

export type ItemsCursor = { at: string; sku: string }

export function encodeCursor(c: ItemsCursor): string {
  return Buffer.from(JSON.stringify([c.at, c.sku]), 'utf8').toString('base64url')
}

export function decodeCursor(raw: string | null | undefined): ItemsCursor | null {
  if (!raw || raw.length > 400 || !/^[A-Za-z0-9_-]+$/.test(raw)) return null
  try {
    const v: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'))
    if (
      Array.isArray(v) && v.length === 2 &&
      typeof v[0] === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v[0]) && !Number.isNaN(Date.parse(v[0])) &&
      typeof v[1] === 'string' && v[1].length >= 1 && v[1].length <= 100
    ) {
      return { at: v[0], sku: v[1] }
    }
  } catch {
    /* not ours */
  }
  return null
}
