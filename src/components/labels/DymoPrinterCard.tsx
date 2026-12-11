'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Printer } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { INPUT, LABEL, OUTLINE_BTN } from '@/lib/ui/ledger'
import {
  DYMO_CHANGED_EVENT,
  DYMO_PAPERS,
  DYMO_TEST_TAG,
  DymoError,
  DEFAULT_DYMO_TUNE,
  DYMO_BAR_HEIGHTS,
  DYMO_LINE_SIZES,
  DYMO_PRICE_SIZES,
  DYMO_CODE_SIZES,
  DYMO_SHIFT_MAX,
  DYMO_TURNS,
  normalizeDymoTune,
  saveDymoTune,
  savedDymoTuneKey,
  type DymoTune,
  listDymoPrinters,
  printTagsToDymo,
  renderDymoPreview,
  saveDymoPrinter,
  savedDymoPrinter,
  type DymoPrinter,
} from '@/lib/labels/dymo'

/** DYMO's own page for DYMO Connect for Desktop. */
const DYMO_CONNECT_URL = 'https://www.dymo.com/support'

function subscribe(cb: () => void): () => void {
  window.addEventListener(DYMO_CHANGED_EVENT, cb)
  window.addEventListener('storage', cb)
  return () => {
    window.removeEventListener(DYMO_CHANGED_EVENT, cb)
    window.removeEventListener('storage', cb)
  }
}

/** The DYMO chosen on this computer (name), or null. */
export function useDymoPrinterName(): string | null {
  return useSyncExternalStore(subscribe, () => savedDymoPrinter(), () => null)
}

/** This computer's tune (lib/labels/dymo.ts DymoTune). */
function useDymoTune(): DymoTune {
  const key = useSyncExternalStore(subscribe, () => savedDymoTuneKey(), () => JSON.stringify(DEFAULT_DYMO_TUNE))
  return normalizeDymoTune(JSON.parse(key))
}

/**
 * Settings → Tags: which DYMO LabelWriter THIS computer prints the 30373
 * rat-tail tags on (DYMO Connect, lib/labels/dymo.ts). Saved in this browser
 * only, like the Zebra. "Preview" asks DYMO Connect to draw the test tag —
 * what it will print; "Head at the other end" flips the tag on the 2-inch
 * page if the test print lands on the tail.
 */
