'use client'

/**
 * Memo stock pieces shared by /inventory/memo and the piece's page
 * (patches/0325): the return-by badge, the action dialog (return / bought /
 * not memo / change), and the piece's Memo card.
 */

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Handshake } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { formatMoney } from '@/lib/format/money'
import { formatCalendarDate } from '@/lib/format/date'
import { memoDueState, undoableEnd, type MemoError, type MemoSkipReason, type MemoUndo } from '@/lib/inventory/memo'
import type { ItemMemo, MemoVendor } from '@/lib/inventory/memo-server'
import { editMemoAction, endMemoAction, markMemoAction, undoMemoAction } from '@/app/(staff)/inventory/memo/actions'

/** The words for a memo refusal / a skipped piece. */
export function useMemoText() {
  const { t } = useI18n()
  const x = t.memo
  return {
    error: (code: MemoError | 'invalid') => (x.errors as Record<string, string>)[code] ?? x.errors.failed,
    skip: (why: MemoSkipReason, status?: string) => (why === 'status' ? x.skip.status.replace('{status}', status ?? '') : x.skip[why]),
  }
}

export function MemoDueBadge({ returnBy, today }: { returnBy: string | null; today: string }) {
  const { t, lang } = useI18n()
  const x = t.memo
  const state = memoDueState(returnBy, today)
  if (state === 'none' || !returnBy) return <span className="text-text-secondary">{x.noDate}</span>
  const date = formatCalendarDate(returnBy, lang)
  if (state === 'overdue')
    return (
      <span className="font-semibold text-danger">
        {date} · {x.pastDue}
      </span>
    )
  if (state === 'soon')
    return (
      <span className="font-semibold text-warning">
        {date} · {x.dueSoon}
      </span>
    )
  return <span className="text-foreground">{date}</span>
}

export type MemoDialogKind = 'returned' | 'bought' | 'cancelled' | 'edit'
type DialogMemo = { id: string; itemId: string; sku: string | null; vendor: string; cost: number; returnBy: string | null; notes: string | null }

export function MemoActionDialog({
  kind,
  memo,
  onClose,
  onDone,
}: {
  kind: MemoDialogKind
  memo: DialogMemo
  onClose: () => void
  /** What was done, with what takes it back (patches/0332). */
  onDone: (undo?: MemoUndo) => void
}) {
  const { t } = useI18n()
  const x = t.memo
  const text = useMemoText()
  const [note, setNote] = useState('')
  const [cost, setCost] = useState(memo.cost.toFixed(2))
  const [returnBy, setReturnBy] = useState(memo.returnBy ?? '')
  const [notes, setNotes] = useState(memo.notes ?? '')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const fill = (s: string) => s.replace('{sku}', memo.sku ?? '—').replace('{vendor}', memo.vendor)

  const title = kind === 'returned' ? fill(x.returnTitle) : kind === 'bought' ? fill(x.boughtTitle) : kind === 'cancelled' ? fill(x.cancelTitle) : fill(x.editTitle)
  const help = kind === 'returned' ? x.returnHelp : kind === 'bought' ? x.boughtHelp : kind === 'cancelled' ? x.cancelHelp : null

  function submit() {
    setError(null)
    start(async () => {
      const r =
        kind === 'edit'
          ? await editMemoAction({ memoId: memo.id, itemId: memo.itemId, cost: Number(cost), returnBy, notes })
          : await endMemoAction({ memoId: memo.id, itemId: memo.itemId, kind, note })
      if (!r.ok) setError(text.error(r.error))
      else onDone(r.undo)
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy/40 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-lg" onClick={(e) => e.stopPropagation()}>
        <h2 className="font-semibold text-foreground">{title}</h2>
        {help ? <p className="mt-1 text-sm text-text-secondary">{help}</p> : null}
        {kind === 'bought' ? <p className="mt-2 font-mono text-lg font-bold text-foreground">{formatMoney(memo.cost)}</p> : null}
        <div className="mt-3 space-y-3">
          {kind === 'edit' ? (
            <>
              <label className="block">
                <span className={`block ${LABEL}`}>{x.costLabel}</span>
                <input type="number" min={0.01} step={0.01} value={cost} onChange={(e) => setCost(e.target.value)} className={`${INPUT} mt-1 font-mono`} />
              </label>
              <label className="block">
                <span className={`block ${LABEL}`}>{x.returnByLabel}</span>
                <input type="date" value={returnBy} onChange={(e) => setReturnBy(e.target.value)} className={`${INPUT} mt-1`} />
              </label>
              <label className="block">
                <span className={`block ${LABEL}`}>{x.notesLabel}</span>
                <input value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} className={`${INPUT} mt-1`} />
              </label>
            </>
          ) : (
            <label className="block">
              <span className={`block ${LABEL}`}>{x.noteLabel}</span>
              <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} className={`${INPUT} mt-1`} />
            </label>
          )}
        </div>
        {error ? (
          <p role="alert" className="mt-3 text-sm text-danger">
            {error}
          </p>
        ) : null}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className={OUTLINE_BTN}>
            {x.close}
          </button>
          <button type="button" disabled={pending || (kind === 'edit' && !(Number(cost) > 0))} onClick={submit} className={`${PRIMARY_BTN} h-11`}>
            {pending ? x.saving : kind === 'edit' ? x.save : x.confirm}
          </button>
        </div>
      </div>
    </div>
  )
}

