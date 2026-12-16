/**
 * The website builder's style catalog (Tocoloro publishes it; Sol caches it in
 * storefront_styles / storefront_style_colors, patches/0257). Pure.
 *
 * The file's shape is the handoff to Tocoloro (schema 1):
 *   { schema: 1, version, styles: [{ slug, name_en, name_es?, description_en?,
 *     description_es?, premium?, preview_image_url?, demo_url?,
 *     colors: [{ slug, name_en, name_es?, swatch: [bg, accent] }] }] }
 * Unknown fields are ignored; a schema Sol does not know is refused (the last
 * good catalog stays). `premium` is a hint only — a style is premium in Sol
 * when Sol's admin gives it a price.
 *
 * The limits and patterns below are ALSO the CHECKs of the two tables in
 * 0257 — change both.
 */

export const CATALOG_SCHEMA = 1
export const MAX_STYLES = 50
export const MAX_COLORS_PER_STYLE = 12
export const MAX_CATALOG_BYTES = 256 * 1024
export const SLUG_RE = /^[a-z0-9-]{1,40}$/
const HEX_RE = /^#[0-9a-f]{6}$/
const MAX_NAME = 60
const MAX_DESCRIPTION = 400
const MAX_URL = 500
const MAX_VERSION = 100

export type CatalogColor = {
  slug: string
  nameEn: string
  nameEs: string | null
  /** [background, accent], lower-case #rrggbb. */
  swatch: [string, string]
}

export type CatalogStyle = {
  slug: string
  nameEn: string
  nameEs: string | null
  descriptionEn: string | null
  descriptionEs: string | null
  premium: boolean
  previewImageUrl: string | null
  demoUrl: string | null
  colors: CatalogColor[]
}

export type StyleCatalog = { version: string; styles: CatalogStyle[] }

export type CatalogError =
  | 'not_json'
  | 'not_object'
  | 'unknown_schema'
  | 'bad_version'
  | 'no_styles'
  | 'too_many_styles'
  | 'no_colors'
  | 'too_many_colors'
  | 'bad_slug'
  | 'duplicate_slug'
  | 'bad_name'
  | 'bad_description'
  | 'bad_premium'
  | 'bad_url'
  | 'bad_swatch'

export type CatalogParse = { ok: true; catalog: StyleCatalog } | { ok: false; error: CatalogError; at?: string }