export function DymoPrinterCard() {
  const { t } = useI18n()
  const td = t.tags.dymo
  const current = useDymoPrinterName()
  const tune = useDymoTune()
  const [printers, setPrinters] = useState<DymoPrinter[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const paper = DYMO_PAPERS[0]

  const errorText = (err: unknown) => td.errors[err instanceof DymoError ? err.code : 'print_failed']

  async function run(fn: () => Promise<void>) {
    setBusy(true)
    setMsg(null)
    try {
      await fn()
    } catch (err) {
      setMsg({ ok: false, text: errorText(err) })
    } finally {
      setBusy(false)
    }
  }

  const find = () =>
    run(async () => {
      const list = await listDymoPrinters()
      setPrinters(list)
      if (list.length === 0) setMsg({ ok: false, text: td.noneFound })
      else if (!savedDymoPrinter() && list.length === 1) saveDymoPrinter(list[0].name)
    })

  const showPreview = () =>
    run(async () => {
      setPreview(await renderDymoPreview(paper, DYMO_TEST_TAG))
    })

  const tuneKey = JSON.stringify(tune)
  const firstTune = useRef(tuneKey)
  useEffect(() => {
    if (!preview || tuneKey === firstTune.current) return
    firstTune.current = tuneKey
    const timer = setTimeout(() => {
      renderDymoPreview(paper, DYMO_TEST_TAG).then(setPreview, () => undefined)
    }, 400)
    return () => clearTimeout(timer)
  }, [tuneKey, preview, paper])

  const setTune = (patch: Partial<DymoTune>) => saveDymoTune({ ...tune, ...patch })
  const num = (v: string, dflt: number) => (v.trim() === '' || v === '-' ? dflt : Number(v))

  const test = () =>
    run(async () => {
      const p = await printTagsToDymo(paper, [DYMO_TEST_TAG])
      setMsg({ ok: true, text: td.testSent.replace('{printer}', p.name) })
    })

  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <h2 className="flex items-center gap-2 text-base font-bold text-foreground">
        <Printer size={18} weight="bold" />
        {td.title}
      </h2>
      <p className="mt-1 max-w-3xl text-sm text-text-secondary">{td.help}</p>
      <p className="mt-2 text-sm font-semibold text-foreground">
        {current ? td.current.replace('{printer}', current) : td.off}
      </p>

      <div className="mt-3 flex flex-wrap items-end gap-2">
        {printers && printers.length > 0 ? (
          <label className="block w-72">
            <span className={`block ${LABEL}`}>{td.printer}</span>
            <select
              value={current ?? ''}
              onChange={(e) => {
                saveDymoPrinter(e.target.value || null)
                setMsg(null)
              }}
              className={`${INPUT} mt-1`}
            >
              <option value="">{td.noneChosen}</option>
              {printers.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name}
                  {p.isConnected ? '' : ` (${td.notConnected})`}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <button type="button" disabled={busy} onClick={() => void find()} className={OUTLINE_BTN}>
          {busy && !printers ? td.finding : td.find}
        </button>
        {current ? (
          <>
            <button type="button" disabled={busy} onClick={() => void showPreview()} className={OUTLINE_BTN}>
              {td.preview}
            </button>
            <button type="button" disabled={busy} onClick={() => void test()} className={OUTLINE_BTN}>
              {td.test}
            </button>
          </>
        ) : null}
        <a href={DYMO_CONNECT_URL} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center text-sm font-semibold text-blue hover:underline">
          {td.download}
        </a>
      </div>

      {current ? (
        <fieldset className="mt-4 rounded-xl border border-border p-3">
          <legend className="px-1 text-sm font-bold text-foreground">{td.tune.title}</legend>
          <p className="text-xs text-text-secondary">{td.tune.help}</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="block">
              <span className={`block ${LABEL}`}>{td.tune.turn}</span>
              <select
                value={tune.turn}
                onChange={(e) => setTune({ turn: Number(e.target.value) as DymoTune['turn'] })}
                className={`${INPUT} mt-1`}
              >
                {DYMO_TURNS.map((deg) => (
                  <option key={deg} value={deg}>
                    {td.tune.turns[deg]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className={`block ${LABEL}`}>{td.tune.right}</span>
              <input
                type="number"
                step={1}
                min={-DYMO_SHIFT_MAX}
                max={DYMO_SHIFT_MAX}
                value={tune.right}
                onChange={(e) => setTune({ right: num(e.target.value, 0) })}
                className={`${INPUT} mt-1`}
              />
              <span className="mt-0.5 block text-[11px] text-text-secondary">{td.tune.rightHelp}</span>
            </label>
            <label className="block">
              <span className={`block ${LABEL}`}>{td.tune.down}</span>
              <input
                type="number"
                step={1}
                min={-DYMO_SHIFT_MAX}
                max={DYMO_SHIFT_MAX}
                value={tune.down}
                onChange={(e) => setTune({ down: num(e.target.value, 0) })}
                className={`${INPUT} mt-1`}
              />
              <span className="mt-0.5 block text-[11px] text-text-secondary">{td.tune.downHelp}</span>
            </label>
            <label className="block">
              <span className={`block ${LABEL}`}>{td.tune.lineSize}</span>
              <input
                type="number"
                step={1}
                min={DYMO_LINE_SIZES[0]}
                max={DYMO_LINE_SIZES[1]}
                value={tune.lineSize}
                onChange={(e) => setTune({ lineSize: num(e.target.value, DEFAULT_DYMO_TUNE.lineSize) })}
                className={`${INPUT} mt-1`}
              />
            </label>
            <label className="block">
              <span className={`block ${LABEL}`}>{td.tune.priceSize}</span>
              <input
                type="number"
                step={1}
                min={DYMO_PRICE_SIZES[0]}
                max={DYMO_PRICE_SIZES[1]}
                value={tune.priceSize}
                onChange={(e) => setTune({ priceSize: num(e.target.value, DEFAULT_DYMO_TUNE.priceSize) })}
                className={`${INPUT} mt-1`}
              />
            </label>
            <label className="block">
              <span className={`block ${LABEL}`}>{td.tune.codeSize}</span>
              <input
                type="number"
                step={1}
                min={DYMO_CODE_SIZES[0]}
                max={DYMO_CODE_SIZES[1]}
                value={tune.codeSize}
                onChange={(e) => setTune({ codeSize: num(e.target.value, DEFAULT_DYMO_TUNE.codeSize) })}
                className={`${INPUT} mt-1`}
              />
              <span className="mt-0.5 block text-[11px] text-text-secondary">{td.tune.codeSizeHelp}</span>
            </label>
            <label className="block">
              <span className={`block ${LABEL}`}>{td.tune.barHeight}</span>
              <input
                type="number"
                step={1}
                min={DYMO_BAR_HEIGHTS[0]}
                max={DYMO_BAR_HEIGHTS[1]}
                value={tune.barHeight}
                onChange={(e) => setTune({ barHeight: num(e.target.value, DEFAULT_DYMO_TUNE.barHeight) })}
                className={`${INPUT} mt-1`}
              />
              <span className="mt-0.5 block text-[11px] text-text-secondary">{td.tune.barHeightHelp}</span>
            </label>
            <label className="flex items-start gap-2 self-end text-sm text-foreground">
              <input
                type="checkbox"
                checked={tune.headAtEnd}
                onChange={(e) => setTune({ headAtEnd: e.target.checked })}
                className="mt-1 h-4 w-4 accent-gold"
              />
              <span>
                {td.headAtEnd}
                <span className="block text-xs text-text-secondary">{td.headAtEndHelp}</span>
              </span>
            </label>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void test()} className={OUTLINE_BTN}>
              {td.test}
            </button>
            <button
              type="button"
              onClick={() => saveDymoTune({ ...DEFAULT_DYMO_TUNE, headAtEnd: tune.headAtEnd })}
              className="inline-flex h-11 items-center text-sm font-semibold text-blue hover:underline"
            >
              {td.tune.reset}
            </button>
          </div>
        </fieldset>
      ) : null}

      {preview ? (
        <div className="mt-3">
          <div className={LABEL}>{td.previewTitle}</div>
          {/* DYMO Connect's own drawing of the label (a local data URL). */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={preview} alt={td.previewTitle} className="mt-1 max-h-64 rounded-md border border-border bg-white p-2" />
        </div>
      ) : null}
      {msg ? <p className={`mt-2 text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</p> : null}
    </section>
  )
}
