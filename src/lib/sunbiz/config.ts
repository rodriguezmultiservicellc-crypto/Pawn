/**
 * Sunbiz leads (patches/0169) — new Florida business filings whose name
 * matches the platform's keywords, for the superadmin to sell Sol Jewelry Suite to.
 * Ported from Luna Azul's Sunbiz Leads (same source, same file layout).
 *
 * Source: Florida Division of Corporations public SFTP. The daily corporate
 * file (yyyymmddc.txt) is fixed-width, 1440 characters per record. Facts
 * verified on the live server by Luna Azul (2026-07-18):
 *  - The folder is /Public/doc/cor (NOT /doc/cor).
 *  - The server keeps ~4.5 YEARS of daily files — that is why there is a
 *    start date; never read the whole server.
 *  - The state column (333-334) is BLANK in the daily files; city + zip
 *    carry the place.
 *  - Daily files include REINSTATEMENTS of old companies (file date years
 *    back) — one lead per doc_number absorbs them.
 */

/** Fixed-width columns, 1-based start positions (published cordata layout). */
export const FIELDS = {
  number: { start: 1, len: 12 },
  name: { start: 13, len: 192 },
  status: { start: 205, len: 1 },
  filingType: { start: 206, len: 15 },
  princAddr1: { start: 221, len: 42 },
  princAddr2: { start: 263, len: 42 },
  princCity: { start: 305, len: 28 },
  princState: { start: 333, len: 2 },
  princZip: { start: 335, len: 10 },
  mailAddr1: { start: 347, len: 42 },
  mailCity: { start: 431, len: 28 },
  fileDate: { start: 473, len: 8 }, // MMDDYYYY
} as const

export type FieldName = keyof typeof FIELDS

/** A daily corporate filing file name: 20260717c.txt */
export const DAILY_FILE_RE = /^(\d{8})c\.txt$/i

/**
 * Public-access login published by Florida DOS for bulk data download —
 * NOT a secret (the state prints it on its data-download page). The env
 * vars exist for the day the state changes it.
 */
export const SUNBIZ_SFTP = {
  host: process.env.SUNBIZ_SFTP_HOST ?? 'sftp.floridados.gov',
  port: Number(process.env.SUNBIZ_SFTP_PORT ?? 22),
  username: process.env.SUNBIZ_SFTP_USER ?? 'Public',
  password: process.env.SUNBIZ_SFTP_PASS ?? 'PubAccess1845!',
  remoteDir: process.env.SUNBIZ_SFTP_DIR ?? '/Public/doc/cor',
}

/** Files read per run; a run past it reports what is left ("Continue"). */
export const SUNBIZ_MAX_FILES_PER_RUN = 10

/** Earliest start date accepted (the CHECK in 0169). */
export const SUNBIZ_MIN_START_DATE = '2022-01-01'

/** Custom terms: 3-60 characters, at most 30. */
export const CUSTOM_TERM_MIN = 3
export const CUSTOM_TERM_MAX = 60
export const CUSTOM_TERMS_LIMIT = 30

export const LEAD_STATUSES = ['new', 'contacted', 'converted', 'dismissed'] as const
export type LeadStatus = (typeof LEAD_STATUSES)[number]

export type SunbizConfig = {
  /** Catalog labels that are on (lib/sunbiz/keywords.ts). */
  enabledLabels: string[]
  /** Extra plain-text terms, matched ignoring case and accents. */
  customTerms: string[]
  /** Only daily files dated on or after this are read (YYYY-MM-DD). */
  syncStartDate: string
}