class Refusal {
  constructor(
    readonly error: CatalogError,
    readonly at?: string,
  ) {}
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Required text: trimmed, 1..max. */
function required(v: unknown, max: number, error: CatalogError, at: string): string {
  const s = typeof v === 'string' ? v.trim() : ''
  if (!s || s.length > max) throw new Refusal(error, at)
  return s
}

/** Optional text: absent / null / blank = null; otherwise trimmed, ≤ max. */
function optional(v: unknown, max: number, error: CatalogError, at: string): string | null {
  if (v === undefined || v === null) return null
  if (typeof v !== 'string') throw new Refusal(error, at)
  const s = v.trim()
  if (!s) return null
  if (s.length > max) throw new Refusal(error, at)
  return s
}

/** Optional https URL, no user / password. */
function httpsUrl(v: unknown, at: string): string | null {
  const s = optional(v, MAX_URL, 'bad_url', at)
  if (s === null) return null
  let u: URL
  try {
    u = new URL(s)
  } catch {
    throw new Refusal('bad_url', at)
  }
  if (u.protocol !== 'https:' || u.username || u.password || !u.hostname) throw new Refusal('bad_url', at)
  return s
}

function slugOf(v: unknown, at: string): string {
  if (typeof v !== 'string' || !SLUG_RE.test(v)) throw new Refusal('bad_slug', at)
  return v
}

function swatchOf(v: unknown, at: string): [string, string] {
  if (!Array.isArray(v) || v.length !== 2) throw new Refusal('bad_swatch', at)
  const out = v.map((x) => (typeof x === 'string' ? x.toLowerCase() : ''))
  if (!out.every((x) => HEX_RE.test(x))) throw new Refusal('bad_swatch', at)
  return [out[0], out[1]]
}

function colorOf(raw: unknown, at: string): CatalogColor {
  const r = isObject(raw) ? raw : {}
  return {
    slug: slugOf(r.slug, `${at}.slug`),
    nameEn: required(r.name_en, MAX_NAME, 'bad_name', `${at}.name_en`),
    nameEs: optional(r.name_es, MAX_NAME, 'bad_name', `${at}.name_es`),
    swatch: swatchOf(r.swatch, `${at}.swatch`),
  }
}

function styleOf(raw: unknown, at: string): CatalogStyle {
  const r = isObject(raw) ? raw : {}
  const slug = slugOf(r.slug, `${at}.slug`)
  const nameEn = required(r.name_en, MAX_NAME, 'bad_name', `${at}.name_en`)
  const nameEs = optional(r.name_es, MAX_NAME, 'bad_name', `${at}.name_es`)
  const descriptionEn = optional(r.description_en, MAX_DESCRIPTION, 'bad_description', `${at}.description_en`)
  const descriptionEs = optional(r.description_es, MAX_DESCRIPTION, 'bad_description', `${at}.description_es`)
  if (r.premium !== undefined && r.premium !== null && typeof r.premium !== 'boolean') {
    throw new Refusal('bad_premium', `${at}.premium`)
  }
  const previewImageUrl = httpsUrl(r.preview_image_url, `${at}.preview_image_url`)
  const demoUrl = httpsUrl(r.demo_url, `${at}.demo_url`)
  if (!Array.isArray(r.colors) || r.colors.length === 0) throw new Refusal('no_colors', `${at}.colors`)
  if (r.colors.length > MAX_COLORS_PER_STYLE) throw new Refusal('too_many_colors', `${at}.colors`)
  const seen = new Set<string>()
  const colors = r.colors.map((c, i) => {
    const color = colorOf(c, `${at}.colors[${i}]`)
    if (seen.has(color.slug)) throw new Refusal('duplicate_slug', `${at}.colors[${i}].slug`)
    seen.add(color.slug)
    return color
  })
  return { slug, nameEn, nameEs, descriptionEn, descriptionEs, premium: r.premium === true, previewImageUrl, demoUrl, colors }
}

/** The catalog file (already JSON-parsed, untrusted) → a clean catalog, or the first thing wrong with it. */
export function parseStyleCatalog(raw: unknown): CatalogParse {
  try {
    if (!isObject(raw)) throw new Refusal('not_object')
    if (raw.schema !== CATALOG_SCHEMA) throw new Refusal('unknown_schema', 'schema')
    const version = required(raw.version, MAX_VERSION, 'bad_version', 'version')
    if (!Array.isArray(raw.styles) || raw.styles.length === 0) throw new Refusal('no_styles', 'styles')
    if (raw.styles.length > MAX_STYLES) throw new Refusal('too_many_styles', 'styles')
    const seen = new Set<string>()
    const styles = raw.styles.map((s, i) => {
      const style = styleOf(s, `styles[${i}]`)
      if (seen.has(style.slug)) throw new Refusal('duplicate_slug', `styles[${i}].slug`)
      seen.add(style.slug)
      return style
    })
    return { ok: true, catalog: { version, styles } }
  } catch (err) {
    if (err instanceof Refusal) return err.at ? { ok: false, error: err.error, at: err.at } : { ok: false, error: err.error }
    throw err
  }
}

/** The file's text → parseStyleCatalog. The byte cap is the fetcher's. */
export function parseStyleCatalogText(text: string): CatalogParse {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, error: 'not_json' }
  }
  return parseStyleCatalog(raw)
}

export type DbCatalogColor = { slug: string; name_en: string; name_es: string | null; swatch: [string, string]; sort: number }
export type DbCatalogStyle = {
  slug: string
  name_en: string
  name_es: string | null
  description_en: string | null
  description_es: string | null
  premium: boolean
  preview_image_url: string | null
  demo_url: string | null
  sort: number
  colors: DbCatalogColor[]
}

