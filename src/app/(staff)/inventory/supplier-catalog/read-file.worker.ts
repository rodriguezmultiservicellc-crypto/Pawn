/**
 * Reads a supplier's catalog file (CSV / .xlsx / .xls) off the main thread
 * and answers its first sheet as header + rows of TEXT (the cells as the
 * spreadsheet shows them). The mapping and every check run afterwards
 * (mapSupplierRows — in the browser for the preview, on the server again).
 */
import * as XLSX from 'xlsx'

export type SupplierFileReply =
  | { ok: true; headers: string[]; rows: string[][] }
  | { ok: false; error: 'unreadable' | 'empty' }

self.onmessage = async (e: MessageEvent<File>) => {
  let reply: SupplierFileReply
  try {
    const wb = XLSX.read(await e.data.arrayBuffer(), { type: 'array', dense: true, sheets: 0 })
    const grid = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' })
    const headers = (grid[0] ?? []).map((h, i) => String(h ?? '').trim() || `Column ${i + 1}`)
    const rows = grid
      .slice(1)
      .map((r) => headers.map((_, i) => String((r as unknown[])[i] ?? '').trim()))
      .filter((r) => r.some((c) => c !== ''))
    reply = rows.length === 0 ? { ok: false, error: 'empty' } : { ok: true, headers, rows }
  } catch {
    reply = { ok: false, error: 'unreadable' }
  }
  self.postMessage(reply)
}