/** The piece page's Memo card: the open memo with its actions, or "Put on memo", and earlier memos. */
export function ItemMemoCard({
  itemId,
  sku,
  costBasis,
  canMark,
  memos,
  vendors,
  today,
}: {
  itemId: string
  sku: string | null
  costBasis: number
  /** In stock, not consigned, not held for an order. */
  canMark: boolean
  memos: ItemMemo[]
  vendors: MemoVendor[]
  today: string
}) {
  const { t, lang } = useI18n()
  const x = t.memo
  const c = x.itemCard
  const text = useMemoText()
  const router = useRouter()
  const open = memos.find((m) => !m.endedAt) ?? null
  const past = memos.filter((m) => m.endedAt)
  const [dialog, setDialog] = useState<MemoDialogKind | null>(null)
  const [done, setDone] = useState<{ undo: MemoUndo; label: string } | null>(null)
  const [marking, setMarking] = useState(false)
  const [vendorId, setVendorId] = useState('')
  const [cost, setCost] = useState(costBasis > 0 ? costBasis.toFixed(2) : '')
  const [returnBy, setReturnBy] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const activeVendors = vendors.filter((v) => v.isActive)

  function mark() {
    setError(null)
    start(async () => {
      const r = await markMemoAction({ vendorId, items: [{ itemId, cost: Number(cost) }], returnBy, notes: '' })
      if (!r.ok) setError(text.error(r.error))
      else if (r.marked === 0 && r.skipped[0]) setError(text.skip(r.skipped[0].why, r.skipped[0].status))
      else {
        setMarking(false)
        router.refresh()
      }
    })
  }

  const ended = (m: ItemMemo) => {
    const k = m.endKind ?? 'cancelled'
    const line = c.ended[k].replace('{bill}', m.billNumber ?? '')
    return m.billId ? (
      <Link href={`/inventory/receiving/${m.billId}`} className="text-blue hover:underline">
        {line}
      </Link>
    ) : (
      line
    )
  }

  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <h2 className="flex items-center gap-2 font-semibold text-foreground">
        <Handshake size={18} weight="bold" className="text-text-secondary" />
        {c.title}
      </h2>
      {done ? (
        <div className="mt-2">
          <UndoBar undo={done.undo} itemId={itemId} label={done.label} onDismiss={() => setDone(null)} />
        </div>
      ) : null}
      {open ? (
        <div className="mt-2 space-y-2 text-sm">
          <p className="font-semibold text-foreground">{c.onMemo.replace('{vendor}', open.vendor)}</p>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
            <dt className={LABEL}>{c.cost}</dt>
            <dd className="font-mono">{formatMoney(open.cost)}</dd>
            <dt className={LABEL}>{c.returnBy}</dt>
            <dd>
              <MemoDueBadge returnBy={open.returnBy} today={today} />
            </dd>
            <dt className={LABEL}>{c.since}</dt>
            <dd>{formatCalendarDate(open.startedAt.slice(0, 10), lang)}</dd>
          </dl>
          {open.notes ? <p className="text-text-secondary">{open.notes}</p> : null}
          {open.startedHow === 'sale_undone' ? <p className="text-text-secondary">{c.backOnMemo}</p> : null}
          {open.startedHow === 'undo' ? <p className="text-text-secondary">{x.undo.backByUndo}</p> : null}
          <div className="flex flex-wrap gap-1 pt-1">
            <button type="button" onClick={() => setDialog('returned')} className={`${OUTLINE_BTN} h-9 px-3`}>
              {x.returnBtn}
            </button>
            <button type="button" onClick={() => setDialog('bought')} className={`${OUTLINE_BTN} h-9 px-3`}>
              {x.boughtBtn}
            </button>
            <button type="button" onClick={() => setDialog('edit')} className={`${OUTLINE_BTN} h-9 px-3`}>
              {x.editBtn}
            </button>
            <button type="button" onClick={() => setDialog('cancelled')} className={`${OUTLINE_BTN} h-9 px-3`}>
              {x.cancelBtn}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-2 space-y-2 text-sm">
          <p className="text-text-secondary">{c.notOnMemo}</p>
          {!canMark ? (
            <p className="text-text-secondary">{c.cannotMark}</p>
          ) : !marking ? (
            <button type="button" onClick={() => setMarking(true)} className={`${OUTLINE_BTN} h-9 px-3`}>
              {c.mark}
            </button>
          ) : activeVendors.length === 0 ? (
            <p className="text-text-secondary">{x.noVendors}</p>
          ) : (
            <div className="space-y-2">
              <label className="block">
                <span className={`block ${LABEL}`}>{x.vendorLabel}</span>
                <select value={vendorId} onChange={(e) => setVendorId(e.target.value)} className={`${INPUT} mt-1`}>
                  <option value="">{x.pickVendor}</option>
                  {activeVendors.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className={`block ${LABEL}`}>{x.costLabel}</span>
                <input type="number" min={0.01} step={0.01} value={cost} onChange={(e) => setCost(e.target.value)} className={`${INPUT} mt-1 font-mono`} />
              </label>
              <label className="block">
                <span className={`block ${LABEL}`}>{x.returnByLabel}</span>
                <input type="date" value={returnBy} onChange={(e) => setReturnBy(e.target.value)} className={`${INPUT} mt-1`} />
              </label>
              {error ? (
                <p role="alert" className="text-danger">
                  {error}
                </p>
              ) : null}
              <div className="flex gap-2">
                <button type="button" onClick={() => setMarking(false)} className={`${OUTLINE_BTN} h-9 px-3`}>
                  {x.close}
                </button>
                <button type="button" disabled={pending || !vendorId || !(Number(cost) > 0)} onClick={mark} className={`${PRIMARY_BTN} h-9`}>
                  {pending ? x.saving : x.markBtn}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {past.length > 0 ? (
        <div className="mt-3 border-t border-border pt-2 text-sm">
          <div className={LABEL}>{c.history}</div>
          <ul className="mt-1 space-y-1">
            {past.map((m, i) => (
              <li key={m.id} className="text-text-secondary">
                {formatCalendarDate((m.endedAt ?? m.startedAt).slice(0, 10), lang)} · {m.vendor} · <span className="font-mono">{formatMoney(m.cost)}</span> · {ended(m)}
                {m.undoneAt ? <span> · {x.undo.undoneTag}</span> : null}
                {/* Only the latest memo, while the piece is on no other memo. */}
                {i === 0 && !open && undoableEnd(m) ? (
                  <span className="ml-2">
                    <UndoButton undo={{ kind: 'end', memoId: m.id }} itemId={itemId} />
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {dialog && open ? (
        <MemoActionDialog
          kind={dialog}
          memo={{ id: open.id, itemId, sku, vendor: open.vendor, cost: open.cost, returnBy: open.returnBy, notes: open.notes }}
          onClose={() => setDialog(null)}
          onDone={(undo) => {
            if (undo) setDone({ undo, label: undoLabel(x, dialog, sku, open.vendor) })
            setDialog(null)
            router.refresh()
          }}
        />
      ) : null}
    </section>
  )
}

type MemoText = ReturnType<typeof useI18n>['t']['memo']

/** "INV-00412 returned to SAM DIAMOND." — what the Undo bar says was done. */
export function undoLabel(x: MemoText, kind: MemoDialogKind, sku: string | null, vendor: string): string {
  const s = x.undo.done[kind]
  return s.replace('{sku}', sku ?? '—').replace('{vendor}', vendor)
}

/** Undo one memo end or change (patches/0332); the database says if it still can. */
export function UndoButton({ undo, itemId, label, onUndone }: { undo: MemoUndo; itemId: string; label?: string; onUndone?: () => void }) {
  const { t } = useI18n()
  const x = t.memo
  const text = useMemoText()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  if (msg?.ok) return <span className="text-sm font-semibold text-success">{msg.text}</span>
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await undoMemoAction({ undo, itemId })
            if (!r.ok) return setMsg({ ok: false, text: text.error(r.error) })
            setMsg({ ok: true, text: x.undo.undone })
            onUndone?.()
            router.refresh()
          })
        }
        className="rounded-md border border-border bg-card px-2 py-0.5 text-sm font-semibold text-blue hover:bg-background disabled:opacity-50"
      >
        {pending ? x.saving : label ?? x.undo.button}
      </button>
      {msg && !msg.ok ? <span className="text-sm text-danger">{msg.text}</span> : null}
    </span>
  )
}

/** "Returned to the vendor. [Undo]" — shown right after an action. */
export function UndoBar({ undo, itemId, label, onDismiss }: { undo: MemoUndo; itemId: string; label: string; onDismiss: () => void }) {
  const { t } = useI18n()
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl border border-info/30 bg-info/5 px-4 py-2 text-sm">
      <span className="text-foreground">{label}</span>
      <UndoButton undo={undo} itemId={itemId} />
      <button type="button" onClick={onDismiss} className="ml-auto text-text-secondary hover:text-foreground">
        {t.memo.close}
      </button>
    </div>
  )
}

/** The return-by reminder (Eddy, 2026-12-19: remind, staff returns it) on the inventory list. */
export function MemoPastDueBanner({ count }: { count: number }) {
  const { t } = useI18n()
  const x = t.memo
  if (count <= 0) return null
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/30 bg-danger/5 px-4 py-3 text-sm">
      <span className="font-semibold text-foreground">{count === 1 ? x.pastDueBannerOne : x.pastDueBanner.replace('{n}', String(count))}</span>
      <Link href="/inventory/memo" className="font-semibold text-blue hover:underline">
        {x.pastDueLink}
      </Link>
    </div>
  )
}
