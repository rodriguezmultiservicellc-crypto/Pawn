/**
 * A supplier catalog item → the fields of a NEW inventory piece (Eddy,
 * 2026-12-09: "add to inventory button"). Pure. The result is checked by the
 * same inventoryItemCreateSchema as Inventory > New item (purity rule 31,
 * consignment…), so this is not a second way to write inventory.
 *
 * One press = ONE piece the store now holds (rule 60: the catalog itself is
 * never inventory). Source 'new_stock', the supplier as source_vendor,
 * brand = the supplier, model = the style number; cost = the catalog cost;
 * price = cost + the store's markup (customerPrice). Pictures stay links: the
 * first one is noted in the staff memo, nothing is copied.
 */

export type CatalogForInventory = {
  style_number: string
  description: string | null
  category: string | null
  metal: string | null
  karat: string | null
  weight_grams: number | null
  cost: number | null
  image_urls: string[]
}

/** The supplier's metal words → our metal list (null = leave it empty). */
export function inventoryMetalOf(text: string | null): string | null {
  const t = (text ?? '').toLowerCase()
  if (!t) return null
  if (/two[- ]?tone|tri[- ]?colou?r|multi/.test(t)) return 'mixed'
  if (/platinum/.test(t)) return 'platinum'
  if (/palladium/.test(t)) return 'palladium'
  if (/sterling|silver|\b925\b/.test(t)) return 'silver'
  if (/titanium/.test(t)) return 'titanium'
  if (/tungsten/.test(t)) return 'tungsten'
  if (/stainless|steel/.test(t)) return 'stainless_steel'
  if (/gold|\b\d{1,2}\s?k(t|arat)?\b/.test(t)) {
    if (/white/.test(t)) return 'white_gold'
    if (/rose|pink/.test(t)) return 'rose_gold'
    return 'gold'
  }
  return 'other'
}

/** The supplier's category words → our inventory category. */
export function inventoryCategoryOf(text: string | null, description: string | null): string {
  const t = `${text ?? ''} ${description ?? ''}`.toLowerCase()
  if (/earring|stud|hoop/.test(t)) return 'earrings'
  if (/bracelet|bangle|anklet/.test(t)) return 'bracelet'
  if (/necklace|choker/.test(t)) return 'necklace'
  if (/pendant|charm|cross|medal/.test(t)) return 'pendant'
  if (/chain/.test(t)) return 'chain'
  if (/watch/.test(t)) return 'watch'
  if (/ring|band/.test(t)) return 'ring'
  if (/coin/.test(t)) return 'coin'
  if (/bullion|bar\b/.test(t)) return 'bullion'
  return 'other'
}

/** The raw fields for inventoryItemCreateSchema (strings, as the form sends). */
export function inventoryFieldsFromCatalog(
  item: CatalogForInventory,
  opts: { supplierName: string; vendorName: string; price: number | null; today: string },
): Record<string, string> {
  const metal = inventoryMetalOf(item.metal)
  const memo = [`${opts.supplierName} ${item.style_number}`, item.image_urls[0] ?? ''].filter(Boolean).join(' · ')
  return {
    description: (item.description || item.style_number).slice(0, 500),
    category: inventoryCategoryOf(item.category, item.description),
    brand: opts.supplierName,
    model: item.style_number,
    metal: metal ?? '',
    karat: metal ? (item.karat ?? '') : '',
    weight_grams: item.weight_grams == null ? '' : String(item.weight_grams),
    cost_basis: item.cost == null ? '' : String(item.cost),
    acquired_cost: item.cost == null ? '' : String(item.cost),
    list_price: opts.price == null ? '' : String(opts.price),
    source: 'new_stock',
    // A catalog item is the supplier's new stock (Eddy, 2026-12-10).
    condition: 'new',
    source_vendor: opts.vendorName,
    acquired_at: opts.today,
    location: 'case',
    status: 'available',
    staff_memo: memo.slice(0, 2000),
  }
}

/** What Receive inventory fills from a catalog item ("add by item number",
 *  Eddy 2026-12-09): ONE per-piece group — rate = the catalog cost, the
 *  item's metal + purity (bare, as the purity box takes it: "14", "925"),
 *  one piece. Every value stays editable on the screen; the server prices
 *  the receipt again as for any typed group (rule 38). */
export type ReceivingDraft = {
  metal: string
  karat: string
  rate: string
  label: string
  description: string
  category: string
  weight: string
  listPrice: string
  /** The item's picture links: copied onto every piece of the group after
   *  the receipt is written (copySupplierPictures). */
  imageUrls: string[]
}

export function receivingDraftFromCatalog(
  item: Omit<CatalogForInventory, 'image_urls'> & { image_urls?: string[] },
  opts: { supplierName: string; price: number | null; purityOf: (metal: string, raw: string | null) => string },
): ReceivingDraft {
  const metal = inventoryMetalOf(item.metal) ?? 'other'
  const desc = item.description || item.style_number
  return {
    metal,
    karat: opts.purityOf(metal, item.karat),
    rate: item.cost == null ? '' : String(item.cost),
    label: `${opts.supplierName} ${item.style_number}`.slice(0, 200),
    description: `${desc} (${item.style_number})`.slice(0, 500),
    category: inventoryCategoryOf(item.category, item.description),
    weight: item.weight_grams == null ? '' : String(item.weight_grams),
    listPrice: opts.price == null ? '' : String(opts.price),
    imageUrls: (item.image_urls ?? []).slice(0, 10),
  }
}
