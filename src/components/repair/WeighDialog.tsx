'use client'

import { useState, useTransition } from 'react'
import { FlagCheckered, Scales } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { INPUT, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { Footer, Modal } from '@/components/pawn/RecordPaymentDialog'
import { confirmReceiptAction, finishJobAction } from '@/app/(staff)/repair/my-jobs/actions'
import {
  MaterialReadings,
  benchErrorText,
  readingsValid,
  setReadings,
  type WeighUse,
} from '@/components/repair/BenchMaterials'
import { fmtGramsChange, gramsChange, parseGrams, sameKarat } from '@/lib/repair/item-weights'

/**
 * The technician's weigh-in (receive) and ending weight (finish) of a repair
 * ticket's items (rule 35, patches/0132). Shared by My jobs and the ticket
 * page — "Claim & start" there opens the weigh-in when an item is not weighed
 * in yet (Eddy, 2026-12-08: it showed "receipt_required").
 */
export type MyJobItem = {
  id: string
  title: string
  work_needed: string | null
  /** What the clerk wrote at intake. */
  karat: string | null
  weight_grams: number | null
  /** What the tech weighed and read at the bench (patches/0132). */
  received_weight_grams: number | null
  received_karat: string | null
  received_at: string | null
  /** Weight when the work was done. */
  final_weight_grams: number | null
}

export type WeighJob = { id: string; items: MyJobItem[] }

export function WeighDialog({
  mode,
  job,
  materials,
  onClose,
  onDone,
}: {
  mode: 'receive' | 'finish'
  job: WeighJob
  /** Finish: the bench materials open on the job, weighed with it. */
  materials: WeighUse[]
  onClose: () => void
  /** Called after the readings were saved (the dialog closes too). */
  onDone?: () => void
}) {
  const { t } = useI18n()
  const tm = t.repair.myJobs
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [weights, setWeights] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      job.items.map((i) => [
        i.id,
        mode === 'receive'
          ? (i.received_weight_grams ?? i.weight_grams)?.toString() ?? ''
          : (i.final_weight_grams ?? i.received_weight_grams)?.toString() ?? '',
      ]),
    ),
  )
  const [karats, setKarats] = useState<Record<string, string>>(() =>
    Object.fromEntries(job.items.map((i) => [i.id, i.received_karat ?? i.karat ?? ''])),
  )
  const [readings, setReadingValues] = useState<Record<string, string>>({})
  const allValid = job.items.every((i) => parseGrams(weights[i.id]) != null)

  function submit() {
    if (!allValid) {
      setError(tm.weightRequired)
      return
    }
    if (!readingsValid(materials, readings)) {
      setError(t.repair.bench.errors.gramsInvalid)
      return
    }
    setError(null)
    const fd = new FormData()
    fd.set('ticket_id', job.id)
    fd.set('item_count', String(job.items.length))
    job.items.forEach((i, n) => {
      fd.set(`item_${n}_id`, i.id)
      if (mode === 'receive') {
        fd.set(`item_${n}_weight`, weights[i.id] ?? '')
        fd.set(`item_${n}_karat`, karats[i.id] ?? '')
      } else {
        fd.set(`item_${n}_final_weight`, weights[i.id] ?? '')
      }
    })
    setReadings(fd, materials, readings)
    startTransition(async () => {
      try {
        const res = await (mode === 'receive' ? confirmReceiptAction(fd) : finishJobAction(fd))
        if (res.error) setError(jobErrorText(res.error, t))
        else {
          onClose()
          onDone?.()
        }
      } catch {
        setError(tm.failed)
      }
    })
  }

  return (
    <Modal title={mode === 'receive' ? tm.receiveTitle : tm.finishTitle} onClose={onClose}>
      <p className="mb-3 text-sm text-text-secondary">
        {mode === 'receive' ? tm.receiveBody : tm.finishBody}
      </p>
      <div className="space-y-4">
        {job.items.map((i) => {
          const typed = parseGrams(weights[i.id])
          const before = mode === 'receive' ? i.weight_grams : i.received_weight_grams
          const d = gramsChange(before, typed)
          const karatOff = mode === 'receive' && !sameKarat(i.karat, karats[i.id])
          return (
            <fieldset key={i.id} className="rounded-lg border border-border p-3">
              <legend className="px-1 text-sm font-bold text-foreground">{i.title}</legend>
              <div className="text-[13px] text-text-secondary">
                {mode === 'receive'
                  ? `${tm.intake}: ${fmtWeightKarat(i.weight_grams, i.karat)}`
                  : `${tm.received}: ${fmtWeightKarat(i.received_weight_grams, i.received_karat)}`}
              </div>
              <div className="mt-2 grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-sm font-semibold text-foreground">
                    {mode === 'receive' ? tm.weightNow : tm.endingWeight} *
                  </span>
                  <div className="relative">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={weights[i.id] ?? ''}
                      onChange={(e) => setWeights((w) => ({ ...w, [i.id]: e.target.value }))}
                      aria-invalid={typed == null}
                      className={`${INPUT} pr-8 font-mono`}
                    />
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-text-secondary">
                      g
                    </span>
                  </div>
                </label>
                {mode === 'receive' ? (
                  <label className="block space-y-1">
                    <span className="text-sm font-semibold text-foreground">{tm.karat}</span>
                    <input
                      type="text"
                      value={karats[i.id] ?? ''}
                      onChange={(e) => setKarats((k) => ({ ...k, [i.id]: e.target.value }))}
                      maxLength={12}
                      className={`${INPUT} font-mono`}
                    />
                  </label>
                ) : null}
              </div>
              {d != null || karatOff ? (
                <p className="mt-1.5 text-[13px] font-semibold text-warning">
                  {d != null ? `${mode === 'receive' ? tm.differsFromIntake : tm.changed} ${fmtGramsChange(d)}` : ''}
                  {d != null && karatOff ? ' · ' : ''}
                  {karatOff ? tm.karatDiffers : ''}
                </p>
              ) : null}
            </fieldset>
          )
        })}
      </div>
      {materials.length > 0 ? (
        <div className="mt-4">
          <div className="mb-2 text-sm font-bold text-foreground">{t.repair.bench.jobMaterials}</div>
          <MaterialReadings
            uses={materials}
            values={readings}
            onChange={(id, v) => setReadingValues((s) => ({ ...s, [id]: v }))}
          />
        </div>
      ) : null}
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
          {mode === 'receive' ? <Scales size={16} weight="bold" /> : <FlagCheckered size={16} weight="bold" />}
          {pending ? t.common.saving : mode === 'receive' ? tm.confirmReceived : tm.finishSend}
        </button>
      </Footer>
    </Modal>
  )
}

export function jobErrorText(code: string, t: ReturnType<typeof useI18n>['t']): string {
  const tm = t.repair.myJobs
  switch (code) {
    case 'ticket_closed':
      return tm.ticketClosed
    case 'receipt_required':
      return tm.confirmFirst
    case 'repair_at_workshop':
      return t.sendout.errors.repair_at_workshop
    case 'weight_required':
      return tm.weightRequired
    case 'timerAlreadyRunning':
      return t.repair.errors.timerAlreadyRunning
    case 'timerNotFound':
      return t.repair.errors.timerNotFound
    case 'notAuthorized':
      return t.repair.errors.notAuthorized
    case 'illegalTransition':
      return t.repair.errors.illegalTransition
    default:
      return code.startsWith('material_') ? benchErrorText(code, t) : tm.failed
  }
}

export function fmtWeightKarat(grams: number | null, karat: string | null): string {
  return [grams != null ? `${grams} g` : null, karat].filter(Boolean).join(' · ') || '—'
}
