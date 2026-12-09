/**
 * Supplier catalog file → catalog rows (patches/0217; Eddy, 2026-12-09, the
 * Quality Gold brief). Pure, client-safe: the browser uses it to guess the
 * column mapping and show a preview; the SERVER runs mapSupplierRows again on
 * every batch before supplier_catalog_load — never trust the browser's rows.
 *
 * The real Quality Gold layout is not known yet: the mapping is chosen on
 * screen and saved on the connection (supplier_connections.column_map).
 */

export const SUPPLIER_FIELDS = [
  'style_number',
  'description',
  'category',
  'metal',
  'karat',
  'weight_grams',
  'weight_dwt',
  'dimensions',
  'cost',
  'msrp',
  'in_stock',
  'stock_qty',
  'image_1',
  'image_2',
  'image_3',
] as const
export type SupplierField = (typeof SUPPLIER_FIELDS)[number]

/** Our field → the file's column header (exact text). */
export type SupplierMapping = Partial<Record<SupplierField, string>>

export type CatalogRow = {
  style_number: string
  description: string | null
  category: string | null
  metal: string | null
  karat: string | null
  weight_grams: number | null
  dimensions: string | null
  cost: number | null
  msrp: number | null
  in_stock: boolean | null
  stock_qty: number | null
  image_urls: string[]
}

export type CatalogProblem = { row: number; reason: CatalogProblemReason }
export type CatalogProblemReason = 'no_style' | 'duplicate_style' | 'bad_cost' | 'bad_msrp' | 'bad_weight' | 'bad_qty' | 'bad_image'

/** Words a supplier's header may use for each field (compared without case,
 *  spaces or punctuation). The first header that matches wins. */
const SYNONYMS: Record<SupplierField, string[]> = {
  style_number: ['style', 'stylenumber', 'styleno', 'style#', 'stylenum', 'itemnumber', 'itemno', 'item', 'sku', 'productcode', 'partnumber', 'model'],
  description: ['description', 'desc', 'productname', 'itemdescription', 'title', 'name', 'longdescription'],
  category: ['category', 'producttype', 'type', 'class', 'department', 'subcategory'],
  metal: ['metal', 'metaltype', 'material', 'metalcolor', 'color'],
  karat: ['karat', 'kt', 'purity', 'metalpurity', 'quality', 'fineness'],
  weight_grams: ['weight', 'grams', 'gramweight', 'weightg', 'weightgrams', 'avgweight', 'approxweight', 'averageweight', 'metalweight'],
  weight_dwt: ['dwt', 'pennyweight', 'weightdwt'],
  dimensions: ['dimensions', 'size', 'length', 'width', 'measurements', 'dimension'],
  cost: ['cost', 'yourcost', 'netprice', 'dealerprice', 'wholesale', 'wholesaleprice', 'price', 'unitprice', 'netcost'],
  msrp: ['msrp', 'retail', 'retailprice', 'suggestedretail', 'listprice', 'srp'],
  in_stock: ['instock', 'availability', 'available', 'stockstatus', 'status', 'instockflag'],
  stock_qty: ['qty', 'quantity', 'onhand', 'stockqty', 'availableqty', 'qtyavailable', 'inventory', 'stock'],
  image_1: ['image', 'imageurl', 'imagelink', 'image1', 'imageurl1', 'photo', 'picture', 'img', 'mainimage'],
  image_2: ['image2', 'imageurl2', 'altimage', 'image2url'],
  image_3: ['image3', 'imageurl3', 'image3url'],
}

