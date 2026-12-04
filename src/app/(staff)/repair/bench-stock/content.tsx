'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { ArrowUUpLeft, PencilSimple, Plus, Scales, ArrowRight } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { FOCUS, INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { formatMoney, shortDateTime } from '@/lib/format/money'
import { Footer, Modal } from '@/components/pawn/RecordPaymentDialog'
import { MaterialWeighDialog, benchErrorText, fmtGrams } from '@/components/repair/BenchMaterials'
import { parseScaleGrams } from '@/lib/repair/bench-materials'
import { r4 } from '@/lib/repair/billing'
import type { BenchHolding, BenchMaterial } from '@/lib/repair/bench-materials-server'
import type { TechnicianOption } from '@/lib/repair/technicians'
import {
  countAction,
  issueAction,
  resolveUnaccountedAction,
  saveMaterialAction,
  takeBackAction,
} from './actions'
import { useShopTimeZone } from '@/lib/format/shop-time-context'

export type HoldingRow = BenchHolding & { technician_id: string; technician_name: string }

type Resolution = 'found_tech' | 'found_shop' | 'written_off'

/** A shortfall nobody can explain yet (patches/0138). */
export type UnaccountedView = {
  id: string
  material: string
  technician: string
  grams: number
  total_cost: number
  status: 'open' | Resolution
  notes: string | null
  opened_at: string
  resolved_at: string | null
  resolution_notes: string | null
}

export type BenchEventView = {
  id: string
  /** Ledger kinds, plus a shortfall settled with no grams moving. */
  kind: 'issue' | 'use' | 'take_back' | 'count' | 'missing' | 'found' | 'written_off' | 'found_shop'
  material: string
  technician: string
  by: string
  grams_delta: number
  cost_per_gram: number
  cost_delta: number
  /** Left on the bench after it; null for a settled shortfall (no bench move). */
  balance_after: number | null
  ticket_id: string | null
  ticket_number: string | null
  notes: string | null
  created_at: string
}

type Dialog =
  | { kind: 'material'; material: BenchMaterial | null }
  | { kind: 'issue'; techId?: string; materialId?: string }
  | { kind: 'take_back' | 'count'; holding: HoldingRow }
  | { kind: 'weigh'; holding: HoldingRow }
  | { kind: 'resolve'; item: UnaccountedView }

