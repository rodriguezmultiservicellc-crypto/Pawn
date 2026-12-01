'use client'

import { useState, useSyncExternalStore } from 'react'
import { Printer } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { INPUT, LABEL, OUTLINE_BTN } from '@/lib/ui/ledger'
import {
  DYMO_CHANGED_EVENT,
  DYMO_PAPERS,
  DYMO_TEST_TAG,
  DymoError,
  dymoHeadAtEnd,
  listDymoPrinters,
  printTagsToDymo,
  renderDymoPreview,
  saveDymoHeadAtEnd,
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

function useHeadAtEnd(): boolean {
  return useSyncExternalStore(subscribe, () => dymoHeadAtEnd(), () => false)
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
  const headAtEnd = useHeadAtEnd()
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
        <label className="mt-3 flex items-start gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            checked={headAtEnd}
            onChange={(e) => {
              saveDymoHeadAtEnd(e.target.checked)
              setPreview(null)
            }}
            className="mt-1 h-4 w-4 accent-gold"
          />
          <span>
            {td.headAtEnd}
            <span className="block text-xs text-text-secondary">{td.headAtEndHelp}</span>
          </span>
        </label>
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
