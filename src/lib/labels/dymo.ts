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
import { localNetworkBlocked } from './local-network'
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
 * How the tag is laid out on the head — set PER COMPUTER on Settings > Tags
 * (Eddy, 2026-12-01: "put controls to adjust myself this settings").
 *   turn       quarter turns CLOCKWISE of everything on the head, as the tag
 *              is read. 90 = read with the tail pointing right (the shop's
 *              Lightspeed tag; the first test print read along the tail).
 *   headAtEnd  the head is at the far end of the 2-inch page.
 *   right/down move everything, in 1/100 in, as the tag is read.
 *   lineSize / priceSize  font points (text still shrinks to fit).
 *   codeSize   font points of the piece's number under the bars (Eddy,
 *              2026-12-11: DYMO's own 6pt number was hard to see). A long
 *              old code shrinks to the tag's width.
 *   barHeight  the barcode with its number, in 1/100 in.
 */
export type DymoTune = {
  turn: 0 | 90 | 180 | 270
  headAtEnd: boolean
  right: number
  down: number
  lineSize: number
  priceSize: number
  codeSize: number
  barHeight: number
}

export const DYMO_TURNS = [0, 90, 180, 270] as const
export const DYMO_SHIFT_MAX = 25
export const DYMO_LINE_SIZES = [4, 10] as const
export const DYMO_PRICE_SIZES = [6, 14] as const
export const DYMO_CODE_SIZES = [6, 18] as const
export const DYMO_BAR_HEIGHTS = [10, 40] as const

export const DEFAULT_DYMO_TUNE: DymoTune = {
  turn: 90,
  headAtEnd: false,
  right: 0,
  down: 0,
  lineSize: 6,
  priceSize: 9,
  codeSize: 12,
  barHeight: 32,
}

function clampInt(v: unknown, lo: number, hi: number, dflt: number): number {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : dflt
}

/** Any stored value → a valid tune (unknown / out of range → the default). */
export function normalizeDymoTune(raw: unknown): DymoTune {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const d = DEFAULT_DYMO_TUNE
  const turn = Number(r.turn)
  return {
    turn: (DYMO_TURNS as readonly number[]).includes(turn) && r.turn !== undefined ? (turn as DymoTune['turn']) : d.turn,
    headAtEnd: typeof r.headAtEnd === 'boolean' ? r.headAtEnd : d.headAtEnd,
    right: clampInt(r.right, -DYMO_SHIFT_MAX, DYMO_SHIFT_MAX, d.right),
    down: clampInt(r.down, -DYMO_SHIFT_MAX, DYMO_SHIFT_MAX, d.down),
    lineSize: clampInt(r.lineSize, DYMO_LINE_SIZES[0], DYMO_LINE_SIZES[1], d.lineSize),
    priceSize: clampInt(r.priceSize, DYMO_PRICE_SIZES[0], DYMO_PRICE_SIZES[1], d.priceSize),
    codeSize: clampInt(r.codeSize, DYMO_CODE_SIZES[0], DYMO_CODE_SIZES[1], d.codeSize),
    barHeight: clampInt(r.barHeight, DYMO_BAR_HEIGHTS[0], DYMO_BAR_HEIGHTS[1], d.barHeight),
  }
}

/** DYMO's rotation names count counter-clockwise: a clockwise quarter is Rotation270. */
const ROTATION_OF: Record<DymoTune['turn'], string> = {
  0: 'Rotation0',
  90: 'Rotation270',
  180: 'Rotation180',
  270: 'Rotation90',
}

/**
 * A box laid out as the tag is READ (x along the words, y down the lines,
 * from the reading area's top-left) → the same box on the page, for a
 * clockwise turn of the reading area inside the page box `area`.
 */
export function placeOnPage(b: Box, turn: DymoTune['turn'], area: Box): Box {
  switch (turn) {
    case 0:
      return { x: area.x + b.x, y: area.y + b.y, w: b.w, h: b.h }
    case 180:
      return { x: area.x + area.w - b.x - b.w, y: area.y + area.h - b.y - b.h, w: b.w, h: b.h }
    case 90:
      // The top of the reading is the page's right edge; the words run down.
      return { x: area.x + area.w - b.y - b.h, y: area.y + b.x, w: b.h, h: b.w }
    case 270:
      return { x: area.x + b.y, y: area.y + area.h - b.x - b.w, w: b.h, h: b.w }
  }
}

