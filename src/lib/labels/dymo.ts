/**
 * Print tags straight to a DYMO LabelWriter through DYMO Connect (Eddy,
 * 2026-12-01: "i want the dymo tags to go straight to the dymo printer not
 * pdf" — the 30373 rat-tail jewelry tags Lightspeed prints today).
 *
 * DYMO Connect for Desktop (DYMO's free app on the counter computer) runs a
 * web service on THIS computer only. Its API, as DYMO's own SDK
 * (dymo.connect.framework.js, github.com/dymosoftware/dymo-connect-framework)
 * calls it:
 *   https://127.0.0.1:<41951-41960>/DYMO/DLS/Printing/<Command>
 *   GET  StatusConnected           2xx = running (the SDK probes every port)
 *   GET  GetPrinters               <Printers><LabelWriterPrinter><Name>…
 *                                  <ModelName>…<IsConnected>True… (the SDK
 *                                  JSON.parses the body first, else takes it raw)
 *   POST PrintLabel                form-urlencoded: printerName, printParamsXml,
 *                                  labelXml, labelSetXml
 *   POST RenderLabel               form-urlencoded: labelXml, renderParamsXml,
 *                                  printerName → a PNG as base64 (preview)
 * Form bodies need no preflight. The first time, Chrome may ask to allow
 * this site to reach the computer.
 *
 * The label is DYMO's DieCutLabel XML (units: twips, 1/1440 in). The paper's
 * page is the WHOLE die-cut piece — for the 30373, 71 × 144 pt (its PPD
 * PageSize) = 1420 × 2880 twips, the 15/16" × 7/8" head plus the tail. The
 * head is drawn at the start of the page; on a printer that feeds it the
 * other way the counter turns on "head at the other end" (per computer).
 *
 * The printer, the head end and the paper name that worked are chosen PER
 * COMPUTER (localStorage), never per shop. Nothing here touches the database.
 */

import type { TagContent } from './tag-content'
import type { TagTemplate } from './templates'

// ── Papers ────────────────────────────────────────────────────────────────

export type DymoPaper = {
  id: string
  /** The printable head, as the tag template measures it. */
  width_in: number
  height_in: number
  /** DYMO's names for the paper: the driver's PageSize text first, then
   *  DYMO Connect's catalogue name. The one that printed is remembered. */
  paperNames: readonly string[]
  /** The whole die-cut page, in twips. */
  page: { w: number; h: number }
}

const TWIPS = 1440

export const DYMO_PAPERS: readonly DymoPaper[] = [
  {
    id: '30373',
    width_in: 0.9375,
    height_in: 0.875,
    paperNames: ['30373 Price Tag Label', '30373 Price Tag Label - offset'],
    page: { w: 1420, h: 2880 },
  },
]

/** The DYMO paper a tag template prints on, or null (not a DYMO size). */
export function dymoPaperFor(t: Pick<TagTemplate, 'width_in' | 'height_in' | 'layout'>): DymoPaper | null {
  if (t.layout !== 'single') return null
  return (
    DYMO_PAPERS.find((p) => Math.abs(p.width_in - t.width_in) < 0.02 && Math.abs(p.height_in - t.height_in) < 0.02) ?? null
  )
}

export function dymoPaperById(id: string | null | undefined): DymoPaper | null {
  return DYMO_PAPERS.find((p) => p.id === id) ?? null
}

// ── Label XML (pure) ──────────────────────────────────────────────────────

export function xmlEscape(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c] as string)
}

type Box = { x: number; y: number; w: number; h: number }

const COLOR_BLACK = '<ForeColor Alpha="255" Red="0" Green="0" Blue="0" />'
const COLOR_CLEAR = '<BackColor Alpha="0" Red="255" Green="255" Blue="255" />'

function bounds(b: Box): string {
  return `<Bounds X="${Math.round(b.x)}" Y="${Math.round(b.y)}" Width="${Math.round(b.w)}" Height="${Math.round(b.h)}" />`
}

/**
 * The tag is read with its tail pointing RIGHT (how it hangs, and how the
 * shop's Lightspeed tag reads): on the page that is a quarter turn, so every
 * object is turned 90° clockwise — the words run down the page (Eddy,
 * 2026-12-01: "the tag needs to be moved 90 degrees").
 */
