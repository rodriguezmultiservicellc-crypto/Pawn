'use client'

/**
 * Print button for tags and labels. The main button prints the default
 * template — straight to the DYMO when the template is a DYMO paper (the
 * 30373 tag) and a DYMO is chosen on this computer (DYMO Connect,
 * lib/labels/dymo.ts), else straight to the Zebra when one is chosen
 * (Zebra Browser Print, lib/labels/zebra.ts), else as a PDF. The caret lists
 * every template with PDF, ZPL file, Send to Zebra and, for a DYMO paper,
 * Send to DYMO.
 */

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { CaretDown, Printer } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import type { TagKind, TemplateChoice } from '@/lib/labels/templates'
import { savedZebraPrinter, sendZplToZebra, ZebraError, type ZebraErrorCode } from '@/lib/labels/zebra'
import { DymoError, dymoPaperById, printTagsToDymo, type DymoErrorCode } from '@/lib/labels/dymo'
import type { TagContent } from '@/lib/labels/tag-content'
import { useDymoPrinterName } from './DymoPrinterCard'

function subscribeZebra(cb: () => void): () => void {
  window.addEventListener('pawn-zebra-changed', cb)
  window.addEventListener('storage', cb)
  return () => {
    window.removeEventListener('pawn-zebra-changed', cb)
    window.removeEventListener('storage', cb)
  }
}
/** The Zebra chosen on this computer (name), or null. */
export function useZebraPrinterName(): string | null {
  return useSyncExternalStore(
    subscribeZebra,
    () => savedZebraPrinter()?.name ?? null,
    () => null,
  )
}

/** Tailwind w-72. */
const MENU_WIDTH_PX = 288

export function tagPrintUrl(kind: TagKind, target: Record<string, string>, template: string | null, format: 'pdf' | 'zpl' | 'dymo'): string {
  const sp = new URLSearchParams({ kind, ...target, format })
  if (template) sp.set('template', template)
  return `/api/print/tags?${sp.toString()}`
}

