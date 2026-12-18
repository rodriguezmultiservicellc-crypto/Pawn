'use client'

import { useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Handshake } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { FOCUS, INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { formatMoney } from '@/lib/format/money'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { inventoryStatusLabel } from '@/lib/inventory/labels'
import { memoDueState, memoMatches } from '@/lib/inventory/memo'
import type { MemoVendor, OpenMemo, RecentlyEndedMemo } from '@/lib/inventory/memo-server'
import type { MemoUndo } from '@/lib/inventory/memo'
import { markMemoAction, saveVendorMemoTermsAction } from './actions'
import { MemoActionDialog, MemoDueBadge, UndoBar, UndoButton, undoLabel, useMemoText, type MemoDialogKind } from '@/components/inventory/MemoParts'

export default function MemoStock({
  memos,
  recent,
  vendors,
  suppliers,
  today,
  vendorFilter,
  canReceive,
}: {
  memos: OpenMemo[]
  /** Ended lately by staff, not undone (patches/0332). */
  recent: RecentlyEndedMemo[]
  vendors: MemoVendor[]
  suppliers: Array<{ name: string; count: number }>
  today: string
  vendorFilter: string | null
  canReceive: boolean
}) {
  const { t } = useI18n()
  const x = t.memo
  const router = useRouter()
  const [dialog, setDialog] = useState<{ kind: MemoDialogKind; memo: OpenMemo } | null>(null)
  const [done, setDone] = useState<{ undo: MemoUndo; itemId: string; label: string } | null>(null)
  const [query, setQuery] = useState('')
  const shown = useMemo(() => memos.filter((m) => memoMatches(m, query)), [memos, query])

  const stats = useMemo(() => {
    let cents = 0
    let overdue = 0
    let soon = 0
    for (const m of memos) {
      cents += Math.round(m.cost * 100)
      const s = memoDueState(m.returnBy, today)
      if (s === 'overdue') overdue += 1
      else if (s === 'soon') soon += 1
    }
    return { cost: cents / 100, overdue, soon }
  }, [memos, today])

  const activeVendors = vendors.filter((v) => v.isActive)

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground">{x.title}</h1>
          <p className="mt-1 max-w-3xl text-sm text-text-secondary">{x.subtitle}</p>
        </div>
        <Link href="/reports/memo" className={OUTLINE_BTN}>
          {x.reportLink}
        </Link>
      </header>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-card px-4 py-3">
          <div className={LABEL}>{x.statPieces}</div>
          <div className="font-mono text-2xl font-bold text-foreground">{memos.length}</div>
          <div className="text-sm text-text-secondary">
            {formatMoney(stats.cost)} · {x.statCost}
          </div>
        </div>
        <div className={`rounded-xl border bg-card px-4 py-3 ${stats.overdue > 0 ? 'border-danger/50' : 'border-border'}`}>
          <div className={LABEL}>{x.statOverdue}</div>
          <div className={`font-mono text-2xl font-bold ${stats.overdue > 0 ? 'text-danger' : 'text-foreground'}`}>{stats.overdue}</div>
        </div>
        <div className={`rounded-xl border bg-card px-4 py-3 ${stats.soon > 0 ? 'border-warning/50' : 'border-border'}`}>
          <div className={LABEL}>{x.statSoon}</div>
          <div className="font-mono text-2xl font-bold text-foreground">{stats.soon}</div>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3">
      <label className="block w-full max-w-md">
        <span className={`block ${LABEL}`}>{x.searchLabel}</span>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={x.searchPlaceholder}
          className={`${INPUT} mt-1`}
        />
      </label>
      {vendors.length > 0 ? (
        <label className="block w-64">
          <span className={`block ${LABEL}`}>{x.colVendor}</span>
          <select
            value={vendorFilter ?? ''}
            onChange={(e) => router.push(e.target.value ? `/inventory/memo?vendor=${e.target.value}` : '/inventory/memo')}
            className={`${INPUT} mt-1`}
          >
            <option value="">{x.allVendors}</option>
            {vendors.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {query.trim() && memos.length > 0 ? (
        <span className="pb-3 text-sm text-text-secondary">
          {x.searchShowing.replace('{n}', String(shown.length)).replace('{total}', String(memos.length))}
        </span>
      ) : null}
      </div>

      {done ? <UndoBar undo={done.undo} itemId={done.itemId} label={done.label} onDismiss={() => setDone(null)} /> : null}

      <section className="overflow-x-auto rounded-xl border border-border bg-card">
        {memos.length === 0 ? (
          <p className="px-4 py-6 text-sm text-text-secondary">{x.none}</p>
        ) : shown.length === 0 ? (
          <p className="px-4 py-6 text-sm text-text-secondary">{x.searchNone}</p>
        ) : (
          <table className="w-full min-w-[960px] text-sm">
            <thead className="bg-background">
              <tr className="text-left">
                <th className={`${LABEL} px-4 py-2`}>{x.colPiece}</th>
                <th className={`${LABEL} px-4 py-2`}>{x.colVendor}</th>
                <th className={`${LABEL} px-4 py-2 text-right`}>{x.colCost}</th>
                <th className={`${LABEL} px-4 py-2`}>{x.colReturnBy}</th>
                <th className={`${LABEL} px-4 py-2`}>{x.colStatus}</th>
                <th className={`${LABEL} px-4 py-2`}>{x.colActions}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((m) => {
                const onShelf = m.status === 'available' && !m.reserved
                return (
                  <tr key={m.id} className="border-t border-border align-top hover:bg-background">
                    <td className="px-4 py-2">
                      <Link href={`/inventory/${m.itemId}`} className="font-mono font-bold text-blue hover:underline">
                        {m.sku ?? '—'}
                      </Link>
                      <div className="max-w-xs truncate text-text-secondary">{m.description ?? ''}</div>
                    </td>
                    <td className="px-4 py-2 font-semibold text-foreground">{m.vendor}</td>
                    <td className="px-4 py-2 text-right font-mono">{formatMoney(m.cost)}</td>
                    <td className="px-4 py-2">
                      <MemoDueBadge returnBy={m.returnBy} today={today} />
                    </td>
                    <td className="px-4 py-2 text-text-secondary">
                      {inventoryStatusLabel(m.status as Parameters<typeof inventoryStatusLabel>[0], t)}
                      {m.reserved ? <div className="text-xs">{x.reserved}</div> : null}
                    </td>
                    <td className="px-4 py-2">
                      <div className="flex flex-wrap gap-1">
                        <button type="button" disabled={!onShelf} onClick={() => setDialog({ kind: 'returned', memo: m })} className={`${OUTLINE_BTN} h-9 px-3`}>
                          {x.returnBtn}
                        </button>
                        <button type="button" onClick={() => setDialog({ kind: 'bought', memo: m })} className={`${OUTLINE_BTN} h-9 px-3`}>
                          {x.boughtBtn}
                        </button>
                        <button type="button" onClick={() => setDialog({ kind: 'edit', memo: m })} className={`${OUTLINE_BTN} h-9 px-3`}>
                          {x.editBtn}
                        </button>
                      </div>
                      {m.lastEditId ? (
                        <div className="mt-1">
                          <UndoButton undo={{ kind: 'edit', editId: m.lastEditId }} itemId={m.itemId} label={x.undo.lastChange} />
                        </div>
                      ) : null}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </section>

      {dialog ? (
        <MemoActionDialog
          kind={dialog.kind}
          memo={{ id: dialog.memo.id, itemId: dialog.memo.itemId, sku: dialog.memo.sku, vendor: dialog.memo.vendor, cost: dialog.memo.cost, returnBy: dialog.memo.returnBy, notes: dialog.memo.notes }}
          onClose={() => setDialog(null)}
          onDone={(undo) => {
            if (undo) setDone({ undo, itemId: dialog.memo.itemId, label: undoLabel(x, dialog.kind, dialog.memo.sku, dialog.memo.vendor) })
            setDialog(null)
            router.refresh()
          }}
        />
      ) : null}

      {recent.length > 0 ? <RecentlyClosed recent={recent} /> : null}

      <MarkSupplierCard vendors={activeVendors} suppliers={suppliers} canReceive={canReceive} />
      <VendorTermsCard vendors={vendors} />
    </div>
  )
}

function MarkSupplierCard({
  vendors,
  suppliers,
  canReceive,
}: {
  vendors: MemoVendor[]
  suppliers: Array<{ name: string; count: number }>
  canReceive: boolean
}) {
  const { t } = useI18n()
  const x = t.memo
  const text = useMemoText()
  const router = useRouter()
  const [vendorId, setVendorId] = useState('')
  const [supplier, setSupplier] = useState('')
  const [returnBy, setReturnBy] = useState('')
  const [notes, setNotes] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string; skipped?: string[] } | null>(null)
  const [pending, start] = useTransition()

  function submit() {
    setMsg(null)
    start(async () => {
      const r = await markMemoAction({ vendorId, supplierName: supplier, returnBy, notes })
      if (!r.ok) {
        setMsg({ ok: false, text: text.error(r.error) })
        return
      }
      setMsg({
        ok: true,
        text: r.marked === 1 ? x.markedOne : x.marked.replace('{n}', String(r.marked)),
        skipped: r.skipped.map((s) => `${s.sku ?? '—'}: ${text.skip(s.why, s.status)}`),
      })
      setSupplier('')
      router.refresh()
    })
  }

  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <h2 className="flex items-center gap-2 font-semibold text-foreground">
        <Handshake size={18} weight="bold" className="text-text-secondary" />
        {x.markTitle}
      </h2>
      <p className="mt-1 max-w-3xl text-sm text-text-secondary">{x.markHelp}</p>
      {vendors.length === 0 ? (
        <p className="mt-3 text-sm text-text-secondary">
          {x.noVendors}{' '}
          {canReceive ? (
            <Link href="/inventory/receiving/vendors" className="font-semibold text-blue hover:underline">
              {x.vendorsLink}
            </Link>
          ) : null}
        </p>
      ) : (
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
          <label className="block">
            <span className={`block ${LABEL}`}>{x.vendorLabel}</span>
            <select value={vendorId} onChange={(e) => setVendorId(e.target.value)} className={`${INPUT} mt-1`}>
              <option value="">{x.pickVendor}</option>
              {vendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={`block ${LABEL}`}>{x.supplierLabel}</span>
            <select value={supplier} onChange={(e) => setSupplier(e.target.value)} className={`${INPUT} mt-1`}>
              <option value="">{x.pickSupplier}</option>
              {suppliers.map((s) => (
                <option key={s.name} value={s.name}>
                  {x.supplierCount.replace('{name}', s.name).replace('{n}', String(s.count))}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={`block ${LABEL}`}>{x.returnByLabel}</span>
            <input type="date" value={returnBy} onChange={(e) => setReturnBy(e.target.value)} className={`${INPUT} mt-1`} />
          </label>
          <label className="block">
            <span className={`block ${LABEL}`}>{x.notesLabel}</span>
            <input value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} className={`${INPUT} mt-1`} />
          </label>
        </div>
      )}
      {vendors.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" disabled={pending || !vendorId || !supplier} onClick={submit} className={`${PRIMARY_BTN} h-11`}>
            {pending ? x.saving : x.markBtn}
          </button>
          {msg ? (
            <div role="status" className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>
              {msg.text}
            </div>
          ) : null}
        </div>
      ) : null}
      {msg?.skipped?.length ? (
        <div className="mt-2 text-sm text-text-secondary">
          <div className="font-semibold">{x.skippedTitle}</div>
          <ul className="list-inside list-disc">
            {msg.skipped.slice(0, 50).map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  )
}

/** Returned / bought / taken off memo in the last 30 days, each with Undo (patches/0332). */
function RecentlyClosed({ recent }: { recent: RecentlyEndedMemo[] }) {
  const { t, lang } = useI18n()
  const x = t.memo
  const timeZone = useShopTimeZone()
  const day = new Intl.DateTimeFormat(lang === 'es' ? 'es-US' : 'en-US', { timeZone, dateStyle: 'medium' })
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <h2 className="font-semibold text-foreground">{x.undo.recentTitle}</h2>
      <p className="mt-1 max-w-3xl text-sm text-text-secondary">{x.undo.recentHelp}</p>
      <div className="mt-3 divide-y divide-border">
        {recent.map((r) => (
          <div key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-1.5 text-sm">
            <Link href={`/inventory/${r.itemId}`} className="w-32 font-mono font-bold text-blue hover:underline">
              {r.sku ?? '—'}
            </Link>
            <span className="min-w-0 flex-1 truncate text-text-secondary">{r.description ?? ''}</span>
            <span className="w-48 truncate font-semibold text-foreground">{r.vendor}</span>
            <span className="w-44">
              {x.undo.kinds[r.endKind]}
              {r.billNumber ? <span className="font-mono text-text-secondary"> · {r.billNumber}</span> : null}
            </span>
            <span className="w-28 text-text-secondary">{day.format(new Date(r.endedAt))}</span>
            <UndoButton undo={{ kind: 'end', memoId: r.id }} itemId={r.itemId} />
          </div>
        ))}
      </div>
    </section>
  )
}

function VendorTermsCard({ vendors }: { vendors: MemoVendor[] }) {
  const { t } = useI18n()
  const x = t.memo
  if (vendors.length === 0) return null
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <h2 className="font-semibold text-foreground">{x.termsTitle}</h2>
      <p className="mt-1 max-w-3xl text-sm text-text-secondary">{x.termsHelp}</p>
      <div className="mt-3 divide-y divide-border">
        {vendors.map((v) => (
          <VendorTermsRow key={v.id} vendor={v} />
        ))}
      </div>
    </section>
  )
}

function VendorTermsRow({ vendor }: { vendor: MemoVendor }) {
  const { t } = useI18n()
  const x = t.memo
  const text = useMemoText()
  const [terms, setTerms] = useState(vendor.terms)
  const [days, setDays] = useState(vendor.netDays ? String(vendor.netDays) : '30')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()
  const changed = terms !== vendor.terms || (terms === 'net' && Number(days) !== vendor.netDays)

  function save() {
    setMsg(null)
    start(async () => {
      const r = await saveVendorMemoTermsAction({ vendorId: vendor.id, terms, netDays: terms === 'net' ? Number(days) : null })
      setMsg(r.ok ? { ok: true, text: x.termsSaved } : { ok: false, text: text.error(r.error) })
    })
  }

  return (
    <div className="flex flex-wrap items-center gap-3 py-1.5">
      <div className="w-56 truncate font-semibold text-foreground">{vendor.name}</div>
      <div className="w-56">
        <select
          aria-label={x.termsTitle}
          value={terms}
          onChange={(e) => setTerms(e.target.value === 'net' ? 'net' : 'due_on_receipt')}
          className={`${INPUT} h-9 py-1`}
        >
          <option value="due_on_receipt">{x.termsDue}</option>
          <option value="net">{x.termsNet}</option>
        </select>
      </div>
      {terms === 'net' ? (
        <label className="flex items-center gap-2">
          <span className={LABEL}>{x.netDaysLabel}</span>
          <span className="w-20">
            <input type="number" min={1} max={365} value={days} onChange={(e) => setDays(e.target.value)} className={`${INPUT} h-9 py-1`} />
          </span>
        </label>
      ) : null}
      <button type="button" disabled={pending || !changed} onClick={save} className={`${OUTLINE_BTN} ${FOCUS} h-9 px-3`}>
        {pending ? x.saving : x.save}
      </button>
      {msg ? <span className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</span> : null}
    </div>
  )
}
