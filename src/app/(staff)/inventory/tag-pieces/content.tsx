'use client'

import { useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { ArrowLeft, Broadcast, Barcode } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { resolveScanAction } from '@/app/(staff)/scan-actions'
import { linkTagAction } from '@/app/(staff)/rfid-actions'
import { useTagRead } from '@/components/rfid/useTagRead'
import { tagIdForDisplay, type SingleTag } from '@/lib/rfid/tags'

type Piece = { id: string; sku: string; description: string }

/**
 * Tag existing stock quickly: the barcode says WHICH piece, the tag read says
 * WHICH tag. One piece at a time; nothing is saved unless exactly one tag was
 * read (rule 71).
 */
export default function TagPiecesContent({ rfidOn }: { rfidOn: boolean }) {
  const { t } = useI18n()
  const tr = t.tags.rfid
  const tb = tr.bulk
  const [code, setCode] = useState('')
  const [piece, setPiece] = useState<Piece | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [count, setCount] = useState(0)
  const [pending, start] = useTransition()
  const pieceInput = useRef<HTMLInputElement>(null)

  function statusLabel(s: string): string {
    switch (s) {
      case 'sold': return t.inventory.statusSold
      case 'scrapped': return t.inventory.statusScrapped
      default: return s
    }
  }

  function findPiece(e: React.FormEvent) {
    e.preventDefault()
    const q = code.trim()
    if (!q) return
    start(async () => {
      const hit = await resolveScanAction(q)
      if (hit.kind !== 'inventory') {
        setMsg({ ok: false, text: tb.notAPiece.replace('{code}', q) })
        return
      }
      if (hit.status === 'sold' || hit.status === 'scrapped') {
        setMsg({ ok: false, text: tb.notInStock.replace('{code}', hit.sku).replace('{status}', statusLabel(hit.status)) })
        return
      }
      setMsg(null)
      setCode('')
      setPiece({ id: hit.id, sku: hit.sku, description: hit.description })
    })
  }

  function onSettled(r: SingleTag) {
    if (!piece) return
    if (!r.ok) {
      setMsg({ ok: false, text: (tr.errors as Record<string, string>)[r.reason] ?? tr.errors.rfid_failed })
      return
    }
    const target = piece
    start(async () => {
      const res = await linkTagAction({ epc: r.epc, inventoryItemId: target.id })
      if (!res.ok) {
        const text = (tr.errors as Record<string, string>)[res.error] ?? tr.errors.rfid_failed
        setMsg({ ok: false, text: text.replace('{code}', res.code ?? '') })
        return
      }
      setCount((n) => n + 1)
      setMsg({
        ok: true,
        text: `${tb.done.replace('{sku}', target.sku).replace('{tag}', tagIdForDisplay(r.epc))}${res.replaced ? ` ${tr.replacedOk}` : ''}`,
      })
      setPiece(null)
      setTimeout(() => pieceInput.current?.focus(), 0)
    })
  }
  const reader = useTagRead(onSettled)

  const input = 'w-full rounded-xl border border-border bg-card px-3 py-2 font-mono text-sm focus:border-blue focus:outline-none'
  return (
    <div className="space-y-6">
      <Link href="/inventory" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
        <ArrowLeft size={14} weight="bold" />
        {t.inventory.title}
      </Link>
      <div>
        <h1 className="font-display text-2xl font-bold text-foreground">{tb.title}</h1>
        <p className="mt-1 text-sm text-muted">{tb.subtitle}</p>
      </div>

      {!rfidOn ? (
        <div className="rounded-xl border border-border bg-background px-4 py-3 text-sm text-muted">{tb.off}</div>
      ) : (
        <div className="max-w-xl space-y-4 rounded-xl border border-border bg-card p-4">
          {!piece ? (
            <form onSubmit={findPiece} className="space-y-2">
              <label className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Barcode size={18} />
                {tb.stepPiece}
              </label>
              <input
                ref={pieceInput}
                autoFocus
                value={code}
                onChange={(e) => setCode(e.target.value)}
                disabled={pending}
                placeholder={t.tags.scan.placeholder}
                autoComplete="off"
                className={input}
              />
            </form>
          ) : (
            <div className="space-y-2">
              <div className="rounded-xl border border-border bg-background px-3 py-2 text-sm">
                <span className="font-mono text-foreground">{piece.sku}</span>
                <span className="text-muted"> · {piece.description}</span>
              </div>
              <label className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Broadcast size={18} />
                {tb.stepTag}
              </label>
              <input
                {...reader.inputProps}
                autoFocus
                disabled={pending}
                placeholder={pending ? tr.waiting : tr.readNow}
                className={input}
              />
              <p className="text-xs text-muted">{tr.readHelp}</p>
              <button
                type="button"
                onClick={() => { reader.reset(); setPiece(null); setMsg(null) }}
                className="rounded-xl border border-border bg-card px-3 py-1.5 text-sm text-foreground hover:bg-background"
              >
                {tb.skip}
              </button>
            </div>
          )}
          {msg ? <p className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</p> : null}
          <p className="text-xs text-muted">{tb.count.replace('{count}', String(count))}</p>
        </div>
      )}
    </div>
  )
}