const ROTATION = 'Rotation270'

function textObject(name: string, text: string, b: Box, size: number, bold: boolean): string {
  return `<ObjectInfo><TextObject><Name>${name}</Name>${COLOR_BLACK}${COLOR_CLEAR}<LinkedObjectName></LinkedObjectName><Rotation>${ROTATION}</Rotation><IsMirrored>False</IsMirrored><IsVariable>False</IsVariable><HorizontalAlignment>Left</HorizontalAlignment><VerticalAlignment>Middle</VerticalAlignment><TextFitMode>ShrinkToFit</TextFitMode><UseFullFontHeight>True</UseFullFontHeight><Verticalized>False</Verticalized><StyledText><Element><String>${xmlEscape(text)}</String><Attributes><Font Family="Arial" Size="${size}" Bold="${bold ? 'True' : 'False'}" Italic="False" Underline="False" Strikeout="False" />${COLOR_BLACK}</Attributes></Element></StyledText></TextObject>${bounds(b)}</ObjectInfo>`
}

function barcodeObject(data: string, b: Box): string {
  return `<ObjectInfo><BarcodeObject><Name>BARCODE</Name>${COLOR_BLACK}${COLOR_CLEAR}<LinkedObjectName></LinkedObjectName><Rotation>${ROTATION}</Rotation><IsMirrored>False</IsMirrored><IsVariable>False</IsVariable><Text>${xmlEscape(data)}</Text><Type>Code128Auto</Type><Size>Small</Size><TextPosition>Bottom</TextPosition><TextFont Family="Arial" Size="6" Bold="False" Italic="False" Underline="False" Strikeout="False" /><CheckSumFont Family="Arial" Size="6" Bold="False" Italic="False" Underline="False" Strikeout="False" /><TextEmbedding>None</TextEmbedding><ECLevel>0</ECLevel><HorizontalAlignment>Center</HorizontalAlignment><QuietZonesPadding Left="0" Top="0" Right="0" Bottom="0" /></BarcodeObject>${bounds(b)}</ObjectInfo>`
}

/**
 * One tag as DYMO label XML, laid out like the shop's Lightspeed rat-tail
 * tag: the small lines (metal · weight, description…) on top, the price in
 * bold, then the barcode with its number under it — all on the head.
 */
export function dymoLabelXml(
  paper: DymoPaper,
  content: TagContent,
  opts: { paperName: string; headAtEnd: boolean },
): string {
  const head: Box = {
    x: (paper.page.w - paper.width_in * TWIPS) / 2,
    y: opts.headAtEnd ? paper.page.h - paper.height_in * TWIPS : 0,
    w: paper.width_in * TWIPS,
    h: paper.height_in * TWIPS,
  }
  const pad = 45
  const inner: Box = { x: head.x + pad, y: head.y + pad, w: head.w - 2 * pad, h: head.h - 2 * pad }

  // Turned a quarter clockwise (ROTATION): each line is a strip down the
  // page, the first one at the right edge (the top of the tag as it is
  // read), the barcode in what is left on the left (its bottom).
  const small = content.lines.filter(Boolean).slice(0, 2)
  const smallW = 190
  const priceW = 280
  const objects: string[] = []
  let right = inner.x + inner.w
  const strip = (w: number): Box => {
    right -= w
    return { x: right, y: inner.y, w, h: inner.h }
  }
  small.forEach((line, i) => objects.push(textObject(`LINE${i + 1}`, line, strip(smallW), 6, false)))
  if (content.headline) objects.push(textObject('PRICE', content.headline, strip(priceW), 9, true))
  const barW = right - inner.x
  if (barW > 200) objects.push(barcodeObject(content.barcode, { x: inner.x, y: inner.y, w: barW, h: inner.h }))

  return `<?xml version="1.0" encoding="utf-8"?>
<DieCutLabel Version="8.0" Units="twips"><PaperOrientation>Portrait</PaperOrientation><Id>SolPawnTag${paper.id}</Id><PaperName>${xmlEscape(opts.paperName)}</PaperName><DrawCommands><RoundRectangle X="${Math.round(head.x)}" Y="${Math.round(head.y)}" Width="${Math.round(head.w)}" Height="${Math.round(head.h)}" Rx="60" Ry="60" /></DrawCommands>${objects.join('')}</DieCutLabel>`
}