function textObject(
  name: string,
  text: string,
  b: Box,
  size: number,
  bold: boolean,
  rotation: string,
  align: 'Left' | 'Center' = 'Left',
): string {
  return `<ObjectInfo><TextObject><Name>${name}</Name>${COLOR_BLACK}${COLOR_CLEAR}<LinkedObjectName></LinkedObjectName><Rotation>${rotation}</Rotation><IsMirrored>False</IsMirrored><IsVariable>False</IsVariable><HorizontalAlignment>${align}</HorizontalAlignment><VerticalAlignment>Middle</VerticalAlignment><TextFitMode>ShrinkToFit</TextFitMode><UseFullFontHeight>True</UseFullFontHeight><Verticalized>False</Verticalized><StyledText><Element><String>${xmlEscape(text)}</String><Attributes><Font Family="Arial" Size="${size}" Bold="${bold ? 'True' : 'False'}" Italic="False" Underline="False" Strikeout="False" />${COLOR_BLACK}</Attributes></Element></StyledText></TextObject>${bounds(b)}</ObjectInfo>`
}

function barcodeObject(data: string, b: Box, rotation: string): string {
  return `<ObjectInfo><BarcodeObject><Name>BARCODE</Name>${COLOR_BLACK}${COLOR_CLEAR}<LinkedObjectName></LinkedObjectName><Rotation>${rotation}</Rotation><IsMirrored>False</IsMirrored><IsVariable>False</IsVariable><Text>${xmlEscape(data)}</Text><Type>Code128Auto</Type><Size>Small</Size><TextPosition>None</TextPosition><TextFont Family="Arial" Size="6" Bold="False" Italic="False" Underline="False" Strikeout="False" /><CheckSumFont Family="Arial" Size="6" Bold="False" Italic="False" Underline="False" Strikeout="False" /><TextEmbedding>None</TextEmbedding><ECLevel>0</ECLevel><HorizontalAlignment>Center</HorizontalAlignment><QuietZonesPadding Left="0" Top="0" Right="0" Bottom="0" /></BarcodeObject>${bounds(b)}</ObjectInfo>`
}

/** Twips left clear on each side of the fold. */
const FOLD_GAP = 30
/** Twips a point of the number under the bars takes (digits: no descenders). */
const CODE_ROW = 24
/** What DYMO's own 6pt number took of barHeight before we drew the number. */
const OLD_NUMBER_ROW = 130
/** The bars never get shorter than this (twips, ~0.1 in) to make room for the number. */
const MIN_BARS = 150

/**
 * The back half's two rows: the bars, then the piece's number. The bars are
 * as tall as before (barHeight less DYMO's old number row) and give way to
 * the number down to MIN_BARS; then the number's row is what is left (its
 * text shrinks to fit).
 */
export function dymoBackRows(backH: number, tune: Pick<DymoTune, 'barHeight' | 'codeSize'>): { bars: number; code: number } {
  const wantCode = tune.codeSize * CODE_ROW
  const wantBars = Math.max(MIN_BARS, tune.barHeight * (TWIPS / 100) - OLD_NUMBER_ROW)
  const bars = Math.max(Math.min(MIN_BARS, backH), Math.min(wantBars, backH - wantCode))
  const code = Math.max(0, Math.min(wantCode, backH - bars))
  return { bars, code }
}

/** Extra twips between the front's text and the head's outer edge — the
 *  first line's tops printed cut off without it (IMG_4113, 2026-12-01). */
const FRONT_EDGE = 70

/**
 * One tag as DYMO label XML. The 30373 head FOLDS in half along the tail
 * (Eddy's photos IMG_4109-4112, 2026-12-01): one half is the front, the
 * other the back. So the tag is laid out per half, never across the fold —
 * front: the small lines (metal · weight, description…) and the price in
 * bold; back: the bars, then the piece's number in bold (content.code — the
 * short number or the old code, drawn by us so it can be large and differ
 * from what the bars carry), centered together. Every
 * tag prints the same whatever its number of lines. Turned / moved / sized
 * by the computer's DymoTune.
 */
