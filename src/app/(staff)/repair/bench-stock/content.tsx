'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { ArrowUUpLeft, PencilSimple, Plus, Scales, ArrowRight } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { formatMoney, shortDateTime } from '@/lib/format/money'
import { Footer, Modal } from '@/components/pawn/RecordPaymentDialog'
import { MaterialWeighDialog, benchErrorText, fmtGrams } from '@/components/repair/BenchMaterials'
import { parseScaleGrams } from '@/lib/repair/bench-materials'
import { r4 } from '@/lib/repair/billing'
import type { BenchHolding, BenchMaterial } from '@/lib/repair/bench-materials-server'
import type { TechnicianOption } from '@/lib/repair/technicians'
import { countAction, issueAction, saveMaterialAction, takeBackAction } from './actions'

export type HoldingRow = BenchHolding & { technician_id: string; technician_name: string }

export type BenchEventView = {
  id: string
  kind: 'issue' | 'use' | 'take_back' | 'count'
  material: string
  technician: string
  by: string
  grams_delta: number
  cost_per_gram: number
  cost_delta: number
  balance_after: number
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

export default function BenchStockContent({
  materials,
  holdings,
  technicians,
  history,
}: {
  materials: BenchMaterial[]
  holdings: HoldingRow[]
  technicians: TechnicianOption[]
  history: BenchEventView[]
}) {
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
                        <th className={`${LABEL} pb-1 text-right`}>{tb.avgCost}</th>
                        <th className={`${LABEL} pb-1`}>{tb.openOn}</th>
                        <th className="pb-1" />
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((h) => (
                        <tr key={h.material_id} className="border-t border-border">
                          <td className="py-2 font-semibold text-foreground">{h.name}</td>
                          <td className="py-2 text-right font-mono">{fmtGrams(h.grams)}</td>
                          <td className="py-2 text-right font-mono">{formatMoney(h.avg_cost_per_gram)}</td>
                          <td className="py-2">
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
                    className={`${OUTLINE_BTN} h-9 w-9 px-0`}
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
                    <td className="py-1.5 text-text-secondary">{shortDateTime(e.created_at)}</td>
                    <td className="py-1.5">
                      {tb.kinds[e.kind]}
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
                    <td className="py-1.5 text-right font-mono">{fmtGrams(e.balance_after)}</td>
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

/** Take back grams, or count what the technician has. */
function GramsDialog({ mode, holding, onClose }: { mode: 'take_back' | 'count'; holding: HoldingRow; onClose: () => void }) {
  const { t } = useI18n()
  const tb = t.repair.bench
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [grams, setGrams] = useState('')
  const [notes, setNotes] = useState('')
  // Take back short of what the tech holds: does the tech keep the rest, or
  // is it missing? Nothing is assumed.
  const [rest, setRest] = useState<'keep' | 'missing' | null>(null)
  const typed = parseScaleGrams(grams)
  const diff = typed == null ? null : r4(holding.grams - typed)
  const short = diff != null && diff > 0
  const over = diff != null && diff < 0
  const needsChoice = mode === 'take_back' && short && rest == null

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
    if (mode === 'take_back' && short && rest) fd.set('rest', rest)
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
        ) : short && mode === 'count' ? (
          <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm font-semibold text-foreground">
            {tb.countShort
              .replace('{grams}', fmtGrams(diff))
              .replace('{cost}', formatMoney(r4(diff * holding.avg_cost_per_gram)))}
          </p>
        ) : short ? (
          <div className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2.5">
            <p className="text-sm font-bold text-foreground">
              {tb.shortWarning.replace('{grams}', fmtGrams(diff)).replace('{held}', fmtGrams(holding.grams))}
            </p>
            <div className="mt-2 space-y-1.5" role="radiogroup" aria-label={tb.shortWarning}>
              <label className="flex items-start gap-2 text-sm text-foreground">
                <input
                  type="radio"
                  name="rest"
                  checked={rest === 'keep'}
                  onChange={() => setRest('keep')}
                  className="mt-0.5 h-4 w-4"
                />
                <span>{tb.restKeep.replace('{grams}', fmtGrams(diff))}</span>
              </label>
              <label className="flex items-start gap-2 text-sm text-foreground">
                <input
                  type="radio"
                  name="rest"
                  checked={rest === 'missing'}
                  onChange={() => setRest('missing')}
                  className="mt-0.5 h-4 w-4"
                />
                <span>
                  {tb.restMissing
                    .replace('{grams}', fmtGrams(diff))
                    .replace('{cost}', formatMoney(r4(diff * holding.avg_cost_per_gram)))}
                </span>
              </label>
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
        <button type="button" onClick={submit} disabled={pending || needsChoice || (over && mode === 'take_back') || typed == null} className={`${PRIMARY_BTN} h-11`}>
          {pending ? t.common.saving : mode === 'take_back' ? tb.takeBack : tb.count}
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
