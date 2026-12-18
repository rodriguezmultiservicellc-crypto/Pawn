'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import { INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { parseGrams } from '@/lib/repair/item-weights'
import type { BagCandidate, WorkshopView } from '@/lib/repair/sendout-server'
import { createBagAction } from '@/app/(staff)/repair/sendout-actions'

/** Weights typed per item, keyed by line item id; a ticket is in the bag
 *  when it has at least one item ticked. */
type Picks = Record<string, Record<string, string>>

/**
 * "Send several" (patches/0333): one workshop, several tickets, one bag and
 * one printed list. Each ticket becomes its own send-out (rule 90). Shown
 * inside the Send several popup (SendSeveralButton).
 */
export function BagForm({ workshops, candidates, onClose }: { workshops: WorkshopView[]; candidates: BagCandidate[]; onClose: () => void }) {
  const { t } = useI18n()
  const x = t.sendout
  const b = x.bag
  const router = useRouter()
  const [pending, start] = useTransition()
  const active = workshops.filter((w) => w.isActive)
  const [vendorId, setVendorId] = useState(active.length === 1 ? active[0].id : '')
  const [expectedBack, setExpectedBack] = useState('')
  const [notes, setNotes] = useState('')
  const [query, setQuery] = useState('')
  const [picks, setPicks] = useState<Picks>({})
  const [error, setError] = useState<string | null>(null)

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return candidates
    return candidates.filter((c) => [c.ticketNumber, c.envelope ?? '', c.customer].some((s) => s.toLowerCase().includes(q)))
  }, [candidates, query])
  const pickedTickets = Object.entries(picks).filter(([, items]) => Object.keys(items).length > 0)

  function toggleItem(ticketId: string, item: BagCandidate['items'][number], on: boolean) {
    setPicks((p) => {
      const items = { ...(p[ticketId] ?? {}) }
      if (on) items[item.id] = item.startWeight?.toString() ?? ''
      else delete items[item.id]
      return { ...p, [ticketId]: items }
    })
  }

  function submit() {
    setError(null)
    if (!vendorId) return setError(x.errors.repair_sendout_workshop_not_found)
    if (pickedTickets.length === 0) return setError(x.errors.repair_sendout_items_invalid)
    const tickets: Array<{ ticketId: string; items: Array<{ lineItemId: string; weightOut: number }>; work: string; declaredValue: null }> = []
    for (const [ticketId, items] of pickedTickets) {
      const c = candidates.find((k) => k.ticketId === ticketId)
      const list: Array<{ lineItemId: string; weightOut: number }> = []
      for (const [lineItemId, w] of Object.entries(items)) {
        const g = parseGrams(w)
        if (g == null) {
          const li = c?.items.find((i) => i.id === lineItemId)
          return setError(b.weighItem.replace('{ticket}', c?.ticketNumber ?? '').replace('{n}', String(li?.lineIndex ?? '')))
        }
        list.push({ lineItemId, weightOut: g })
      }
      const work = (c?.items ?? [])
        .filter((i) => i.id in items && i.workNeeded)
        .map((i) => `${i.lineIndex}. ${i.workNeeded}`)
        .join('\n')
      tickets.push({ ticketId, items: list, work, declaredValue: null })
    }
    start(async () => {
      const r = await createBagAction({ vendorId, expectedBack, notes, tickets })
      if (!r.ok) {
        const text = (x.errors as Record<string, string>)[r.error] ?? x.errors.failed
        return setError(r.item ? text.replace('{n}', String(r.item)) : text.replace(' {n}', ''))
      }
      router.push(`/repair/workshops/bags/${r.id}?new=1`)
    })
  }

  return (
    <div className="space-y-3">
      <h2 className="text-lg font-semibold text-foreground">{b.title}</h2>
      <p className="max-w-3xl text-sm text-text-secondary">{b.help}</p>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <label className="block">
          <span className={`block ${LABEL}`}>{x.workshop}</span>
          <select value={vendorId} onChange={(e) => setVendorId(e.target.value)} className={`${INPUT} mt-1`}>
            <option value="">{x.pickWorkshop}</option>
            {active.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={`block ${LABEL}`}>{x.expectedBack}</span>
          <input type="date" value={expectedBack} onChange={(e) => setExpectedBack(e.target.value)} className={`${INPUT} mt-1`} />
        </label>
        <label className="block">
          <span className={`block ${LABEL}`}>{x.note}</span>
          <input value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} className={`${INPUT} mt-1`} />
        </label>
      </div>
      <label className="block max-w-md">
        <span className={`block ${LABEL}`}>{b.find}</span>
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={b.findPlaceholder} className={`${INPUT} mt-1`} />
      </label>
      {candidates.length === 0 ? <p className="text-sm text-text-secondary">{b.noTickets}</p> : null}
      <div className="max-h-[45vh] divide-y divide-border overflow-y-auto rounded-md border border-border">
        {shown.map((c) => (
          <div key={c.ticketId} className="px-3 py-2 text-sm">
            <div className="flex flex-wrap gap-x-3">
              <span className="font-mono font-bold text-foreground">{c.ticketNumber}</span>
              {c.envelope ? <span className="font-mono text-text-secondary">#{c.envelope}</span> : null}
              <span className="text-text-secondary">{c.customer}</span>
            </div>
            {c.items.map((i) => {
              const on = i.id in (picks[c.ticketId] ?? {})
              return (
                <div key={i.id} className="mt-1 flex flex-wrap items-center gap-3 pl-2">
                  <label className="flex min-w-0 flex-1 items-center gap-2">
                    <input type="checkbox" checked={on} onChange={(e) => toggleItem(c.ticketId, i, e.target.checked)} />
                    <span className="font-mono text-text-secondary">{i.lineIndex}.</span>
                    <span className="truncate">{i.title}</span>
                  </label>
                  {on ? (
                    <label className="flex items-center gap-2">
                      <span className={LABEL}>{x.weightOut}</span>
                      <input
                        inputMode="decimal"
                        value={picks[c.ticketId]?.[i.id] ?? ''}
                        onChange={(e) => setPicks((p) => ({ ...p, [c.ticketId]: { ...(p[c.ticketId] ?? {}), [i.id]: e.target.value } }))}
                        className={`${INPUT} h-9 w-24 py-1`}
                      />
                      <span className="text-text-secondary">g</span>
                    </label>
                  ) : null}
                </div>
              )
            })}
          </div>
        ))}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={pending} onClick={submit} className={PRIMARY_BTN}>
          {pending ? x.saving : b.send.replace('{n}', String(pickedTickets.length))}
        </button>
        <button type="button" disabled={pending} onClick={onClose} className={OUTLINE_BTN}>
          {x.cancel}
        </button>
      </div>
    </div>
  )
}
