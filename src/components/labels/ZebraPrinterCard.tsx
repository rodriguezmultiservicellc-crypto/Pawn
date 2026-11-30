'use client'

import { useState } from 'react'
import { Printer } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { INPUT, LABEL, OUTLINE_BTN } from '@/lib/ui/ledger'
import { useZebraPrinterName } from './PrintTagsMenu'
import {
  listZebraPrinters,
  saveZebraPrinter,
  savedZebraPrinter,
  sendZplToZebra,
  ZEBRA_TEST_ZPL,
  ZebraError,
  type ZebraDevice,
} from '@/lib/labels/zebra'

/** Zebra's own download page for Browser Print. */
const BROWSER_PRINT_URL = 'https://www.zebra.com/us/en/support-downloads/software/printer-software/browser-print.html'

/**
 * Settings → Tags: which Zebra THIS computer prints labels on (Zebra Browser
 * Print, lib/labels/zebra.ts). Saved in this browser only — any staff role
 * may set the printer of the computer they work at.
 */
export function ZebraPrinterCard() {
  const { t } = useI18n()
  const tz = t.tags.zebra
  const current = useZebraPrinterName()
  const [printers, setPrinters] = useState<ZebraDevice[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const errorText = (err: unknown) =>
    tz.errors[err instanceof ZebraError ? err.code : 'write_failed']

  async function find() {
    setBusy(true)
    setMsg(null)
    try {
      const r = await listZebraPrinters()
      const list = r.printers.length > 0 ? r.printers : r.fallback ? [r.fallback] : []
      setPrinters(list)
      if (list.length === 0) setMsg({ ok: false, text: tz.noneFound })
      else if (!savedZebraPrinter() && list.length === 1) saveZebraPrinter(list[0])
    } catch (err) {
      setPrinters(null)
      setMsg({ ok: false, text: errorText(err) })
    } finally {
      setBusy(false)
    }
  }

  async function test() {
    setBusy(true)
    setMsg(null)
    try {
      const device = await sendZplToZebra(ZEBRA_TEST_ZPL)
      setMsg({ ok: true, text: tz.testSent.replace('{printer}', device.name) })
    } catch (err) {
      setMsg({ ok: false, text: errorText(err) })
    } finally {
      setBusy(false)
    }
  }

  const savedUid = current ? (savedZebraPrinter()?.uid ?? '') : ''

  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <h2 className="flex items-center gap-2 text-base font-bold text-foreground">
        <Printer size={18} weight="bold" />
        {tz.title}
      </h2>
      <p className="mt-1 max-w-3xl text-sm text-text-secondary">{tz.help}</p>
      <p className="mt-2 text-sm font-semibold text-foreground">
        {current ? tz.current.replace('{printer}', current) : tz.off}
      </p>

      <div className="mt-3 flex flex-wrap items-end gap-2">
        {printers && printers.length > 0 ? (
          <label className="block w-72">
            <span className={`block ${LABEL}`}>{tz.printer}</span>
            <select
              value={savedUid}
              onChange={(e) => {
                const d = printers.find((p) => p.uid === e.target.value) ?? null
                saveZebraPrinter(d)
                setMsg(null)
              }}
              className={`${INPUT} mt-1`}
            >
              <option value="">{tz.noneChosen}</option>
              {printers.map((p) => (
                <option key={p.uid} value={p.uid}>
                  {p.name}
                  {p.connection ? ` (${p.connection})` : ''}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <button type="button" disabled={busy} onClick={() => void find()} className={OUTLINE_BTN}>
          {busy && !printers ? tz.finding : tz.find}
        </button>
        {current ? (
          <button type="button" disabled={busy} onClick={() => void test()} className={OUTLINE_BTN}>
            {tz.test}
          </button>
        ) : null}
        <a href={BROWSER_PRINT_URL} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center text-sm font-semibold text-blue hover:underline">
          {tz.download}
        </a>
      </div>
      {msg ? <p className={`mt-2 text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</p> : null}
    </section>
  )
}