export function dymoLabelXml(
  paper: DymoPaper,
  content: TagContent,
  opts: { paperName: string; tune: DymoTune },
): string {
  const tune = opts.tune
  const head: Box = {
    x: (paper.page.w - paper.width_in * TWIPS) / 2,
    y: tune.headAtEnd ? paper.page.h - paper.height_in * TWIPS : 0,
    w: paper.width_in * TWIPS,
    h: paper.height_in * TWIPS,
  }
  const pad = 45
  const inner: Box = { x: head.x + pad, y: head.y + pad, w: head.w - 2 * pad, h: head.h - 2 * pad }
  const quarter = tune.turn === 90 || tune.turn === 270
  // The reading area: the head's inside, as the tag is read.
  const readW = quarter ? inner.h : inner.w
  const readH = quarter ? inner.w : inner.h
  const dx = tune.right * (TWIPS / 100)
  const dy = tune.down * (TWIPS / 100)
  const rotation = ROTATION_OF[tune.turn]

  // The fold runs along the tail, through the middle of the head's width
  // (page x). As read: a turn by 90 / 270 puts it across (front on top);
  // 0 / 180 puts it down the middle (front on the left).
  const front: Box = quarter
    ? { x: 0, y: FRONT_EDGE, w: readW, h: readH / 2 - FOLD_GAP - FRONT_EDGE }
    : { x: FRONT_EDGE, y: 0, w: readW / 2 - FOLD_GAP - FRONT_EDGE, h: readH }
  const back: Box = quarter
    ? { x: 0, y: readH / 2 + FOLD_GAP, w: readW, h: readH / 2 - FOLD_GAP }
    : { x: readW / 2 + FOLD_GAP, y: 0, w: readW / 2 - FOLD_GAP, h: readH }
  const place = (b: Box): Box => placeOnPage({ ...b, x: b.x + dx, y: b.y + dy }, tune.turn, inner)

  // Front: rows follow the font sizes (≈ 32 twips a point), squeezed to
  // the half when they would not fit (the text shrinks to its row), and
  // centered on it.
  const lines = content.lines.filter(Boolean).slice(0, 2)
  const rows: { name: string; text: string; h: number; size: number; bold: boolean }[] = lines.map((line, i) => ({
    name: `LINE${i + 1}`,
    text: line,
    h: tune.lineSize * 32,
    size: tune.lineSize,
    bold: false,
  }))
  if (content.headline) rows.push({ name: 'PRICE', text: content.headline, h: tune.priceSize * 31, size: tune.priceSize, bold: true })
  const total = rows.reduce((s, r) => s + r.h, 0)
  const squeeze = total > front.h ? front.h / total : 1
  let y = front.y + (front.h - total * squeeze) / 2
  const objects: string[] = []
  for (const r of rows) {
    const h = r.h * squeeze
    objects.push(textObject(r.name, r.text, place({ x: front.x, y, w: front.w, h }), r.size, r.bold, rotation))
    y += h
  }

  // Back: the bars and, under them, the number, centered on the half.
  const rowsBack = dymoBackRows(back.h, tune)
  const backTop = back.y + (back.h - rowsBack.bars - rowsBack.code) / 2
  objects.push(barcodeObject(content.barcode, place({ x: back.x, y: backTop, w: back.w, h: rowsBack.bars }), rotation))
  if (rowsBack.code > 0 && content.code) {
    objects.push(
      textObject(
        'CODE',
        content.code,
        place({ x: back.x, y: backTop + rowsBack.bars, w: back.w, h: rowsBack.code }),
        tune.codeSize,
        true,
        rotation,
        'Center',
      ),
    )
  }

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
  code: '000001',
  headline: '$420.00',
  lines: ['14K YG · 1.9 g', 'Test / Prueba'],
}

// ── Browser ───────────────────────────────────────────────────────────────

/** blocked = Chrome did not allow this site to reach the computer's printer apps (local-network.ts). */
export type DymoErrorCode = 'not_running' | 'blocked' | 'no_printer' | 'print_failed'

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
/** Before the tune existed: kept so a computer keeps its setting. */
const KEY_HEAD_AT_END_OLD = 'pawn.dymoHeadAtEnd'
const KEY_TUNE = 'pawn.dymoTune'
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
    throw new DymoError((await localNetworkBlocked()) ? 'blocked' : 'not_running')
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

/** This computer's tune. The earlier "head at the other end" switch carries over. */
export function savedDymoTune(): DymoTune {
  try {
    const raw = window.localStorage.getItem(KEY_TUNE)
    if (raw) return normalizeDymoTune(JSON.parse(raw))
    return normalizeDymoTune({ headAtEnd: window.localStorage.getItem(KEY_HEAD_AT_END_OLD) === '1' })
  } catch {
    return DEFAULT_DYMO_TUNE
  }
}

/** The tune as a string, for useSyncExternalStore (a stable snapshot). */
export function savedDymoTuneKey(): string {
  return JSON.stringify(savedDymoTune())
}

export function saveDymoTune(tune: DymoTune): void {
  window.localStorage.setItem(KEY_TUNE, JSON.stringify(normalizeDymoTune(tune)))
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
  const tune = savedDymoTune()
  const names = paperNamesToTry(paper)
  let nameAt = 0
  for (const content of contents) {
    for (;;) {
      const res = await post('PrintLabel', {
        printerName: printer.name,
        printParamsXml: '',
        labelXml: dymoLabelXml(paper, content, { paperName: names[nameAt], tune }),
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
export async function renderDymoPreview(
  paper: DymoPaper,
  content: TagContent,
  tune: DymoTune = savedDymoTune(),
): Promise<string> {
  const names = paperNamesToTry(paper)
  for (const name of names) {
    const res = await post('RenderLabel', {
      labelXml: dymoLabelXml(paper, content, { paperName: name, tune }),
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