export default function BenchStockContent({
  materials,
  holdings,
  technicians,
  history,
  unaccounted,
  writeOffs,
}: {
  materials: BenchMaterial[]
  holdings: HoldingRow[]
  technicians: TechnicianOption[]
  history: BenchEventView[]
  /** Open shortfalls first, then the recently settled ones. */
  unaccounted: UnaccountedView[]
  /** Material written off: this month (shop calendar) and all time. */
  writeOffs: { month: number; allTime: number }
}) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  const tb = t.repair.bench
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const active = materials.filter((m) => m.is_active)

  // One block per technician who holds anything.
  const byTech = new Map<string, HoldingRow[]>()
  for (const h of holdings) byTech.set(h.technician_id, [...(byTech.get(h.technician_id) ?? []), h])

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground">{tb.title}</h1>
          <p className="mt-1 max-w-3xl text-sm text-text-secondary">{tb.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => setDialog({ kind: 'issue' })}
          disabled={active.length === 0 || technicians.length === 0}
          className={`${PRIMARY_BTN} h-11`}
        >
          <ArrowRight size={16} weight="bold" />
          {tb.issue}
        </button>
      </header>

      {writeOffs.allTime > 0 ? (
        <p className="rounded-xl border border-border bg-card px-4 py-3 text-sm text-foreground">
          <span className="font-bold">{tb.writtenOffTitle}:</span>{' '}
          {tb.writtenOffTotals
            .replace('{month}', formatMoney(writeOffs.month))
            .replace('{all}', formatMoney(writeOffs.allTime))}
        </p>
      ) : null}

      {/* ── Unaccounted: shortfalls being looked into ──────────────────── */}
      {unaccounted.length > 0 ? (
        <section className="rounded-xl border border-warning/50 bg-card">
          <header className="border-b border-border px-4 py-3">
            <h2 className="text-base font-bold text-foreground">{tb.unaccountedTitle}</h2>
            <p className="mt-0.5 text-sm text-text-secondary">{tb.unaccountedBody}</p>
          </header>
          <div className="overflow-x-auto px-4 py-2">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="text-left">
                  <th className={`${LABEL} pb-1`}>{tb.when}</th>
                  <th className={`${LABEL} pb-1`}>{tb.material}</th>
                  <th className={`${LABEL} pb-1`}>{tb.technician}</th>
                  <th className={`${LABEL} pb-1 text-right`}>{tb.grams}</th>
                  <th className={`${LABEL} whitespace-nowrap pb-1 pl-6 text-right`}>{tb.value}</th>
                  <th className={`${LABEL} pb-1 pl-6`}>{tb.status}</th>
                  <th className="pb-1" />
                </tr>
              </thead>
              <tbody>
                {unaccounted.map((u) => (
                  <tr key={u.id} className="border-t border-border align-top">
                    <td className="py-2 text-text-secondary">{shortDateTime(u.opened_at, timeZone)}</td>
                    <td className="py-2 font-semibold text-foreground">
                      {u.material}
                      {u.notes ? <span className="block text-[12.5px] font-normal text-text-secondary">{u.notes}</span> : null}
                    </td>
                    <td className="py-2">{u.technician}</td>
                    <td className="py-2 text-right font-mono">{fmtGrams(u.grams)}</td>
                    <td className="whitespace-nowrap py-2 pl-6 text-right font-mono">{formatMoney(u.total_cost)}</td>
                    <td className="py-2 pl-6">
                      <span className={u.status === 'open' ? 'font-semibold text-warning' : u.status === 'written_off' ? 'text-danger' : 'text-success'}>
                        {tb.statuses[u.status]}
                      </span>
                      {u.resolution_notes ? (
                        <span className="block text-[12.5px] text-text-secondary">{u.resolution_notes}</span>
                      ) : null}
                    </td>
                    <td className="py-2 text-right">
                      {u.status === 'open' ? (
                        <button type="button" onClick={() => setDialog({ kind: 'resolve', item: u })} className={`${OUTLINE_BTN} h-9 px-3`}>
                          {tb.resolve}
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {/* ── On each technician's bench ─────────────────────────────────── */}
      <section className="rounded-xl border border-border bg-card">
        <header className="border-b border-border px-4 py-3">
          <h2 className="text-base font-bold text-foreground">{tb.onBenches}</h2>
        </header>
        {byTech.size === 0 ? (
          <p className="px-4 py-6 text-sm text-text-secondary">{tb.nothingIssued}</p>
        ) : (
          <div className="divide-y divide-border">
            {[...byTech.entries()].map(([techId, rows]) => (
              <div key={techId} className="px-4 py-3">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <span className="font-bold text-foreground">{rows[0].technician_name}</span>
                  <span className="font-mono text-sm text-text-secondary">
                    {tb.value}: {formatMoney(rows.reduce((s, h) => s + h.grams * h.avg_cost_per_gram, 0))}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-sm">
                    <thead>
                      <tr className="text-left">
                        <th className={`${LABEL} pb-1`}>{tb.material}</th>
                        <th className={`${LABEL} pb-1 text-right`}>{tb.grams}</th>
                        <th className={`${LABEL} whitespace-nowrap pb-1 pl-6 text-right`}>{tb.avgCost}</th>
                        <th className={`${LABEL} whitespace-nowrap pb-1 pl-6`}>{tb.openOn}</th>
                        <th className="pb-1" />
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((h) => (
                        <tr key={h.material_id} className="border-t border-border">
                          <td className="py-2 font-semibold text-foreground">{h.name}</td>
                          <td className="py-2 text-right font-mono">{fmtGrams(h.grams)}</td>
                          <td className="whitespace-nowrap py-2 pl-6 text-right font-mono">{formatMoney(h.avg_cost_per_gram)}</td>
                          <td className="py-2 pl-6">
                            {h.open ? (
                              <Link href={`/repair/${h.open.ticket_id}`} className="font-mono text-blue hover:underline">
                                {h.open.ticket_number}
                              </Link>
                            ) : (
                              <span className="text-text-secondary">—</span>
                            )}
                          </td>
                          <td className="py-2">
                            <div className="flex flex-wrap justify-end gap-1.5">
                              {h.open ? (
                                <button type="button" onClick={() => setDialog({ kind: 'weigh', holding: h })} className={`${OUTLINE_BTN} h-9 px-3`}>
                                  <Scales size={14} weight="bold" />
                                  {tb.weigh}
                                </button>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => setDialog({ kind: 'issue', techId: h.technician_id, materialId: h.material_id })}
                                className={`${OUTLINE_BTN} h-9 px-3`}
                              >
                                <Plus size={14} weight="bold" />
                                {tb.issueMore}
                              </button>
                              <button type="button" onClick={() => setDialog({ kind: 'take_back', holding: h })} className={`${OUTLINE_BTN} h-9 px-3`}>
                                <ArrowUUpLeft size={14} weight="bold" />
                                {tb.takeBack}
                              </button>
                              <button
                                type="button"
                                onClick={() => setDialog({ kind: 'count', holding: h })}
                                disabled={!!h.open}
                                title={h.open ? tb.countOpenHint : undefined}
                                className={`${OUTLINE_BTN} h-9 px-3`}
                              >
                                {tb.count}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ── Materials ──────────────────────────────────────────────────── */}
      <section className="rounded-xl border border-border bg-card">
        <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <h2 className="text-base font-bold text-foreground">{tb.materials}</h2>
          <button type="button" onClick={() => setDialog({ kind: 'material', material: null })} className={`${OUTLINE_BTN} h-9 px-3`}>
            <Plus size={14} weight="bold" />
            {tb.addMaterial}
          </button>
        </header>
        {materials.length === 0 ? (
          <p className="px-4 py-6 text-sm text-text-secondary">{tb.noMaterials}</p>
        ) : (
          <ul className="divide-y divide-border">
            {materials.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <span className={m.is_active ? 'font-semibold text-foreground' : 'text-text-secondary line-through'}>
                  {m.name}
                </span>
                <span className="flex items-center gap-3">
                  <span className="font-mono text-text-secondary">
                    {m.last_cost_per_gram == null ? '—' : `${formatMoney(m.last_cost_per_gram)}/g`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setDialog({ kind: 'material', material: m })}
                    aria-label={tb.editMaterial}
                    title={tb.editMaterial}
                    className={`inline-flex h-9 w-9 items-center justify-center rounded-md border border-border bg-card text-foreground hover:bg-background ${FOCUS}`}
                  >
                    <PencilSimple size={14} weight="bold" />
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ── History ────────────────────────────────────────────────────── */}
      <section className="rounded-xl border border-border bg-card">
        <header className="border-b border-border px-4 py-3">
          <h2 className="text-base font-bold text-foreground">{tb.history}</h2>
        </header>
        {history.length === 0 ? (
          <p className="px-4 py-6 text-sm text-text-secondary">{tb.noHistory}</p>
        ) : (
          <div className="overflow-x-auto px-4 py-2">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="text-left">
                  <th className={`${LABEL} pb-1`}>{tb.when}</th>
                  <th className={`${LABEL} pb-1`}>{tb.what}</th>
                  <th className={`${LABEL} pb-1`}>{tb.material}</th>
                  <th className={`${LABEL} pb-1`}>{tb.technician}</th>
                  <th className={`${LABEL} pb-1 text-right`}>{tb.grams}</th>
                  <th className={`${LABEL} pb-1 text-right`}>{tb.cost}</th>
                  <th className={`${LABEL} pb-1 text-right`}>{tb.left}</th>
                </tr>
              </thead>
              <tbody>
                {history.map((e) => (
                  <tr key={e.id} className="border-t border-border align-top">
                    <td className="py-1.5 text-text-secondary">{shortDateTime(e.created_at, timeZone)}</td>
                    <td className="py-1.5">
                      <span className={isWriteOff(e) ? 'font-semibold text-danger' : ''}>{historyLabel(e, tb)}</span>
                      {e.ticket_id && e.ticket_number ? (
                        <>
                          {' '}
                          <Link href={`/repair/${e.ticket_id}`} className="font-mono text-blue hover:underline">
                            {e.ticket_number}
                          </Link>
                        </>
                      ) : null}
                      {e.notes ? <span className="block text-[12.5px] text-text-secondary">{e.notes}</span> : null}
                    </td>
                    <td className="py-1.5">{e.material}</td>
                    <td className="py-1.5">{e.technician}</td>
                    <td className="py-1.5 text-right font-mono">
                      {e.grams_delta > 0 ? '+' : e.grams_delta < 0 ? '−' : ''}
                      {fmtGrams(Math.abs(e.grams_delta))}
                    </td>
                    <td className="py-1.5 text-right font-mono">{formatMoney(Math.abs(e.cost_delta))}</td>
                    <td className="py-1.5 text-right font-mono">{e.balance_after == null ? '—' : fmtGrams(e.balance_after)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {dialog?.kind === 'material' ? (
        <MaterialDialog material={dialog.material} onClose={() => setDialog(null)} />
      ) : dialog?.kind === 'issue' ? (
        <IssueDialog
          materials={active}
          technicians={technicians}
          techId={dialog.techId}
          materialId={dialog.materialId}
          onClose={() => setDialog(null)}
        />
      ) : dialog?.kind === 'take_back' || dialog?.kind === 'count' ? (
        <GramsDialog mode={dialog.kind} holding={dialog.holding} onClose={() => setDialog(null)} />
      ) : dialog?.kind === 'resolve' ? (
        <ResolveDialog item={dialog.item} onClose={() => setDialog(null)} />
      ) : dialog?.kind === 'weigh' && dialog.holding.open ? (
        <MaterialWeighDialog
          title={tb.weighTitle}
          body={tb.weighBody}
          uses={[
            {
              use_id: dialog.holding.open.use_id,
              name: dialog.holding.name,
              start: dialog.holding.grams,
              avg_cost_per_gram: dialog.holding.avg_cost_per_gram,
            },
          ]}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </div>
  )
}

/** Add or edit a material. */
function MaterialDialog({ material, onClose }: { material: BenchMaterial | null; onClose: () => void }) {
  const { t } = useI18n()
  const tb = t.repair.bench
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [name, setName] = useState(material?.name ?? '')
  const [cost, setCost] = useState(material?.last_cost_per_gram?.toString() ?? '')
  const [active, setActive] = useState(material?.is_active ?? true)

  function submit() {
    const fd = new FormData()
    if (material) fd.set('id', material.id)
    fd.set('name', name)
    fd.set('last_cost_per_gram', cost)
    fd.set('is_active', String(active))
    startTransition(async () => {
      try {
        const res = await saveMaterialAction(fd)
        if (res.error) setError(benchErrorText(res.error, t))
        else onClose()
      } catch {
        setError(tb.failed)
      }
    })
  }

  return (
    <Modal title={material ? tb.editMaterial : tb.addMaterial} onClose={onClose}>
      <div className="space-y-3">
        <label className="block space-y-1">
          <span className="text-sm font-semibold text-foreground">{tb.materialName} *</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder={tb.materialNameHint} className={INPUT} />
        </label>
        <label className="block space-y-1">
          <span className="text-sm font-semibold text-foreground">{tb.costPerGram}</span>
          <input value={cost} onChange={(e) => setCost(e.target.value)} inputMode="decimal" className={`${INPUT} font-mono`} />
          <span className="block text-[12.5px] text-text-secondary">{tb.costPerGramHint}</span>
        </label>
        {material ? (
          <label className="flex items-center gap-2 text-sm text-foreground">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-4 w-4" />
            {tb.active}
          </label>
        ) : null}
      </div>
      {error ? <ErrorBox text={error} /> : null}
      <Footer>
        <button type="button" onClick={onClose} className={OUTLINE_BTN}>
          {t.common.cancel}
        </button>
        <button type="button" onClick={submit} disabled={pending || !name.trim()} className={`${PRIMARY_BTN} h-11`}>
          {pending ? t.common.saving : t.common.save}
        </button>
      </Footer>
    </Modal>
  )
}

/** Grams of a material to a technician, at a cost per gram. */
function IssueDialog({
  materials,
  technicians,
  techId,
  materialId,
  onClose,
}: {
  materials: BenchMaterial[]
  technicians: TechnicianOption[]
  techId?: string
  materialId?: string
  onClose: () => void
}) {
  const { t } = useI18n()
  const tb = t.repair.bench
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [tech, setTech] = useState(techId ?? technicians[0]?.id ?? '')
  const [mat, setMat] = useState(materialId ?? materials[0]?.id ?? '')
  const [grams, setGrams] = useState('')
  const [cost, setCost] = useState(() => materials.find((m) => m.id === (materialId ?? materials[0]?.id))?.last_cost_per_gram?.toString() ?? '')
  const [notes, setNotes] = useState('')

  function pickMaterial(id: string) {
    setMat(id)
    const last = materials.find((m) => m.id === id)?.last_cost_per_gram
    if (last != null) setCost(String(last))
  }

  function submit() {
    const fd = new FormData()
    fd.set('technician_id', tech)
    fd.set('material_id', mat)
    fd.set('grams', grams)
    fd.set('cost_per_gram', cost)
    fd.set('notes', notes)
    startTransition(async () => {
      try {
        const res = await issueAction(fd)
        if (res.error) setError(benchErrorText(res.error, t))
        else onClose()
      } catch {
        setError(tb.failed)
      }
    })
  }

  return (
    <Modal title={tb.issueTitle} onClose={onClose}>
      <p className="mb-3 text-sm text-text-secondary">{tb.issueBody}</p>
      <div className="space-y-3">
        <label className="block space-y-1">
          <span className="text-sm font-semibold text-foreground">{tb.technician}</span>
          <select value={tech} onChange={(e) => setTech(e.target.value)} className={INPUT}>
            {technicians.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-1">
          <span className="text-sm font-semibold text-foreground">{tb.material}</span>
          <select value={mat} onChange={(e) => pickMaterial(e.target.value)} className={INPUT}>
            {materials.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <GramsInput label={`${tb.grams} *`} value={grams} onChange={setGrams} />
          <label className="block space-y-1">
            <span className="text-sm font-semibold text-foreground">{tb.costPerGram} *</span>
            <input value={cost} onChange={(e) => setCost(e.target.value)} inputMode="decimal" className={`${INPUT} font-mono`} />
          </label>
        </div>
        <label className="block space-y-1">
          <span className="text-sm font-semibold text-foreground">{tb.notes}</span>
          <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} className={INPUT} />
        </label>
      </div>
      {error ? <ErrorBox text={error} /> : null}
      <Footer>
        <button type="button" onClick={onClose} className={OUTLINE_BTN}>
          {t.common.cancel}
        </button>
        <button type="button" onClick={submit} disabled={pending || !tech || !mat} className={`${PRIMARY_BTN} h-11`}>
          {pending ? t.common.saving : tb.issue}
        </button>
      </Footer>
    </Modal>
  )
}

type Rest = 'keep' | 'unaccounted' | 'loss'

/**
 * Take back grams, or count what the technician has. Short of what they
 * should have, the manager says what happened to the rest — never assumed:
 * the tech keeps it (take back only), nobody knows yet (unaccounted, to look
 * into), or it is gone (a loss now).
 */
function GramsDialog({ mode, holding, onClose }: { mode: 'take_back' | 'count'; holding: HoldingRow; onClose: () => void }) {
  const { t } = useI18n()
  const tb = t.repair.bench
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [grams, setGrams] = useState('')
  const [notes, setNotes] = useState('')
  const [rest, setRest] = useState<Rest | null>(null)
  const typed = parseScaleGrams(grams)
  const diff = typed == null ? null : r4(holding.grams - typed)
  const short = diff != null && diff > 0
  const over = diff != null && diff < 0
  const needsChoice = short && rest == null
  const choices: Rest[] = mode === 'take_back' ? ['keep', 'unaccounted', 'loss'] : ['unaccounted', 'loss']

  function submit() {
    if (needsChoice) {
      setError(tb.errors.shortChoice)
      return
    }
    const fd = new FormData()
    fd.set('technician_id', holding.technician_id)
    fd.set('material_id', holding.material_id)
    fd.set('grams', grams)
    fd.set('notes', notes)
    if (short && rest) fd.set('rest', rest)
    startTransition(async () => {
      try {
        const res = await (mode === 'take_back' ? takeBackAction(fd) : countAction(fd))
        if (res.error) setError(benchErrorText(res.error, t))
        else onClose()
      } catch {
        setError(tb.failed)
      }
    })
  }

  function choiceText(c: Rest, g: number): string {
    const cost = formatMoney(r4(g * holding.avg_cost_per_gram))
    const label = c === 'keep' ? tb.restKeep : c === 'unaccounted' ? tb.restUnaccounted : tb.restLoss
    return label.replace('{grams}', fmtGrams(g)).replace('{cost}', cost).replace('{name}', holding.technician_name)
  }

  return (
    <Modal title={mode === 'take_back' ? tb.takeBackTitle : tb.countTitle} onClose={onClose}>
      <p className="mb-3 text-sm text-text-secondary">
        {(mode === 'take_back' ? tb.takeBackBody : tb.countBody)
          .replaceAll('{name}', holding.technician_name)
          .replaceAll('{material}', holding.name)
          .replaceAll('{grams}', fmtGrams(holding.grams))}
      </p>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <div className="text-sm font-semibold text-foreground">{tb.shouldHave}</div>
            <div className="mt-1 flex h-11 items-center font-mono text-foreground">{fmtGrams(holding.grams)}</div>
          </div>
          <GramsInput label={`${mode === 'take_back' ? tb.gramsBack : tb.gramsOnScale} *`} value={grams} onChange={setGrams} />
        </div>

        {over && mode === 'take_back' ? (
          <p className="rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm font-semibold text-danger">
            {tb.errors.notEnough}
          </p>
        ) : over ? (
          <p className="rounded-md border border-info/30 bg-info/5 px-3 py-2 text-sm font-semibold text-foreground">
            {tb.countOver.replace('{grams}', fmtGrams(-(diff ?? 0)))}
          </p>
        ) : diff === 0 ? (
          <p className="rounded-md border border-success/30 bg-success/5 px-3 py-2 text-sm font-semibold text-foreground">
            {mode === 'take_back' ? tb.allBack : tb.countMatches}
          </p>
        ) : short ? (
          <div className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2.5">
            <p className="text-sm font-bold text-foreground">
              {tb.shortWarning.replace('{grams}', fmtGrams(diff)).replace('{held}', fmtGrams(holding.grams))}
            </p>
            <div className="mt-2 space-y-1.5" role="radiogroup" aria-label={tb.shortWarning}>
              {choices.map((c) => (
                <label key={c} className="flex items-start gap-2 text-sm text-foreground">
                  <input
                    type="radio"
                    name="rest"
                    checked={rest === c}
                    onChange={() => setRest(c)}
                    className="mt-0.5 h-4 w-4"
                  />
                  <span>{choiceText(c, diff)}</span>
                </label>
              ))}
            </div>
          </div>
        ) : null}

        <label className="block space-y-1">
          <span className="text-sm font-semibold text-foreground">{tb.notes}</span>
          <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} className={INPUT} />
        </label>
      </div>
      {error ? <ErrorBox text={error} /> : null}
      <Footer>
        <button type="button" onClick={onClose} className={OUTLINE_BTN}>
          {t.common.cancel}
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={pending || needsChoice || (over && mode === 'take_back') || typed == null}
          className={`${PRIMARY_BTN} h-11`}
        >
          {pending ? t.common.saving : mode === 'take_back' ? tb.takeBack : tb.count}
        </button>
      </Footer>
    </Modal>
  )
}

/** Settle an unaccounted shortfall: found with the tech / in the shop, or written off. */
function ResolveDialog({ item, onClose }: { item: UnaccountedView; onClose: () => void }) {
  const { t } = useI18n()
  const tb = t.repair.bench
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [resolution, setResolution] = useState<Resolution | null>(null)
  const [notes, setNotes] = useState('')
  const options: Resolution[] = ['found_tech', 'found_shop', 'written_off']

  function submit() {
    if (!resolution) return
    const fd = new FormData()
    fd.set('discrepancy_id', item.id)
    fd.set('resolution', resolution)
    fd.set('notes', notes)
    startTransition(async () => {
      try {
        const res = await resolveUnaccountedAction(fd)
        if (res.error) setError(benchErrorText(res.error, t))
        else onClose()
      } catch {
        setError(tb.failed)
      }
    })
  }

  return (
    <Modal title={tb.resolveTitle} onClose={onClose}>
      <p className="mb-3 text-sm text-text-secondary">
        {tb.resolveBody
          .replace('{grams}', fmtGrams(item.grams))
          .replace('{material}', item.material)
          .replace('{name}', item.technician)
          .replace('{cost}', formatMoney(item.total_cost))}
      </p>
      <div className="space-y-1.5" role="radiogroup" aria-label={tb.resolveTitle}>
        {options.map((o) => (
          <label key={o} className="flex items-start gap-2 text-sm text-foreground">
            <input type="radio" name="resolution" checked={resolution === o} onChange={() => setResolution(o)} className="mt-0.5 h-4 w-4" />
            <span>
              {tb.resolutions[o]
                .replace('{name}', item.technician)
                .replace('{grams}', fmtGrams(item.grams))
                .replace('{cost}', formatMoney(item.total_cost))}
            </span>
          </label>
        ))}
      </div>
      <label className="mt-3 block space-y-1">
        <span className="text-sm font-semibold text-foreground">{tb.notes}</span>
        <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} className={INPUT} />
      </label>
      {error ? <ErrorBox text={error} /> : null}
      <Footer>
        <button type="button" onClick={onClose} className={OUTLINE_BTN}>
          {t.common.cancel}
        </button>
        <button type="button" onClick={submit} disabled={pending || !resolution} className={`${PRIMARY_BTN} h-11`}>
          {pending ? t.common.saving : tb.resolve}
        </button>
      </Footer>
    </Modal>
  )
}

function GramsInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-semibold text-foreground">{label}</span>
      <div className="relative">
        <input value={value} onChange={(e) => onChange(e.target.value)} inputMode="decimal" className={`${INPUT} pr-8 font-mono`} />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-text-secondary">g</span>
      </div>
    </label>
  )
}

function ErrorBox({ text }: { text: string }) {
  return (
    <div role="alert" className="mt-3 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
      {text}
    </div>
  )
}

/** A row that is a loss to the shop: a short count / return, or a write-off. */
function isWriteOff(e: BenchEventView): boolean {
  return e.kind === 'written_off' || (e.kind === 'count' && e.grams_delta < 0)
}

function historyLabel(e: BenchEventView, tb: ReturnType<typeof useI18n>['t']['repair']['bench']): string {
  if (e.kind === 'count') return e.grams_delta < 0 ? tb.kinds.written_off : tb.kinds.count
  return tb.kinds[e.kind]
}
