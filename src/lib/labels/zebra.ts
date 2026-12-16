/**
 * Print ZPL straight to a Zebra through Zebra Browser Print (Eddy,
 * 2026-11-30: "can't we send the ZPL direct to the Zebra" — USB printer).
 *
 * Browser Print is Zebra's free app on the counter computer. It listens on
 * this computer only — http://127.0.0.1:9100 and https://127.0.0.1:9101 —
 * and passes what it is sent to a USB or network Zebra. Its API (the one its
 * own BrowserPrint.js SDK calls):
 *   GET  /available             { printer: Device[] , … }
 *   GET  /default?type=printer  Device (or empty)
 *   POST /write                 { device: Device, data: "<zpl>" }
 * Bodies go as text/plain so the browser sends no preflight. The first time,
 * Browser Print (and Chrome) ask to allow this site.
 *
 * The printer is chosen PER COMPUTER (localStorage), never per shop: it is
 * the Zebra on that counter. Nothing here touches the database.
 */

import { localNetworkBlocked } from './local-network'

export type ZebraDevice = {
  name: string
  uid: string
  connection: string
  deviceType: string
  version?: number | string
  provider?: string
  manufacturer?: string
}

/** blocked = Chrome did not allow this site to reach the computer's printer apps (local-network.ts). */
export type ZebraErrorCode = 'not_running' | 'blocked' | 'no_printer' | 'write_failed'

export class ZebraError extends Error {
  constructor(public code: ZebraErrorCode, message?: string) {
    super(message ?? code)
  }
}

const BASES = ['http://127.0.0.1:9100', 'https://127.0.0.1:9101'] as const
const TIMEOUT_MS = 3000
export const ZEBRA_STORAGE_KEY = 'pawn.zebraPrinter'

// ── Pure ──────────────────────────────────────────────────────────────────

function isDevice(v: unknown): v is ZebraDevice {
  if (!v || typeof v !== 'object') return false
  const d = v as Record<string, unknown>
  return typeof d.uid === 'string' && d.uid !== '' && typeof d.name === 'string'
}

/** The printers in a GET /available answer. */
export function parseAvailable(body: unknown): ZebraDevice[] {
  if (!body || typeof body !== 'object') return []
  const list = (body as Record<string, unknown>).printer
  return Array.isArray(list) ? list.filter(isDevice).filter((d) => !d.deviceType || d.deviceType === 'printer') : []
}

/** A GET /default answer: a device, or null when Browser Print has none set. */
export function parseDefault(body: unknown): ZebraDevice | null {
  return isDevice(body) ? body : null
}

/** The printer to use: the one saved on this computer if it is still there,
 *  else Browser Print's default, else the only one, else none. */
export function choosePrinter(
  available: readonly ZebraDevice[],
  saved: Pick<ZebraDevice, 'uid'> | null,
  fallback: ZebraDevice | null,
): ZebraDevice | null {
  if (saved) {
    const hit = available.find((d) => d.uid === saved.uid)
    if (hit) return hit
  }
  if (fallback && (available.length === 0 || available.some((d) => d.uid === fallback.uid))) return fallback
  return available.length === 1 ? available[0] : null
}

/** A one-line test label (≈ 3 in wide at 203 dpi). */
export const ZEBRA_TEST_ZPL =
  '^XA^CI28^FO40,40^A0N,48,48^FDSol Jewelry Suite^FS^FO40,110^A0N,30,30^FDTest print / Prueba de impresión^FS^XZ'

// ── Browser ───────────────────────────────────────────────────────────────

async function call(path: string, init?: RequestInit): Promise<Response> {
  let lastErr: unknown = null
  for (const base of BASES) {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
    try {
      const res = await fetch(`${base}${path}`, { ...init, signal: ctrl.signal })
      clearTimeout(timer)
      return res
    } catch (err) {
      clearTimeout(timer)
      lastErr = err
    }
  }
  throw new ZebraError((await localNetworkBlocked()) ? 'blocked' : 'not_running', lastErr instanceof Error ? lastErr.message : undefined)
}

async function readJson(res: Response): Promise<unknown> {
  const text = await res.text()
  if (!text.trim()) return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

export async function listZebraPrinters(): Promise<{ printers: ZebraDevice[]; fallback: ZebraDevice | null }> {
  const [available, def] = await Promise.all([
    call('/available').then(readJson),
    call('/default?type=printer').then(readJson).catch(() => null),
  ])
  return { printers: parseAvailable(available), fallback: parseDefault(def) }
}

export function savedZebraPrinter(): Pick<ZebraDevice, 'uid' | 'name'> | null {
  try {
    const raw = window.localStorage.getItem(ZEBRA_STORAGE_KEY)
    if (!raw) return null
    const v = JSON.parse(raw) as { uid?: unknown; name?: unknown }
    return typeof v.uid === 'string' && typeof v.name === 'string' ? { uid: v.uid, name: v.name } : null
  } catch {
    return null
  }
}

export function saveZebraPrinter(device: Pick<ZebraDevice, 'uid' | 'name'> | null): void {
  if (device) window.localStorage.setItem(ZEBRA_STORAGE_KEY, JSON.stringify({ uid: device.uid, name: device.name }))
  else window.localStorage.removeItem(ZEBRA_STORAGE_KEY)
  window.dispatchEvent(new Event('pawn-zebra-changed'))
}

/** Send ZPL to the printer chosen on this computer (or the only / default one). */
export async function sendZplToZebra(zpl: string): Promise<ZebraDevice> {
  const { printers, fallback } = await listZebraPrinters()
  const device = choosePrinter(printers, savedZebraPrinter(), fallback)
  if (!device) throw new ZebraError('no_printer')
  const res = await call('/write', {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
    body: JSON.stringify({ device, data: zpl }),
  })
  if (!res.ok) throw new ZebraError('write_failed', await res.text().catch(() => ''))
  return device
}
