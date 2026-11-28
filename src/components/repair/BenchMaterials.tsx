'use client'

/**
 * Bench materials on screen (patches/0136): the weigh dialog (Stop, Finish,
 * the bench panel, Bench stock), a job's materials, and the technician's
 * own bench. The database computes every stored number; the dialog only
 * previews used = start − end and its cost.
 */

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { Plus, Scales, X } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { FOCUS, INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { formatMoney } from '@/lib/format/money'
import { Footer, Modal } from '@/components/pawn/RecordPaymentDialog'
import { materialsCost, parseScaleGrams, previewUse } from '@/lib/repair/bench-materials'
import {
  markMaterialAction,
  unmarkMaterialAction,
  weighMaterialsAction,
} from '@/app/(staff)/repair/my-jobs/actions'

type T = ReturnType<typeof useI18n>['t']

/** A material marked on a job, as the screens show it. */
export type JobMaterialUse = {
  id: string
  material_id: string
  material_name: string
  technician_id: string
  technician_name: string
  closed_at: string | null
  used_grams: number | null
  total_cost: number | null
}

/** One material on the technician's own bench. */
export type MyBenchHolding = {
  material_id: string
  name: string
  grams: number
  avg_cost_per_gram: number
  open: { use_id: string; ticket_id: string; ticket_number: string } | null
}

/** An open use to weigh: its start is the technician's balance now. */
export type WeighUse = { use_id: string; name: string; start: number; avg_cost_per_gram: number }

export function fmtGrams(g: number): string {
  return `${(Math.round(g * 10000) / 10000).toString()} g`
}

export function benchErrorText(code: string, t: T): string {
  const tb = t.repair.bench
  const [token, detail] = code.split(':')
  switch (token) {
    case 'material_open_elsewhere':
      return tb.errors.openElsewhere.replace('{ticket}', detail || '—')
    case 'material_none_on_bench':
      return tb.errors.noneOnBench
    case 'material_weight_above_start':
      return tb.errors.aboveStart
    case 'material_grams_invalid':
      return tb.errors.gramsInvalid
    case 'material_cost_invalid':
      return tb.errors.costInvalid
    case 'material_not_enough':
      return tb.errors.notEnough
    case 'material_open_on_job':
      return tb.errors.openOnJob
    case 'material_still_on_bench':
      return tb.errors.stillOnBench
    case 'material_name_required':
      return tb.errors.nameRequired
    case 'material_name_taken':
      return tb.errors.nameTaken
    case 'material_weigh_required':
      return tb.errors.weighRequired
    case 'material_short_choice':
      return tb.errors.shortChoice
    case 'material_nothing_missing':
      return tb.errors.nothingMissing
    case 'material_discrepancy_resolved':
    case 'material_discrepancy_not_found':
      return tb.errors.alreadyResolved
    case 'material_use_closed':
    case 'material_use_not_found':
      return tb.errors.useGone
    case 'material_not_found':
    case 'material_tech_not_found':
      return tb.errors.notFound
    case 'ticket_closed':
      return t.repair.myJobs.ticketClosed
    case 'notAuthorized':
      return t.repair.errors.notAuthorized
    default:
      return tb.failed
  }
}

/** The scale reading for each open material, with start / used / cost. */
export function MaterialReadings({
  uses,
  values,
  onChange,
}: {
  uses: WeighUse[]
  values: Record<string, string>
  onChange: (useId: string, v: string) => void
}) {
  const { t } = useI18n()
  const tb = t.repair.bench
  return (
    <div className="space-y-3">
      {uses.map((u) => {
        const end = parseScaleGrams(values[u.use_id])
        const p = previewUse(u.start, end, u.avg_cost_per_gram)
        return (
          <fieldset key={u.use_id} className="rounded-lg border border-border p-3">
            <legend className="px-1 text-sm font-bold text-foreground">{u.name}</legend>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="text-sm font-semibold text-foreground">{tb.start}</div>
                <div className="mt-1 flex h-11 items-center font-mono text-foreground">{fmtGrams(u.start)}</div>
              </div>
              <label className="block space-y-1">
                <span className="text-sm font-semibold text-foreground">{tb.endingWeight} *</span>
                <div className="relative">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={values[u.use_id] ?? ''}
                    onChange={(e) => onChange(u.use_id, e.target.value)}
                    aria-invalid={end == null || p.aboveStart}
                    className={`${INPUT} pr-8 font-mono`}
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-text-secondary">
                    g
                  </span>
                </div>
              </label>
            </div>
            <p className={`mt-1.5 text-[13px] ${p.aboveStart ? 'font-semibold text-danger' : 'text-text-secondary'}`}>
              {p.aboveStart
                ? tb.errors.aboveStart
                : p.used != null
                  ? tb.usedCost
                      .replace('{used}', fmtGrams(p.used))
                      .replace('{cost}', formatMoney(p.cost))
                      .replace('{rate}', formatMoney(u.avg_cost_per_gram))
                  : tb.typeEnding}
            </p>
          </fieldset>
        )
      })}
    </div>
  )
}

/** Every reading typed, none above its start. */
export function readingsValid(uses: WeighUse[], values: Record<string, string>): boolean {
  return uses.every((u) => {
    const end = parseScaleGrams(values[u.use_id])
    return end != null && end <= u.start
  })
}

/** Puts the readings in the form as use_count / use_<n>_id / use_<n>_end. */
export function setReadings(fd: FormData, uses: WeighUse[], values: Record<string, string>): void {
  fd.set('use_count', String(uses.length))
  uses.forEach((u, i) => {
    fd.set(`use_${i}_id`, u.use_id)
    fd.set(`use_${i}_end`, values[u.use_id] ?? '')
  })
}

/**
 * Weigh open materials. With `timeLogId` the timer stops after the weighing
 * (Stop on a job with materials marked); `onDone` runs after it went through.
 */
export function MaterialWeighDialog({
  title,
  body,
  uses,
  timeLogId,
  submitLabel,
  onDone,
  onClose,
}: {
  title: string
  body: string
  uses: WeighUse[]
  timeLogId?: string
  submitLabel?: string
  onDone?: () => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const tb = t.repair.bench
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [values, setValues] = useState<Record<string, string>>({})

  function submit() {
    if (!readingsValid(uses, values)) {
      setError(tb.errors.gramsInvalid)
      return
    }
    setError(null)
    const fd = new FormData()
    setReadings(fd, uses, values)
    if (timeLogId) fd.set('time_log_id', timeLogId)
    startTransition(async () => {
      try {
        const res = await weighMaterialsAction(fd)
        if (res.error) setError(benchErrorText(res.error, t))
        else {
          onClose()
          onDone?.()
        }
      } catch {
        setError(tb.failed)
      }
    })
  }

  return (
    <Modal title={title} onClose={onClose}>
      <p className="mb-3 text-sm text-text-secondary">{body}</p>
      <MaterialReadings uses={uses} values={values} onChange={(id, v) => setValues((s) => ({ ...s, [id]: v }))} />
      {error ? (
        <div role="alert" className="mt-3 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
          {error}
        </div>
      ) : null}
      <Footer>
        <button type="button" onClick={onClose} className={OUTLINE_BTN}>
          {t.common.cancel}
        </button>
        <button type="button" onClick={submit} disabled={pending} className={`${PRIMARY_BTN} h-11`}>
          <Scales size={16} weight="bold" />
          {pending ? t.common.saving : (submitLabel ?? tb.weigh)}
        </button>
      </Footer>
    </Modal>
  )
}

/**
 * A job's bench materials: what is marked (open = weigh on Stop / Finish;
 * weighed = grams used and cost) and "Mark material" from the technician's
 * own bench.
 */
export function JobMaterials({
  ticketId,
  uses,
  bench,
  canMark,
}: {
  ticketId: string
  uses: JobMaterialUse[]
  /** The technician's own bench (empty when looking at someone else's). */
  bench: MyBenchHolding[]
  canMark: boolean
}) {
  const { t } = useI18n()
  const tb = t.repair.bench
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [pick, setPick] = useState('')
  const total = materialsCost(uses)
  const markable = bench.filter((h) => h.grams > 0)

  function mark() {
    if (!pick) return
    setError(null)
    startTransition(async () => {
      try {
        const res = await markMaterialAction(ticketId, pick)
        if (res.error) setError(benchErrorText(res.error, t))
        else setPick('')
      } catch {
        setError(tb.failed)
      }
    })
  }

  function unmark(useId: string) {
    setError(null)
    startTransition(async () => {
      try {
        const res = await unmarkMaterialAction(useId)
        if (res.error) setError(benchErrorText(res.error, t))
      } catch {
        setError(tb.failed)
      }
    })
  }

  if (uses.length === 0 && !(canMark && markable.length > 0)) return null

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <span className={LABEL}>{tb.jobMaterials}</span>
        {uses.some((u) => u.closed_at) ? (
          <span className="font-mono text-sm font-bold text-foreground">
            {tb.materialsCost}: {formatMoney(total)}
          </span>
        ) : null}
      </div>
      {uses.length > 0 ? (
        <ul className="mt-1.5 space-y-1 text-sm">
          {uses.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center justify-between gap-2">
              <span>
                <span className="font-semibold text-foreground">{u.material_name}</span>
                {/* On the ticket (no marking there): who used it. */}
                {!canMark && u.technician_name ? (
                  <span className="text-text-secondary"> · {u.technician_name}</span>
                ) : null}
              </span>
              {u.closed_at ? (
                <span className="font-mono text-text-secondary">
                  {fmtGrams(u.used_grams ?? 0)} · {formatMoney(u.total_cost ?? 0)}
                </span>
              ) : (
                <span className="flex items-center gap-2">
                  <span className="text-[13px] font-semibold text-warning">{tb.weighOnStop}</span>
                  {canMark ? (
                    <button
                      type="button"
                      onClick={() => unmark(u.id)}
                      disabled={pending}
                      title={tb.unmark}
                      aria-label={tb.unmark}
                      className={`inline-flex h-8 w-8 items-center justify-center rounded-md text-text-secondary hover:bg-background hover:text-danger ${FOCUS}`}
                    >
                      <X size={14} weight="bold" />
                    </button>
                  ) : null}
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {canMark && markable.length > 0 ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <select
            value={pick}
            onChange={(e) => setPick(e.target.value)}
            aria-label={tb.markMaterial}
            className={`h-10 min-w-0 flex-1 rounded-md border border-border bg-card px-3 text-sm text-foreground outline-none focus:border-blue ${FOCUS}`}
          >
            <option value="">{tb.pickMaterial}</option>
            {markable.map((h) => (
              <option
                key={h.material_id}
                value={h.material_id}
                disabled={!!h.open && h.open.ticket_id !== ticketId}
              >
                {h.name} · {fmtGrams(h.grams)}
                {h.open && h.open.ticket_id !== ticketId ? ` — ${tb.openOnShort.replace('{ticket}', h.open.ticket_number)}` : ''}
              </option>
            ))}
          </select>
          <button type="button" onClick={mark} disabled={pending || !pick} className={`${OUTLINE_BTN} h-10 px-3`}>
            <Plus size={14} weight="bold" />
            {tb.markMaterial}
          </button>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="mt-1 text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  )
}

/** The technician's own bench: what they hold and where each is open. */
export function MyBenchPanel({ bench }: { bench: MyBenchHolding[] }) {
  const { t } = useI18n()
  const tb = t.repair.bench
  const [weighing, setWeighing] = useState<MyBenchHolding | null>(null)
  if (bench.length === 0) return null
  return (
    <section className="rounded-xl border border-border bg-card px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-bold text-foreground">{tb.myBench}</h2>
        <span className="font-mono text-sm text-text-secondary">
          {tb.value}: {formatMoney(bench.reduce((s, h) => s + h.grams * h.avg_cost_per_gram, 0))}
        </span>
      </div>
      <ul className="mt-2 flex flex-wrap gap-2">
        {bench.map((h) => (
          <li key={h.material_id} className="rounded-lg border border-border bg-background px-3 py-1.5 text-sm">
            <span className="font-semibold text-foreground">{h.name}</span>{' '}
            <span className="font-mono text-foreground">{fmtGrams(h.grams)}</span>
            {h.open ? (
              <span className="ml-2 text-[13px] text-warning">
                {tb.openOnShort.split('{ticket}')[0]}
                <Link href={`/repair/${h.open.ticket_id}`} className="font-mono text-blue hover:underline">
                  {h.open.ticket_number}
                </Link>
                {tb.openOnShort.split('{ticket}')[1] ?? ''}{' '}
                <button type="button" onClick={() => setWeighing(h)} className={`font-bold text-blue hover:underline ${FOCUS}`}>
                  {tb.weigh}
                </button>
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      {weighing?.open ? (
        <MaterialWeighDialog
          title={tb.weighTitle}
          body={tb.weighBody}
          uses={[
            {
              use_id: weighing.open.use_id,
              name: weighing.name,
              start: weighing.grams,
              avg_cost_per_gram: weighing.avg_cost_per_gram,
            },
          ]}
          onClose={() => setWeighing(null)}
        />
      ) : null}
    </section>
  )
}
