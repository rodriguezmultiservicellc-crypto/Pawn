/**
 * What a shop's data export holds (patches/0201; Eddy, 2026-12-04: "the
 * data belongs to the agency", modeled on Luna Azul's Settings → Data).
 *
 * Every public table with tenant_id (data_export_tables()) is exported as
 * a CSV of THIS shop's rows — so a table added later is in the next export
 * without anyone listing it — EXCEPT the tables and columns below, which are
 * secrets or Sol Jewelry Suite's own records, not the shop's.
 *
 * Pure — tested in spec.test.ts.
 */

import { csvSafeText } from '@/lib/reports/http'

/** Tables never exported: logins / secrets, and Sol Jewelry Suite's own records about the shop. */
export const EXCLUDED_TABLES: ReadonlySet<string> = new Set([
  'tenant_secrets', // Vault pointers
  'tenant_ebay_credentials', // OAuth tokens
  'staff_pins', // PIN hashes
  'staff_pin_attempts',
  'tenant_billing_settings', // Sol Jewelry Suite ↔ Stripe Connect plumbing
  'tenant_subscriptions', // Sol Jewelry Suite's subscription to the shop
  'billing_invoices', // Sol Jewelry Suite's invoices to the shop
  'promo_review_invites', // Sol's promotion review link for the shop (patches/0293)
  'ffl_buyer_checkins', // a live link code + answers the buyer was told are cleared (patches/0298)
  'texting_setups', // Sol's own Twilio registration of the store: EIN, representative, Twilio SIDs (patches/0301)
  'loan_public_links', // live customer-page tokens
  'layaway_public_links',
  'data_export_jobs', // the exports themselves
  'supplier_catalog_items', // the SUPPLIER's catalog (licensed, 200k+ rows, the supplier sends it again) — patches/0217
  'storefront_tokens', // website API token hashes — patches/0253
  'storefront_idempotency', // kept checkout answers (order tokens)
  'storefront_rate_windows', // request counters
  'storefront_events', // the website ping outbox (phase B)
  'tenant_addon_items', // Sol's add-on items on the shop's Stripe subscription — patches/0257
  'channel_outbox', // the sales channels' send queue (the job, not the store's data) — patches/0275
  'text_cost_days', // what Twilio charged SOL per day (Sol's cost, not the store's) — patches/0314
])

/** Sol's own cost of a text campaign's texts (patches/0314): never in the store's export. */
const SOL_COST_COLUMNS: Readonly<Record<string, ReadonlySet<string>>> = {
  text_campaign_recipients: new Set(['twilio_parts', 'twilio_price', 'twilio_status', 'cost_checked_at']),
}

/** A column whose NAME says it holds a secret is left out of every table. */
const SECRET_COLUMN = /(secret|token|password|pin_hash|_hash$|api_key|access_key|refresh_key|webhook|license_key|signing)/i
/** Account / login settings of outside services: the shop's, but credentials. */
const SETTINGS_LOGIN_COLUMN = /^(twilio_|stripe_|leadsonline_api_|resend_|ebay_|google_)/

export function keepColumn(table: string, column: string): boolean {
  if (SECRET_COLUMN.test(column)) return false
  if (table === 'settings' && SETTINGS_LOGIN_COLUMN.test(column)) return false
  if (SOL_COST_COLUMNS[table]?.has(column)) return false
  return true
}

/** The tenants row: the store's identity only (the rest is Sol Jewelry Suite plumbing). */
export const TENANT_IDENTITY_COLUMNS = [
  'id',
  'name',
  'dba',
  'address',
  'city',
  'state',
  'zip',
  'phone',
  'email',
  'timezone',
  'jurisdiction_code',
  'created_at',
] as const

/**
 * Every storage bucket keeps a shop's files under `<tenant_id>/…`; the export
 * walks every bucket (one added later included) except these.
 */
export const SKIPPED_BUCKETS: ReadonlySet<string> = new Set(['data-exports'])

function cell(v: unknown): string {
  if (v == null) return ''
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : ''
  if (typeof v === 'boolean') return v ? 'true' : 'false'
  if (typeof v === 'object') return JSON.stringify(v)
  return csvSafeText(String(v))
}

function esc(s: string): string {
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/**
 * Rows → CSV (header = every column any row has, secrets left out, first
 * seen order). Text cells go through csvSafeText (rule 53: no formula
 * injection); JSON columns are written as JSON. Empty table = header-less
 * empty file.
 */
export function tableCsv(table: string, rows: ReadonlyArray<Record<string, unknown>>): string {
  const cols: string[] = []
  const seen = new Set<string>()
  for (const r of rows) {
    for (const k of Object.keys(r)) {
      if (!seen.has(k)) {
        seen.add(k)
        if (keepColumn(table, k)) cols.push(k)
      }
    }
  }
  if (!cols.length) return ''
  const lines = [cols.map(esc).join(',')]
  for (const r of rows) lines.push(cols.map((c) => esc(cell(r[c]))).join(','))
  return lines.join('\r\n') + '\r\n'
}

/** The ZIP's README, in English and Spanish (rule 6). */
export function exportReadme(a: {
  storeName: string
  madeAt: string
  tables: ReadonlyArray<{ table: string; rows: number }>
  files: number
}): string {
  const list = a.tables.map((t) => `- tables/${t.table}.csv — ${t.rows}`).join('\n')
  return `# ${a.storeName} — data export / exportación de datos

Made / Hecho: ${a.madeAt}

EN — Everything Sol Jewelry Suite holds for this store: one CSV per table (tables/)
and every file (files/<bucket>/…: ID scans, item photos, repair photos,
logo, FFL documents). Dates are UTC. Logins, passwords and other secrets are
left out. Sol Jewelry Suite keeps the records as the law requires; this copy is yours.

ES — Todo lo que Sol Jewelry Suite guarda de esta tienda: un CSV por tabla (tables/)
y cada archivo (files/<bucket>/…: identificaciones, fotos de artículos y de
reparaciones, logo, documentos FFL). Las fechas están en UTC. Se dejan fuera
los accesos, contraseñas y otros secretos. Sol Jewelry Suite guarda los registros
como manda la ley; esta copia es suya.

## Tables / Tablas (rows / filas)

${list}

Files / Archivos: ${a.files}
`
}
