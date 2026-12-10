/**
 * The inventory list search. Pure: builds PostgREST `or` filters, one per
 * word typed, and the list ANDs them — "14k 2.4g ring" finds the 14K rings
 * that weigh 2.4 grams.
 *
 * Each word matches any of:
 *   - the text fields (SKU, description, brand, model, serial, legacy code,
 *     karat, shelf, size, finish), as a substring;
 *   - the metal and the category, by the start of a word of their English or
 *     Spanish label ("gold" → gold, rose gold, white gold; "anillo" → ring);
 *   - the weight, when the word is a number: "2.4" = 2.4 g or 2.4 dwt,
 *     "2.4g" = grams only, "1.5dwt" = dwt only.
 */

import { en } from '@/lib/i18n/en'
import { es } from '@/lib/i18n/es'
import { Constants } from '@/types/database'
import { categoryLabel, metalLabel } from './labels'

const TEXT_FIELDS = [
  'sku',
  'description',
  'brand',
  'model',
  'serial_number',
  'legacy_code',
  'karat',
  'shelf_location',
  'jewelry_size',
  'finish',
] as const

/** Rows per page of the inventory list. */
export const INVENTORY_PAGE_SIZE = 50

/** Words past this many are ignored: each one is another filter. */
const MAX_WORDS = 6
const MAX_WORD_LENGTH = 40

const WEIGHT = /^(\d+(?:\.\d+)?)(g|gr|grams?|gramos?|dwt)?$/i

function fold(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

/** True when a word of the label starts with the typed word. */
function labelHit(label: string, word: string): boolean {
  return fold(label).split(/[\s/-]+/).some((w) => w.startsWith(word))
}

/** The words of a search, cleaned of the characters PostgREST reserves in
 *  an `or` filter (`,` `(` `)` `"` and the backslash). */
export function searchWords(q: string): string[] {
  return q
    .split(/\s+/)
    .map((w) => w.replace(/[,()"\\]/g, '').slice(0, MAX_WORD_LENGTH))
    .filter(Boolean)
    .slice(0, MAX_WORDS)
}

/**
 * What one word matches: the text fields as a substring (`like`, an ILIKE
 * pattern), these metals / categories, this weight. The per-piece list turns
 * it into a PostgREST `or` (wordFilter); the grouped list sends it to
 * inventory_list_groups() (patches/0223), which applies the same rules.
 */
export type WordSpec = {
  like: string
  metals: string[]
  categories: string[]
  grams?: string
  dwt?: string
}

export function wordSpec(word: string): WordSpec {
  const spec: WordSpec = {
    like: `%${word.replace(/[%_]/g, (m) => '\\' + m)}%`,
    metals: [],
    categories: [],
  }
  const folded = fold(word)
  if (folded.length >= 3) {
    spec.metals = Constants.public.Enums.metal_type.filter(
      (m) => labelHit(metalLabel(m, en), folded) || labelHit(metalLabel(m, es), folded),
    )
    spec.categories = Constants.public.Enums.inventory_category.filter(
      (c) => labelHit(categoryLabel(c, en), folded) || labelHit(categoryLabel(c, es), folded),
    )
  }
  const weight = WEIGHT.exec(word)
  if (weight) {
    const unit = weight[2]?.toLowerCase()
    if (unit !== 'dwt') spec.grams = weight[1]
    if (!unit || unit === 'dwt') spec.dwt = weight[1]
  }
  return spec
}

/** One `or` filter for one word. */
export function wordFilter(word: string): string {
  const s = wordSpec(word)
  const parts: string[] = TEXT_FIELDS.map((f) => `${f}.ilike.${s.like}`)
  if (s.metals.length) parts.push(`metal.in.(${s.metals.join(',')})`)
  if (s.categories.length) parts.push(`category.in.(${s.categories.join(',')})`)
  if (s.grams) parts.push(`weight_grams.eq.${s.grams}`)
  if (s.dwt) parts.push(`weight_dwt.eq.${s.dwt}`)
  return parts.join(',')
}

/** The filters for a whole search: apply each with `.or()`. */
export function inventorySearchFilters(q: string): string[] {
  return searchWords(q).map(wordFilter)
}

/** The same search for the grouped list (inventory_list_groups, patches/0223). */
export function inventoryWordSpecs(q: string): WordSpec[] {
  return searchWords(q).map(wordSpec)
}