const key = (h: string) => h.toLowerCase().replace(/[^a-z0-9#]/g, '')

/** Guess the mapping from the file's headers; a header is used once. */
export function guessMapping(headers: readonly string[]): SupplierMapping {
  const used = new Set<string>()
  const out: SupplierMapping = {}
  for (const field of SUPPLIER_FIELDS) {
    for (const word of SYNONYMS[field]) {
      const hit = headers.find((h) => !used.has(h) && key(h) === word)
      if (hit) {
        out[field] = hit
        used.add(hit)
        break
      }
    }
  }
  return out
}

/** A saved mapping kept only where the header is still in the file. */
export function keepMapping(saved: unknown, headers: readonly string[]): SupplierMapping {
  const out: SupplierMapping = {}
  if (!saved || typeof saved !== 'object') return out
  for (const field of SUPPLIER_FIELDS) {
    const h = (saved as Record<string, unknown>)[field]
    if (typeof h === 'string' && headers.includes(h)) out[field] = h
  }
  return out
}

const DWT_TO_GRAMS = 1.55517384

function text(v: unknown, max: number): string | null {
  if (v == null) return null
  const s = String(v).replace(/\s+/g, ' ').trim()
  return s ? s.slice(0, max) : null
}

/** "$1,234.50" → 1234.5; '' → null; anything else → NaN (a problem). */
function amount(v: unknown): number | null {
  const s = text(v, 60)
  if (s == null) return null
  const n = Number(s.replace(/[$,\s]/g, ''))
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 10000) / 10000 : NaN
}

/** "5.5 g" / "5.5" → 5.5 */
function grams(v: unknown): number | null {
  const s = text(v, 60)
  if (s == null) return null
  const m = /^(\d+(?:\.\d+)?)\s*(g|gr|grams?|dwt)?$/i.exec(s.replace(/,/g, '.'))
  if (!m) return NaN
  const n = Number(m[1])
  return /dwt/i.test(m[2] ?? '') ? n * DWT_TO_GRAMS : n
}

function yesNo(v: unknown): boolean | null {
  const s = text(v, 40)?.toLowerCase()
  if (!s) return null
  if (['y', 'yes', 'true', '1', 'in stock', 'instock', 'available', 'active', 'si', 'sí'].includes(s)) return true
  if (['n', 'no', 'false', '0', 'out of stock', 'outofstock', 'unavailable', 'discontinued', 'inactive', 'backorder'].includes(s)) return false
  return null
}

function count(v: unknown): number | null {
  const s = text(v, 20)
  if (s == null) return null
  const n = Number(s.replace(/,/g, ''))
  return Number.isInteger(n) && n >= 0 ? n : NaN
}

/** http(s) links only, several per cell allowed (comma / | / ; / space). */
function images(cells: unknown[]): { urls: string[]; bad: boolean } {
  const urls: string[] = []
  let bad = false
  for (const c of cells) {
    const s = text(c, 4000)
    if (!s) continue
    for (const part of s.split(/[\s,;|]+/)) {
      if (!part) continue
      if (/^https?:\/\/[^\s"'<>]+$/i.test(part) && part.length <= 1000) {
        if (!urls.includes(part)) urls.push(part)
      } else bad = true
    }
  }
  return { urls: urls.slice(0, 10), bad }
}

/**
 * Rows of the file (header → cell) → catalog rows. A row without a style
 * number is refused; a style number already seen in THIS call is refused as a
 * duplicate (the first wins). A bad cost / weight / qty / image is left empty
 * and reported, the row still loads. Problems are numbered as the
 * spreadsheet shows them (header = row 1): `rowNumbers[i]` when given (the
 * server gets batches), else `firstRow + i`.
 */
export function mapSupplierRows(
  rows: ReadonlyArray<Record<string, unknown>>,
  mapping: SupplierMapping,
  firstRow = 2,
  seen: Set<string> = new Set(),
  rowNumbers?: ReadonlyArray<number>,
): { rows: CatalogRow[]; problems: CatalogProblem[]; rejected: number } {
  const out: CatalogRow[] = []
  const problems: CatalogProblem[] = []
  let rejected = 0
  const cell = (r: Record<string, unknown>, f: SupplierField) => (mapping[f] ? r[mapping[f] as string] : undefined)

  rows.forEach((r, i) => {
    const rowNo = rowNumbers?.[i] ?? firstRow + i
    const style = text(cell(r, 'style_number'), 80)
    if (!style) {
      rejected++
      problems.push({ row: rowNo, reason: 'no_style' })
      return
    }
    const styleKey = style.toLowerCase()
    if (seen.has(styleKey)) {
      rejected++
      problems.push({ row: rowNo, reason: 'duplicate_style' })
      return
    }
    seen.add(styleKey)

    const cost = amount(cell(r, 'cost'))
    if (Number.isNaN(cost)) problems.push({ row: rowNo, reason: 'bad_cost' })
    const msrp = amount(cell(r, 'msrp'))
    if (Number.isNaN(msrp)) problems.push({ row: rowNo, reason: 'bad_msrp' })
    let weight = grams(cell(r, 'weight_grams'))
    if (weight == null && mapping.weight_dwt) {
      const dwt = grams(cell(r, 'weight_dwt'))
      weight = dwt == null || Number.isNaN(dwt) ? dwt : dwt * DWT_TO_GRAMS
    }
    if (Number.isNaN(weight)) problems.push({ row: rowNo, reason: 'bad_weight' })
    const qty = count(cell(r, 'stock_qty'))
    if (Number.isNaN(qty)) problems.push({ row: rowNo, reason: 'bad_qty' })
    const img = images([cell(r, 'image_1'), cell(r, 'image_2'), cell(r, 'image_3')])
    if (img.bad) problems.push({ row: rowNo, reason: 'bad_image' })

    const qtyOk = qty == null || Number.isNaN(qty) ? null : qty
    let inStock = yesNo(cell(r, 'in_stock'))
    if (inStock == null && qtyOk != null) inStock = qtyOk > 0

    out.push({
      style_number: style,
      description: text(cell(r, 'description'), 2000),
      category: text(cell(r, 'category'), 120),
      metal: text(cell(r, 'metal'), 120),
      karat: text(cell(r, 'karat'), 40),
      weight_grams: weight == null || Number.isNaN(weight) ? null : Math.round(weight * 10000) / 10000,
      dimensions: text(cell(r, 'dimensions'), 255),
      cost: cost == null || Number.isNaN(cost) ? null : cost,
      msrp: msrp == null || Number.isNaN(msrp) ? null : msrp,
      in_stock: inStock,
      stock_qty: qtyOk,
      image_urls: img.urls,
    })
  })
  return { rows: out, problems, rejected }
}

/** Rows per batch the browser sends (well under the 4 MB action body cap). */
export const IMPORT_BATCH = 1000
