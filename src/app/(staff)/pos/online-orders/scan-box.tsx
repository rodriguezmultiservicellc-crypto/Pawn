'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { QrCode } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { FOCUS } from '@/lib/ui/ledger'
import { resolveScanAction } from '@/app/(staff)/scan-actions'

/**
 * The customer shows the pickup QR from the ready-for-pickup email: a counter
 * scanner types its address here (or the clerk types the WO- number) and the
 * order opens. It only finds the order — the handover still checks the ID.
 */
export function PickupCodeScanBox() {
  const { t } = useI18n()
  const s = t.onlineOrders.scan
  const router = useRouter()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [miss, setMiss] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const q = code.trim()
    if (!q) return
    setBusy(true)
    setMiss(null)
    try {
      const hit = await resolveScanAction(q)
      if (hit.kind === 'online_order') {
        router.push(hit.href)
        return
      }
      setMiss(s.notFound.replace('{code}', q.length > 40 ? `${q.slice(0, 40)}…` : q))
      setCode('')
      inputRef.current?.focus()
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-1">
      <label htmlFor="pickup-code" className="text-sm font-semibold text-foreground">
        {s.label}
      </label>
      <div className="flex max-w-xl gap-2">
        <div className="relative flex-1">
          <QrCode size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary" />
          <input
            id="pickup-code"
            ref={inputRef}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder={s.placeholder}
            autoComplete="off"
            spellCheck={false}
            className={`h-10 w-full rounded-xl border border-border bg-card pl-9 pr-3 text-sm text-foreground outline-none placeholder:text-text-secondary focus:border-blue ${FOCUS}`}
          />
        </div>
        <button
          type="submit"
          disabled={busy || !code.trim()}
          className={`h-10 rounded-xl bg-gold px-4 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50 ${FOCUS}`}
        >
          {s.button}
        </button>
      </div>
      {miss ? <p className="text-sm text-danger">{miss}</p> : null}
    </form>
  )
}