export default function PrintTagsMenu({
  kind,
  target,
  choices,
  label,
  disabled = false,
  onPrinted,
  compact = false,
}: {
  kind: TagKind
  /** {ids: 'a,b'} | {loan: id} | {ticket: id} */
  target: Record<string, string>
  choices: TemplateChoice[]
  label: string
  disabled?: boolean
  /** Called after a print was opened (e.g. to clear a selection or refresh). */
  onPrinted?: () => void
  compact?: boolean
}) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [align, setAlign] = useState<'left' | 'right'>('right')
  const ref = useRef<HTMLDivElement>(null)
  const def = choices.find((c) => c.isDefault) ?? choices[0]
  const zebraName = useZebraPrinterName()
  const dymoName = useDymoPrinterName()
  const [status, setStatus] = useState<
    | { kind: 'sending'; via: 'zebra' | 'dymo' }
    | { kind: 'sent'; printer: string }
    | { kind: 'error'; via: 'zebra' | 'dymo'; code: ZebraErrorCode | DymoErrorCode | 'fetch_failed'; template: string | null }
    | null
  >(null)

  useEffect(() => {
    if (status?.kind !== 'sent') return
    const timer = setTimeout(() => setStatus(null), 4000)
    return () => clearTimeout(timer)
  }, [status])

  async function toZebra(template: string | null) {
    setOpen(false)
    setStatus({ kind: 'sending', via: 'zebra' })
    let zpl: string
    try {
      const res = await fetch(tagPrintUrl(kind, target, template, 'zpl'))
      if (!res.ok) throw new Error(String(res.status))
      zpl = await res.text()
    } catch {
      setStatus({ kind: 'error', via: 'zebra', code: 'fetch_failed', template })
      return
    }
    try {
      const device = await sendZplToZebra(zpl)
      setStatus({ kind: 'sent', printer: device.name })
      onPrinted?.()
    } catch (err) {
      setStatus({ kind: 'error', via: 'zebra', code: err instanceof ZebraError ? err.code : 'write_failed', template })
    }
  }

  async function toDymo(template: string | null) {
    setOpen(false)
    setStatus({ kind: 'sending', via: 'dymo' })
    let job: { paper: string; contents: TagContent[] }
    try {
      const res = await fetch(tagPrintUrl(kind, target, template, 'dymo'))
      if (!res.ok) throw new Error(String(res.status))
      job = (await res.json()) as { paper: string; contents: TagContent[] }
    } catch {
      setStatus({ kind: 'error', via: 'dymo', code: 'fetch_failed', template })
      return
    }
    const paper = dymoPaperById(job.paper)
    if (!paper) {
      setStatus({ kind: 'error', via: 'dymo', code: 'fetch_failed', template })
      return
    }
    try {
      const printer = await printTagsToDymo(paper, job.contents)
      setStatus({ kind: 'sent', printer: printer.name })
      onPrinted?.()
    } catch (err) {
      setStatus({ kind: 'error', via: 'dymo', code: err instanceof DymoError ? err.code : 'print_failed', template })
    }
  }

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  function go(template: string | null, format: 'pdf' | 'zpl') {
    setOpen(false)
    const url = tagPrintUrl(kind, target, template, format)
    if (format === 'pdf') window.open(url, '_blank', 'noopener,noreferrer')
    else window.location.href = url
    onPrinted?.()
  }

  const pad = compact ? 'px-2 py-1 text-xs' : 'px-3 py-2 text-sm'
  const base = `inline-flex items-center gap-1 border border-border bg-card text-foreground hover:bg-background disabled:opacity-50`

  return (
    <div ref={ref} className="relative inline-flex" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        disabled={disabled}
        title={
          dymoName && def?.dymoPaper
            ? t.tags.dymo.sendTo.replace('{printer}', dymoName)
            : zebraName
              ? t.tags.zebra.sendTo.replace('{printer}', zebraName)
              : undefined
        }
        onClick={() =>
          dymoName && def?.dymoPaper
            ? void toDymo(def.key)
            : zebraName
              ? void toZebra(def?.key ?? null)
              : go(def?.key ?? null, 'pdf')
        }
        className={`${base} ${pad} rounded-l-md`}
      >
        <Printer size={compact ? 12 : 14} weight="bold" />
        {label}
      </button>
      <button
        type="button"
        disabled={disabled}
        aria-label={t.tags.formatZpl}
        aria-expanded={open}
        onClick={() => {
          // Open toward the side with room: a toolbar button on the left of
          // the page must not spill under the sidebar, a header button on
          // the right must not run off the screen.
          const r = ref.current?.getBoundingClientRect()
          if (r) setAlign(r.left + MENU_WIDTH_PX + 8 <= window.innerWidth ? 'left' : 'right')
          setOpen((v) => !v)
        }}
        className={`${base} ${compact ? 'px-1.5 py-1' : 'px-2 py-2'} -ml-px rounded-r-md`}
      >
        <CaretDown size={compact ? 10 : 12} weight="bold" />
      </button>
      {open ? (
        <div className={`absolute ${align === 'left' ? 'left-0' : 'right-0'} top-full z-30 mt-1 w-72 rounded-xl border border-border bg-card p-1 shadow-lg`}>
          {choices.map((c) => (
            <div key={c.key} className="rounded-lg px-2 py-1.5">
              <div className="text-sm font-semibold text-foreground">
                {c.name}
                {c.isDefault ? <span className="ml-1 text-xs font-normal text-muted">· {t.tags.templateDefault}</span> : null}
                {c.builtin ? <span className="ml-1 text-xs font-normal text-muted">· {t.tags.templateBuiltin}</span> : null}
              </div>
              <div className="mt-1 flex gap-2">
                <button type="button" onClick={() => go(c.key, 'pdf')} className="text-xs text-blue hover:underline">
                  {t.tags.formatPdf}
                </button>
                <button type="button" onClick={() => go(c.key, 'zpl')} className="text-xs text-blue hover:underline">
                  {t.tags.formatZpl}
                </button>
                <button type="button" onClick={() => void toZebra(c.key)} className="text-xs font-semibold text-blue hover:underline">
                  {t.tags.zebra.send}
                </button>
                {c.dymoPaper ? (
                  <button type="button" onClick={() => void toDymo(c.key)} className="text-xs font-semibold text-blue hover:underline">
                    {t.tags.dymo.send}
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      ) : null}
      {status ? (
        <div
          role="status"
          className={`absolute right-0 top-full z-30 mt-1 w-72 rounded-xl border bg-card px-3 py-2 text-xs shadow-lg ${
            status.kind === 'error' ? 'border-danger/40 text-danger' : 'border-border text-foreground'
          }`}
        >
          {status.kind === 'sending' ? (status.via === 'dymo' ? t.tags.dymo.sending : t.tags.zebra.sending) : null}
          {status.kind === 'sent' ? t.tags.zebra.sent.replace('{printer}', status.printer) : null}
          {status.kind === 'error' ? (
            <>
              <p>{status.via === 'dymo' ? t.tags.dymo.errors[status.code as DymoErrorCode | 'fetch_failed'] : t.tags.zebra.errors[status.code as ZebraErrorCode | 'fetch_failed']}</p>
              <div className="mt-1 flex gap-3">
                <button type="button" onClick={() => { setStatus(null); go(status.template, 'pdf') }} className="font-semibold text-blue hover:underline">
                  {t.tags.zebra.pdfInstead}
                </button>
                <button type="button" onClick={() => setStatus(null)} className="text-muted hover:underline">
                  {t.common.close}
                </button>
              </div>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