/** A GetPrinters answer → the LabelWriters in it. The body may be the XML
 *  itself or a JSON string holding it (the SDK JSON.parses first). */
export type DymoPrinter = { name: string; modelName: string; isConnected: boolean }

export function parseDymoPrinters(body: string): DymoPrinter[] {
  let xml = body
  try {
    const parsed = JSON.parse(body) as unknown
    if (typeof parsed === 'string') xml = parsed
  } catch {
    /* raw XML */
  }
  const out: DymoPrinter[] = []
  const decode = (s: string) =>
    s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
  const field = (block: string, tag: string) => {
    const m = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(block)
    return m ? decode(m[1].trim()) : ''
  }
  for (const m of xml.matchAll(/<LabelWriterPrinter>([\s\S]*?)<\/LabelWriterPrinter>/g)) {
    const name = field(m[1], 'Name')
    if (!name) continue
    out.push({ name, modelName: field(m[1], 'ModelName'), isConnected: field(m[1], 'IsConnected') === 'True' })
  }
  return out
}

/** The printer to use: the one saved on this computer if it is still there,
 *  else the only connected one, else none. */
export function chooseDymoPrinter(available: readonly DymoPrinter[], saved: string | null): DymoPrinter | null {
  if (saved) {
    const hit = available.find((p) => p.name === saved)
    if (hit) return hit
  }
  const connected = available.filter((p) => p.isConnected)
  return connected.length === 1 ? connected[0] : available.length === 1 ? available[0] : null
}

/** A sample tag for the Settings preview / test print. */
export const DYMO_TEST_TAG: TagContent = {
  kind: 'inventory',
  barcode: '000001',
  code: 'INV-000001',
  headline: '$420.00',
  lines: ['14K YG · 1.9 g', 'Test / Prueba'],
}

// ── Browser ───────────────────────────────────────────────────────────────

export type DymoErrorCode = 'not_running' | 'no_printer' | 'print_failed'

export class DymoError extends Error {
  constructor(public code: DymoErrorCode, message?: string) {
    super(message ?? code)
  }
}

const HOSTS = ['127.0.0.1', 'localhost'] as const
const FIRST_PORT = 41951
const LAST_PORT = 41960
const CHECK_TIMEOUT_MS = 3000
const COMMAND_TIMEOUT_MS = 15000
const KEY_PRINTER = 'pawn.dymoPrinter'
const KEY_HEAD_AT_END = 'pawn.dymoHeadAtEnd'
const KEY_PAPER_NAME = 'pawn.dymoPaperName.'
export const DYMO_CHANGED_EVENT = 'pawn-dymo-changed'

let cachedBase: string | null = null

async function timed(url: string, init: RequestInit | undefined, ms: number): Promise<Response> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), ms)
  try {
    return await fetch(url, { ...init, signal: ctrl.signal })
  } finally {
    clearTimeout(timer)
  }
}

/** The service's base URL: the first port that answers StatusConnected. */
async function serviceBase(): Promise<string> {
  if (cachedBase) return cachedBase
  const tries: Promise<string>[] = []
  for (const host of HOSTS) {
    for (let port = FIRST_PORT; port <= LAST_PORT; port++) {
      const base = `https://${host}:${port}/DYMO/DLS/Printing`
      tries.push(
        timed(`${base}/StatusConnected`, undefined, CHECK_TIMEOUT_MS).then((r) => {
          if (!r.ok) throw new Error(String(r.status))
          return base
        }),
      )
    }
  }
  try {
    cachedBase = await Promise.any(tries)
    return cachedBase
  } catch {
    throw new DymoError('not_running')
  }
}