/** The clean catalog as storefront_style_catalog_apply's p_styles (the file's shape, + sort = position). */
export function catalogForDatabase(catalog: StyleCatalog): DbCatalogStyle[] {
  return catalog.styles.map((s, i) => ({
    slug: s.slug,
    name_en: s.nameEn,
    name_es: s.nameEs,
    description_en: s.descriptionEn,
    description_es: s.descriptionEs,
    premium: s.premium,
    preview_image_url: s.previewImageUrl,
    demo_url: s.demoUrl,
    sort: i,
    colors: s.colors.map((c, j) => ({ slug: c.slug, name_en: c.nameEn, name_es: c.nameEs, swatch: c.swatch, sort: j })),
  }))
}

/** No good read of the file for longer than this = a warning on System health (the cron is daily). */
export const CATALOG_STALE_HOURS = 48

export type CatalogHealthRow = {
  version: string
  checked_at: string | null
  last_error: string | null
  last_error_at: string | null
}

export type CatalogHealth = {
  status: 'ok' | 'warning' | 'unknown'
  detail: 'not_set_up' | 'unreadable' | 'not_fetched' | 'ok' | 'error' | 'stale'
  /** The version (ok / stale / not_fetched) or the last error (error). */
  note?: string
}

/**
 * System health's verdict on the catalog (rule 66): `configured` = the
 * address is set; `row` = storefront_style_catalog, null when it could not be
 * read (never "ok" on a failed read).
 */
export function catalogHealth(configured: boolean, row: CatalogHealthRow | null, nowMs: number): CatalogHealth {
  if (!configured) return { status: 'unknown', detail: 'not_set_up' }
  if (!row) return { status: 'unknown', detail: 'unreadable' }
  const checked = row.checked_at ? Date.parse(row.checked_at) : null
  const failed = row.last_error && row.last_error_at ? Date.parse(row.last_error_at) : null
  if (failed !== null && (checked === null || failed > checked)) {
    return { status: 'warning', detail: 'error', note: row.last_error ?? '' }
  }
  if (checked === null) return { status: 'unknown', detail: 'not_fetched', note: row.version }
  if (nowMs - checked > CATALOG_STALE_HOURS * 3_600_000) return { status: 'warning', detail: 'stale', note: row.version }
  return { status: 'ok', detail: 'ok', note: row.version }
}

export type CachedStyle ={ slug: string; removed: boolean; colors: Array<{ slug: string; removed: boolean }> }

export type CatalogDiff = {
  addedStyles: string[]
  removedStyles: string[]
  restoredStyles: string[]
  /** `style/color` */
  addedColors: string[]
  removedColors: string[]
  restoredColors: string[]
}

/**
 * What applying `next` does to the cached catalog — the same rules as
 * storefront_style_catalog_apply: a style or color missing from the file is
 * removed (a missing style's colors with it), one listed again comes back.
 */
export function catalogDiff(current: readonly CachedStyle[], next: StyleCatalog): CatalogDiff {
  const d: CatalogDiff = { addedStyles: [], removedStyles: [], restoredStyles: [], addedColors: [], removedColors: [], restoredColors: [] }
  const cur = new Map(current.map((s) => [s.slug, s]))
  const listed = new Set(next.styles.map((s) => s.slug))

  for (const s of next.styles) {
    const was = cur.get(s.slug)
    if (!was) d.addedStyles.push(s.slug)
    else if (was.removed) d.restoredStyles.push(s.slug)
    const wasColors = new Map((was?.colors ?? []).map((c) => [c.slug, c]))
    const listedColors = new Set(s.colors.map((c) => c.slug))
    for (const c of s.colors) {
      const wc = wasColors.get(c.slug)
      if (!wc) d.addedColors.push(`${s.slug}/${c.slug}`)
      else if (wc.removed) d.restoredColors.push(`${s.slug}/${c.slug}`)
    }
    for (const wc of was?.colors ?? []) {
      if (!wc.removed && !listedColors.has(wc.slug)) d.removedColors.push(`${s.slug}/${wc.slug}`)
    }
  }
  for (const s of current) {
    if (listed.has(s.slug)) continue
    if (!s.removed) d.removedStyles.push(s.slug)
    for (const c of s.colors) if (!c.removed) d.removedColors.push(`${s.slug}/${c.slug}`)
  }
  return d
}
