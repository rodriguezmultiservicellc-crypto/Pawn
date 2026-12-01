/**
 * Reads ONE xPawn export (.xls, 20-40 MB) off the main thread and returns
 * only the columns the import maps (`pickXpawnColumns`). One worker per file,
 * closed after it answers, so the memory the spreadsheet took is given back
 * before the next file is read.
 *
 * Dates are left as the spreadsheet's numbers: the server turns them into
 * the SHOP's wall clock (`normalizeXpawnDates`), never this browser's.
 */
import * as XLSX from 'xlsx'
import * as cptable from 'xlsx/dist/cpexcel.full.mjs'
import { detectXpawnFile, missingXpawnColumns, pickXpawnColumns, type XpawnFileKind, type XpawnSheet } from '@/lib/imports/xpawn-files'

XLSX.set_cptable(cptable)

export type XpawnReadReply =
  | { ok: true; kind: XpawnFileKind; sheet: XpawnSheet }
  | { ok: false; error: 'unknown_file' | 'unreadable' }
  | { ok: false; error: 'missing_columns'; kind: XpawnFileKind; missing: string[] }

self.onmessage = async (e: MessageEvent<File>) => {
  let reply: XpawnReadReply
  try {
    const wb = XLSX.read(await e.data.arrayBuffer(), { type: 'array', dense: true, sheets: 0 })
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null })
    const header = rows[0] ?? []
    const kind = detectXpawnFile(header)
    if (!kind) {
      reply = { ok: false, error: 'unknown_file' }
    } else {
      const missing = missingXpawnColumns(kind, header)
      reply = missing.length > 0
        ? { ok: false, error: 'missing_columns', kind, missing }
        : { ok: true, kind, sheet: pickXpawnColumns(kind, header, rows.slice(1)) }
    }
  } catch {
    reply = { ok: false, error: 'unreadable' }
  }
  self.postMessage(reply)
}
