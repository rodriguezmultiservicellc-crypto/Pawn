/**
 * Quality Gold's PUBLIC product answer → one catalog row (rule 60; Eddy,
 * 2026-12-09: "I did it from the open page without being logged in").
 * Pure. The answer's shape comes from the public qgold.com product page
 * (captured 2026-12-09): `ps/<style>` finds the item, `pd/<name>/<style>`
 * has its details. Without a login the dealer cost (WholesalePrice) is
 * empty: the clerk types the cost from the book.
 */
import type { CatalogRow } from './fields'

export const QGOLD_IMAGE_BASE = 'https://images.jewelers.services/qgrepo/'

/** A style number as Quality Gold writes them: letters, digits, - . / */
export function cleanQgoldStyle(raw: string): string | null {
  const s = String(raw ?? '').trim().toUpperCase()
  return /^[A-Z0-9][A-Z0-9./-]{0,39}$/.test(s) ? s : null
}

type PsResult = { Style?: string; URLDescription?: string }
type Spec = { Specification?: string; Value?: string }
type Img = { FileName?: string; SortOrder?: number; DisplayImage?: string }
type PdAnswer = {
  Product?: {
    Style?: string
    Description?: string
    MSRP?: number | null
    WholesalePrice?: number | null
    MetalDescription?: string | null
    AvgWeight?: number | null
    IsDiscontinued?: boolean
  } | null
  AvailableStock?: number | null
  Images?: Img[] | null
  Specifications?: Spec[] | null
}

/** The search answer's hit for this style (case does not matter): exactly it,
 *  else its sized version — the book prints "QR7649", Quality Gold lists the
 *  stocked size "QR7649-6" (Eddy, 2026-12-09). Never a different style
 *  ("QR76" does not take "QR7649-6"). */
export function qgoldSearchHit(ps: unknown, style: string): { style: string; urlDescription: string } | null {
  const results = (ps as { IndexedProducts?: { Results?: PsResult[] } } | null)?.IndexedProducts?.Results ?? []
  const want = style.toUpperCase()
  const styleOf = (r: PsResult) => String(r.Style ?? '').toUpperCase()
  const hit = results.find((r) => styleOf(r) === want) ?? results.find((r) => styleOf(r).startsWith(`${want}-`))
  if (!hit?.Style || !hit.URLDescription) return null
  return { style: hit.Style, urlDescription: hit.URLDescription }
}

const money = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v * 10000) / 10000 : null)

/** The detail answer → a catalog row (cost empty unless the answer has it). */
export function qgoldItemFromDetail(pd: unknown): { row: CatalogRow; discontinued: boolean } | null {
  const a = pd as PdAnswer | null
  const p = a?.Product
  if (!p?.Style) return null
  const specs = new Map<string, string>()
  for (const s of a?.Specifications ?? []) {
    if (s.Specification && s.Value && s.Value.trim()) specs.set(s.Specification.trim(), s.Value.trim())
  }
  const metal = p.MetalDescription?.trim() || null
  const karat = specs.get('Material: Primary - Purity') ?? (metal ? /\b(\d{1,2}k|\d{3})\b/i.exec(metal)?.[1]?.toUpperCase() ?? null : null)
  // Sizes the page lists in mm (band width, top length, length…), not stones.
  const dims = [...specs.entries()]
    .filter(([k, v]) => /(width|length|thickness|height|diameter)/i.test(k) && !/stone/i.test(k) && /\d/.test(v))
    .map(([k, v]) => `${k} ${v}`)
    .join(' · ')
  const weightUnit = (specs.get('Item Weight U/M') ?? 'gm').toLowerCase()
  const w = typeof p.AvgWeight === 'number' && p.AvgWeight > 0 ? p.AvgWeight * (weightUnit.startsWith('dwt') ? 1.55517384 : 1) : null
  const qty = typeof a?.AvailableStock === 'number' && a.AvailableStock >= 0 ? Math.trunc(a.AvailableStock) : null
  const images = (a?.Images ?? [])
    .filter((i) => i.FileName && i.DisplayImage !== 'N')
    .sort((x, y) => (x.SortOrder ?? 0) - (y.SortOrder ?? 0))
    .map((i) => QGOLD_IMAGE_BASE + encodeURIComponent(i.FileName as string))
    .slice(0, 10)
  return {
    discontinued: !!p.IsDiscontinued,
    row: {
      style_number: p.Style,
      description: p.Description?.trim().slice(0, 2000) || null,
      category: (specs.get('Jewelry Type') ?? specs.get('Product Type') ?? null)?.slice(0, 120) ?? null,
      metal: metal?.slice(0, 120) ?? null,
      karat: karat?.slice(0, 40) ?? null,
      weight_grams: w == null ? null : Math.round(w * 10000) / 10000,
      dimensions: dims ? dims.slice(0, 255) : null,
      cost: money(p.WholesalePrice),
      msrp: money(p.MSRP),
      in_stock: qty == null ? null : qty > 0,
      stock_qty: qty,
      image_urls: images,
    },
  }
}

/** Hosts a supplier picture may be COPIED from (into the store's own photos,
 *  Eddy 2026-12-09: "the pictures didn't get imported"). Anything else is
 *  never fetched by the server — a typed link must not make it call out. */
const COPYABLE_IMAGE_HOSTS = new Set(['images.jewelers.services'])

/** The address to fetch a supplier picture from, sized for a store photo,
 *  or null when it may not be copied. Pure. */
export function copyableImageUrl(raw: string, size = 1000): string | null {
  let u: URL
  try {
    u = new URL(String(raw ?? '').trim())
  } catch {
    return null
  }
  if (u.protocol !== 'https:' || !COPYABLE_IMAGE_HOSTS.has(u.hostname) || u.username || u.password || u.port) return null
  if (!/\.(jpe?g|png|webp)$/i.test(u.pathname)) return null
  u.search = `?w=${size}&h=${size}`
  u.hash = ''
  return u.toString()
}