async function post(command: string, fields: Record<string, string>): Promise<Response> {
  const base = await serviceBase()
  try {
    return await timed(
      `${base}/${command}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
        body: new URLSearchParams(fields).toString(),
      },
      COMMAND_TIMEOUT_MS,
    )
  } catch (err) {
    cachedBase = null
    throw new DymoError('not_running', err instanceof Error ? err.message : undefined)
  }
}

export async function listDymoPrinters(): Promise<DymoPrinter[]> {
  const base = await serviceBase()
  let res: Response
  try {
    res = await timed(`${base}/GetPrinters`, undefined, COMMAND_TIMEOUT_MS)
  } catch (err) {
    cachedBase = null
    throw new DymoError('not_running', err instanceof Error ? err.message : undefined)
  }
  if (!res.ok) throw new DymoError('not_running', String(res.status))
  return parseDymoPrinters(await res.text())
}

export function savedDymoPrinter(): string | null {
  try {
    return window.localStorage.getItem(KEY_PRINTER)
  } catch {
    return null
  }
}

export function saveDymoPrinter(name: string | null): void {
  if (name) window.localStorage.setItem(KEY_PRINTER, name)
  else window.localStorage.removeItem(KEY_PRINTER)
  window.dispatchEvent(new Event(DYMO_CHANGED_EVENT))
}

export function dymoHeadAtEnd(): boolean {
  try {
    return window.localStorage.getItem(KEY_HEAD_AT_END) === '1'
  } catch {
    return false
  }
}

export function saveDymoHeadAtEnd(on: boolean): void {
  if (on) window.localStorage.setItem(KEY_HEAD_AT_END, '1')
  else window.localStorage.removeItem(KEY_HEAD_AT_END)
  window.dispatchEvent(new Event(DYMO_CHANGED_EVENT))
}

/** The paper names to try, the one that printed last on this computer first. */
function paperNamesToTry(paper: DymoPaper): string[] {
  let worked: string | null = null
  try {
    worked = window.localStorage.getItem(KEY_PAPER_NAME + paper.id)
  } catch {
    /* none */
  }
  return worked && paper.paperNames.includes(worked) ? [worked, ...paper.paperNames.filter((n) => n !== worked)] : [...paper.paperNames]
}

/**
 * Print tags on the DYMO chosen on this computer (or the only one). One
 * PrintLabel per tag. If DYMO refuses the first paper name it tries the
 * other, and remembers the one that printed.
 */
export async function printTagsToDymo(paper: DymoPaper, contents: readonly TagContent[]): Promise<DymoPrinter> {
  const printer = chooseDymoPrinter(await listDymoPrinters(), savedDymoPrinter())
  if (!printer) throw new DymoError('no_printer')
  const headAtEnd = dymoHeadAtEnd()
  const names = paperNamesToTry(paper)
  let nameAt = 0
  for (const content of contents) {
    for (;;) {
      const res = await post('PrintLabel', {
        printerName: printer.name,
        printParamsXml: '',
        labelXml: dymoLabelXml(paper, content, { paperName: names[nameAt], headAtEnd }),
        labelSetXml: '',
      })
      if (res.ok) break
      if (nameAt + 1 < names.length) {
        nameAt++
        continue
      }
      throw new DymoError('print_failed', await res.text().catch(() => ''))
    }
  }
  try {
    window.localStorage.setItem(KEY_PAPER_NAME + paper.id, names[nameAt])
  } catch {
    /* a convenience only */
  }
  return printer
}

/** DYMO Connect's own drawing of a tag (PNG data URL) — what it will print. */
export async function renderDymoPreview(paper: DymoPaper, content: TagContent): Promise<string> {
  const names = paperNamesToTry(paper)
  for (const name of names) {
    const res = await post('RenderLabel', {
      labelXml: dymoLabelXml(paper, content, { paperName: name, headAtEnd: dymoHeadAtEnd() }),
      renderParamsXml: '',
      printerName: '',
    })
    if (!res.ok) continue
    const text = await res.text()
    let b64 = text
    try {
      const parsed = JSON.parse(text) as unknown
      if (typeof parsed === 'string') b64 = parsed
    } catch {
      /* raw */
    }
    b64 = b64.replace(/^"|"$/g, '').trim()
    if (b64) return b64.startsWith('data:') ? b64 : `data:image/png;base64,${b64}`
  }
  throw new DymoError('print_failed')
}
