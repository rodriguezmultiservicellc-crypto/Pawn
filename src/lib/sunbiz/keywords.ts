import {
  CUSTOM_TERMS_LIMIT,
  CUSTOM_TERM_MAX,
  CUSTOM_TERM_MIN,
  SUNBIZ_MIN_START_DATE,
  type SunbizConfig,
} from './config'
import { normalize } from './parser'

/**
 * Keywords matched against a company's NORMALIZED name (no accents,
 * lowercase — parser.normalize), so patterns are written without accents.
 * The catalog is code; which labels are on + custom terms live in
 * sunbiz_lead_settings. Pure — keywords.test.ts.
 */
export type SunbizKeyword = {
  label: string
  pattern: RegExp
  /** On by default: the shops Sol Jewelry Suite is for. false = broader, noisier. */
  core: boolean
}

export const SUNBIZ_KEYWORD_CATALOG: SunbizKeyword[] = [
  // Core: pawn shops and jewelers, English and Spanish.
  { label: 'pawn', pattern: /pawn/, core: true }, // pawn, pawnshop, pawnbroker
  { label: 'jewelry', pattern: /jewel/, core: true }, // jewelry, jewellery, jewelers
  { label: 'joyeria', pattern: /joyer/, core: true }, // joyeria, joyero
  { label: 'empeno', pattern: /empeno/, core: true }, // casa de empeño
  // Broader: more reach, more noise — off by default.
  { label: 'gold', pattern: /\bgold\b/, core: false }, // not "golden"
  { label: 'oro', pattern: /\boro\b/, core: false },
  { label: 'diamond', pattern: /diamond/, core: false },
  { label: 'bullion', pattern: /bullion/, core: false },
  { label: 'coins', pattern: /\bcoins?\b/, core: false },
  { label: 'precious metals', pattern: /precious metals?/, core: false },
  // Live files are full of "HOME WATCH & CONCIERGE" (house sitting) and
  // "PARKING WATCH" — not watch dealers.
  { label: 'watches', pattern: /(?<!home |parking )\bwatch(es)?\b/, core: false },
]

export const DEFAULT_ENABLED_LABELS = SUNBIZ_KEYWORD_CATALOG.filter((k) => k.core).map((k) => k.label)

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export type ActiveKeyword = { label: string; pattern: RegExp }

/**
 * The keywords a sync uses: catalog entries that are on, plus custom terms
 * as escaped plain substrings (people type text, never a regex).
 */
export function buildActiveKeywords(config: SunbizConfig): ActiveKeyword[] {
  const enabled = new Set(config.enabledLabels)
  const out: ActiveKeyword[] = SUNBIZ_KEYWORD_CATALOG.filter((k) => enabled.has(k.label)).map((k) => ({
    label: k.label,
    pattern: k.pattern,
  }))
  const catalog = new Set(SUNBIZ_KEYWORD_CATALOG.map((k) => k.label))
  for (const term of config.customTerms) {
    const norm = normalize(term)
    if (!norm || catalog.has(norm)) continue
    out.push({ label: norm, pattern: new RegExp(escapeRegex(norm)) })
  }
  return out
}

/** Labels of every keyword that hits the normalized name. */
export function matchName(normalizedName: string, keywords: ActiveKeyword[]): string[] {
  return keywords.filter((k) => k.pattern.test(normalizedName)).map((k) => k.label)
}

/**
 * Settings as saved: known labels only (at least one keyword overall),
 * custom terms normalized, 3-60 characters, no repeats or catalog labels,
 * at most 30; a start date on or after 2022-01-01. Returns null when no
 * keyword would be left.
 */
export function cleanSunbizConfig(input: {
  enabledLabels: string[]
  customTerms: string[]
  syncStartDate: string
}): SunbizConfig | null {
  const catalog = new Set(SUNBIZ_KEYWORD_CATALOG.map((k) => k.label))
  const enabledLabels = SUNBIZ_KEYWORD_CATALOG.map((k) => k.label).filter((l) =>
    input.enabledLabels.includes(l),
  )
  const terms: string[] = []
  for (const raw of input.customTerms) {
    const t = normalize(raw)
    if (t.length < CUSTOM_TERM_MIN || t.length > CUSTOM_TERM_MAX) continue
    if (catalog.has(t) || terms.includes(t)) continue
    terms.push(t)
    if (terms.length >= CUSTOM_TERMS_LIMIT) break
  }
  if (enabledLabels.length === 0 && terms.length === 0) return null
  const date = /^\d{4}-\d{2}-\d{2}$/.test(input.syncStartDate) ? input.syncStartDate : ''
  if (!date || date < SUNBIZ_MIN_START_DATE) return null
  return { enabledLabels, customTerms: terms, syncStartDate: date }
}

/**
 * Opens the company on Sunbiz by NAME. Luna Azul found (2026-07-18) that a
 * document-number link returns HTTP 403 from outside Sunbiz's own session;
 * the name search lists the company first. Keep it a name search.
 */
export function sunbizSearchUrl(entityName: string): string {
  return (
    'https://search.sunbiz.org/Inquiry/CorporationSearch/SearchResults' +
    `?inquiryType=EntityName&searchTerm=${encodeURIComponent(entityName)}`
  )
}

/**
 * An "older filing": the company's file date is more than 30 days before
 * the daily file it came in — a reinstatement, not a new business.
 */
export function isOlderFiling(fileDate: string | null, sourceFile: string): boolean {
  const m = /^(\d{4})(\d{2})(\d{2})c\.txt$/i.exec(sourceFile)
  if (!fileDate || !m) return false
  const file = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  const filed = Date.parse(`${fileDate}T00:00:00Z`)
  return Number.isFinite(filed) && file - filed > 30 * 86_400_000
}
