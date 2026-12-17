'use client'

/**
 * /inventory/floor-plan (patches/0304). View: the drawing with how many
 * pieces each tray holds; click a tray for its pieces. Edit (permission
 * 'inventory.floor_plan'): add / move / resize / turn / duplicate / remove
 * cases, their trays, the room — saved as ONE drawing by floor_plan_save,
 * refused when someone else saved since the page was opened.
 */

import { useEffect, useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  ArrowDown,
  ArrowUp,
  ArrowsClockwise,
  Copy,
  MapTrifold,
  PencilSimple,
  Plus,
  Trash,
} from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import type { Dictionary } from '@/lib/i18n/en'
import { formatMoney } from '@/lib/format/money'
import { locationLabel } from '@/lib/inventory/labels'
import {
  DEFAULT_LOCATION,
  DEFAULT_SIZE,
  FIXTURE_KINDS,
  NO_PLACE_KINDS,
  PLACE_LOCATIONS,
  codeKey,
  nextFixtureCode,
  nextTrayCodes,
  snapHalf,
  type FixtureKind,
  type InventoryLocation,
  type PlanInput,
} from '@/lib/floor-plan/model'
import type { FloorPlan } from '@/lib/floor-plan/server'
import type { TrayPiece } from '@/lib/floor-plan/server'
import { FloorDrawing, type DrawFixture } from '@/components/floor-plan/FloorDrawing'
import { saveFloorPlanAction, trayPiecesAction, type SaveFloorPlanResult } from './actions'

type DraftTray = { key: string; id: string | null; code: string; holds: string; pieces: number | null }
type DraftFixture = {
  key: string
  id: string | null
  kind: FixtureKind
  code: string
  name: string
  location: InventoryLocation | null
  x_ft: number
  y_ft: number
  width_ft: number
  depth_ft: number
  trays_per_row: number
  trays: DraftTray[]
}
type Draft = { name: string; width_ft: number; depth_ft: number; fixtures: DraftFixture[] }

let keySeq = 0
const newKey = () => `new-${++keySeq}`

function fill(s: string, vars: Record<string, string | number>): string {
  return Object.entries(vars).reduce((acc, [k, v]) => acc.split(`{${k}}`).join(String(v)), s)
}

function draftOf(plan: FloorPlan | null, defaultName: string): Draft {
  if (!plan) return { name: defaultName, width_ft: 30, depth_ft: 20, fixtures: [] }
  return {
    name: plan.name,
    width_ft: plan.width_ft,
    depth_ft: plan.depth_ft,
    fixtures: plan.fixtures.map((f) => ({
      key: f.id,
      id: f.id,
      kind: f.kind,
      code: f.code,
      name: f.name ?? '',
      location: f.location,
      x_ft: f.x_ft,
      y_ft: f.y_ft,
      width_ft: f.width_ft,
      depth_ft: f.depth_ft,
      trays_per_row: f.trays_per_row,
      trays: f.trays.map((t) => ({ key: t.id, id: t.id, code: t.code, holds: t.holds ?? '', pieces: t.pieces })),
    })),
  }
}

function planInputOf(d: Draft): PlanInput {
  return {
    name: d.name,
    width_ft: d.width_ft,
    depth_ft: d.depth_ft,
    fixtures: d.fixtures.map((f) => ({
      id: f.id,
      kind: f.kind,
      code: f.code,
      name: f.name,
      location: NO_PLACE_KINDS.includes(f.kind) ? null : f.location,
      x_ft: f.x_ft,
      y_ft: f.y_ft,
      width_ft: f.width_ft,
      depth_ft: f.depth_ft,
      trays_per_row: f.trays_per_row,
      trays: f.trays.map((t) => ({ id: t.id, code: t.code, holds: t.holds })),
    })),
  }
}

function openedTray(d: Draft, code: string | null): { fixture: string; tray: string } | null {
  if (!code) return null
  for (const f of d.fixtures) {
    const tr = f.trays.find((x) => codeKey(x.code) === codeKey(code))
    if (tr) return { fixture: f.key, tray: tr.key }
  }
  return null
}

function errorText(t: Dictionary, r: Extract<SaveFloorPlanResult, { ok: false }>): string {
  const e = t.floorPlan.errors
  if (r.error === 'not_signed_in') return e.failed
  return fill(e[r.error] ?? e.failed, { code: r.code ?? '', n: r.pieces ?? 0 })
}

export default function FloorPlanContent({
  plan,
  chainHq,
  canEdit,
  openTray,
}: {
  plan: FloorPlan | null
  chainHq: boolean
  canEdit: boolean
  openTray: string | null
}) {
  const { t } = useI18n()
  const fp = t.floorPlan
  const router = useRouter()

  const initial = useMemo(() => draftOf(plan, fp.title), [plan, fp.title])
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<Draft>(initial)
  const [error, setError] = useState<string | null>(null)
  const [stale, setStale] = useState(false)
  const [saving, startSave] = useTransition()

  // Opened from an item page: ?tray=<code> selects that tray.
  const [opened] = useState(() => openedTray(initial, openTray))
  const [selectedKey, setSelectedKey] = useState<string | null>(opened?.fixture ?? null)
  const [selectedTrayKey, setSelectedTrayKey] = useState<string | null>(opened?.tray ?? null)

  const dirty = editing && JSON.stringify(planInputOf(draft)) !== JSON.stringify(planInputOf(initial))
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const shown = editing ? draft : initial
  const selected = shown.fixtures.find((f) => f.key === selectedKey) ?? null

  const drawFixtures: DrawFixture[] = shown.fixtures.map((f) => ({
    key: f.key,
    kind: f.kind,
    code: f.code,
    name: f.name || null,
    x_ft: f.x_ft,
    y_ft: f.y_ft,
    width_ft: f.width_ft,
    depth_ft: f.depth_ft,
    trays_per_row: f.trays_per_row,
    holdsPieces: !NO_PLACE_KINDS.includes(f.kind),
    trays: f.trays.map((tr) => ({ key: tr.key, code: tr.code, pieces: editing ? null : tr.pieces })),
  }))

  // ── Editing helpers ────────────────────────────────────────────────────
  const allTrayCodes = () => draft.fixtures.flatMap((f) => f.trays.map((tr) => tr.code))
  const updateFixture = (key: string, patch: Partial<DraftFixture>) =>
    setDraft((d) => ({ ...d, fixtures: d.fixtures.map((f) => (f.key === key ? { ...f, ...patch } : f)) }))

  function startEdit() {
    setDraft(initial)
    setError(null)
    setSelectedTrayKey(null)
    setEditing(true)
  }

  function cancelEdit() {
    if (dirty && !window.confirm(fp.unsavedLeave)) return
    setDraft(initial)
    setError(null)
    setEditing(false)
  }

  function addFixture(kind: FixtureKind) {
    const [w0, d0] = DEFAULT_SIZE[kind]
    const w = Math.min(w0, draft.width_ft)
    const d = Math.min(d0, draft.depth_ft)
    const code = nextFixtureCode(kind, draft.fixtures.map((f) => f.code))
    const trays =
      kind === 'showcase' || kind === 'wall_case'
        ? nextTrayCodes(code, 4, allTrayCodes()).map((c) => ({ key: newKey(), id: null, code: c, holds: '', pieces: null }))
        : []
    const f: DraftFixture = {
      key: newKey(),
      id: null,
      kind,
      code,
      name: '',
      location: DEFAULT_LOCATION[kind],
      x_ft: snapHalf((draft.width_ft - w) / 2),
      y_ft: snapHalf((draft.depth_ft - d) / 2),
      width_ft: w,
      depth_ft: d,
      trays_per_row: 4,
      trays,
    }
    setDraft((dr) => ({ ...dr, fixtures: [...dr.fixtures, f] }))
    setSelectedKey(f.key)
  }

  function rotate(f: DraftFixture) {
    updateFixture(f.key, {
      width_ft: f.depth_ft,
      depth_ft: f.width_ft,
      x_ft: Math.max(0, Math.min(f.x_ft, draft.width_ft - f.depth_ft)),
      y_ft: Math.max(0, Math.min(f.y_ft, draft.depth_ft - f.width_ft)),
    })
  }

  function duplicate(f: DraftFixture) {
    const code = nextFixtureCode(f.kind, draft.fixtures.map((x) => x.code))
    const codes = nextTrayCodes(code, f.trays.length, allTrayCodes())
    const copy: DraftFixture = {
      ...f,
      key: newKey(),
      id: null,
      code,
      x_ft: Math.min(f.x_ft + 1, Math.max(0, draft.width_ft - f.width_ft)),
      y_ft: Math.min(f.y_ft + 1, Math.max(0, draft.depth_ft - f.depth_ft)),
      trays: f.trays.map((tr, i) => ({ key: newKey(), id: null, code: codes[i], holds: tr.holds, pieces: null })),
    }
    setDraft((d) => ({ ...d, fixtures: [...d.fixtures, copy] }))
    setSelectedKey(copy.key)
  }

  function removeFixture(f: DraftFixture) {
    setDraft((d) => ({ ...d, fixtures: d.fixtures.filter((x) => x.key !== f.key) }))
    setSelectedKey(null)
  }

  function addTrays(f: DraftFixture, n: number) {
    const codes = nextTrayCodes(f.code, n, allTrayCodes())
    updateFixture(f.key, {
      trays: [...f.trays, ...codes.map((c) => ({ key: newKey(), id: null, code: c, holds: '', pieces: null }))],
    })
  }

  function moveTray(f: DraftFixture, i: number, dir: -1 | 1) {
    const j = i + dir
    if (j < 0 || j >= f.trays.length) return
    const trays = [...f.trays]
    ;[trays[i], trays[j]] = [trays[j], trays[i]]
    updateFixture(f.key, { trays })
  }

  function save() {
    setError(null)
    startSave(async () => {
      const r = await saveFloorPlanAction({ expectVersion: plan?.version ?? 0, plan: planInputOf(draft) })
      if (!r.ok) {
        setError(errorText(t, r))
        setStale(r.error === 'changed')
        return
      }
      setEditing(false)
      router.refresh()
    })
  }

  const fixtureLabel = (f: DrawFixture) =>
    `${fp.kinds[f.kind]} ${f.code}${f.name ? ` · ${f.name}` : ''}`
  const trayLabel = (f: DrawFixture, tr: { code: string; pieces: number | null }) =>
    tr.pieces === null
      ? tr.code
      : `${tr.code}: ${tr.pieces === 1 ? fp.tray.onePiece : fill(fp.tray.pieces, { n: tr.pieces })}`

  // ── Screens ────────────────────────────────────────────────────────────
  const header = (
    <div className="flex flex-wrap items-center gap-3">
      <MapTrifold size={28} weight="regular" className="text-gold" />
      <div className="min-w-0 flex-1">
        <h1 className="font-display text-2xl font-bold text-foreground">{fp.title}</h1>
        <p className="text-sm text-muted">{fp.subtitle}</p>
      </div>
      {canEdit && !chainHq && (plan || editing) ? (
        editing ? (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={cancelEdit}
              disabled={saving}
              className="min-h-11 rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground hover:bg-background disabled:opacity-60"
            >
              {fp.cancel}
            </button>
            <button
              type="button"
              onClick={save}
              disabled={saving || !dirty}
              className="min-h-11 rounded-xl bg-gold px-5 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:translate-y-0 disabled:opacity-60 disabled:shadow-none"
            >
              {saving ? fp.saving : fp.save}
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={startEdit}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground hover:bg-background"
          >
            <PencilSimple size={16} /> {fp.edit}
          </button>
        )
      ) : null}
    </div>
  )

  if (chainHq) {
    return (
      <div className="space-y-6">
        {header}
        <p className="rounded-xl border border-border bg-card p-5 text-sm text-text-secondary">{fp.chainHq}</p>
      </div>
    )
  }

  if (!plan && !editing) {
    return (
      <div className="space-y-6">
        {header}
        <div className="rounded-xl border border-border bg-card p-8 text-center">
          <p className="font-semibold text-foreground">{fp.empty}</p>
          <p className="mx-auto mt-1 max-w-xl text-sm text-text-secondary">{canEdit ? fp.emptyHelp : fp.emptyNoEdit}</p>
          {canEdit ? (
            <button
              type="button"
              onClick={startEdit}
              className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-gold px-5 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg"
            >
              <Plus size={16} weight="bold" /> {fp.draw}
            </button>
          ) : null}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {header}

      {error ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-danger/40 bg-danger/5 px-4 py-3 text-sm text-danger">
          <span className="flex-1">{error}</span>
          {stale ? (
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-lg border border-danger/40 px-3 py-1 font-semibold"
            >
              {fp.reload}
            </button>
          ) : null}
        </div>
      ) : null}

      {editing ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card px-4 py-3">
          <span className="text-sm font-semibold text-foreground">{fp.add}:</span>
          {FIXTURE_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => addFixture(k)}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border px-3 text-sm text-foreground hover:bg-background"
            >
              <Plus size={14} /> {fp.kinds[k]}
            </button>
          ))}
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section className="rounded-xl border border-border bg-card p-3">
          <div className="mb-2 flex items-baseline justify-between px-1 text-sm">
            <span className="font-semibold text-foreground">{shown.name}</span>
            <span className="text-muted">{fill(fp.feet, { w: shown.width_ft, d: shown.depth_ft })}</span>
          </div>
          <FloorDrawing
            width={shown.width_ft}
            depth={shown.depth_ft}
            fixtures={drawFixtures}
            editing={editing}
            selectedKey={selectedKey}
            selectedTrayKey={editing ? null : selectedTrayKey}
            onSelect={(k) => {
              setSelectedKey(k)
              setSelectedTrayKey(null)
            }}
            onSelectTray={(fk, tk) => {
              setSelectedKey(fk)
              setSelectedTrayKey(tk)
            }}
            onChange={(key, box) => updateFixture(key, box)}
            labels={{ fixture: fixtureLabel, tray: trayLabel }}
          />
        </section>

        <aside className="space-y-4">
          {editing ? (
            <>
              <RoomPanel draft={draft} setDraft={setDraft} />
              {selected ? (
                <FixtureEditor
                  f={selected}
                  onChange={(patch) => updateFixture(selected.key, patch)}
                  onRotate={() => rotate(selected)}
                  onDuplicate={() => duplicate(selected)}
                  onRemove={() => removeFixture(selected)}
                  onAddTrays={(n) => addTrays(selected as DraftFixture, n)}
                  onMoveTray={(i, dir) => moveTray(selected as DraftFixture, i, dir)}
                />
              ) : (
                <p className="rounded-xl border border-border bg-card p-4 text-sm text-text-secondary">{fp.fixture.pickOneEdit}</p>
              )}
            </>
          ) : selected ? (
            <FixtureView
              f={selected}
              selectedTrayKey={selectedTrayKey}
              onSelectTray={(k) => setSelectedTrayKey(k)}
            />
          ) : (
            <p className="rounded-xl border border-border bg-card p-4 text-sm text-text-secondary">{fp.fixture.pickOne}</p>
          )}
        </aside>
      </div>
    </div>
  )
}

// ── View: a case, its trays, the pieces of one tray ──────────────────────

function FixtureView({
  f,
  selectedTrayKey,
  onSelectTray,
}: {
  f: DraftFixture
  selectedTrayKey: string | null
  onSelectTray: (key: string) => void
}) {
  const { t } = useI18n()
  const fp = t.floorPlan
  const tray = f.trays.find((x) => x.key === selectedTrayKey) ?? null
  const total = f.trays.reduce((n, x) => n + (x.pieces ?? 0), 0)

  return (
    <section className="rounded-xl border border-border bg-card">
      <div className="border-b border-border px-4 py-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">{fp.kinds[f.kind]}</p>
        <h2 className="text-lg font-semibold text-foreground">
          <span className="font-mono">{f.code}</span>
          {f.name ? ` · ${f.name}` : ''}
        </h2>
        <p className="text-sm text-text-secondary">
          {f.location ? locationLabel(f.location, t) : fp.fixture.noLocation}
          {f.trays.length > 0 ? ` · ${total === 1 ? fp.tray.onePiece : fill(fp.tray.pieces, { n: total })}` : ''}
        </p>
      </div>
      {NO_PLACE_KINDS.includes(f.kind) ? (
        <p className="px-4 py-3 text-sm text-text-secondary">{fp.fixture.noPieces}</p>
      ) : f.trays.length === 0 ? (
        <p className="px-4 py-3 text-sm text-text-secondary">{fp.tray.none}</p>
      ) : (
        <ul className="divide-y divide-border">
          {f.trays.map((tr) => (
            <li key={tr.key}>
              <button
                type="button"
                onClick={() => onSelectTray(tr.key)}
                aria-pressed={tr.key === selectedTrayKey}
                className={`flex w-full items-center gap-3 px-4 py-2 text-left text-sm hover:bg-background ${
                  tr.key === selectedTrayKey ? 'bg-gold/10' : ''
                }`}
              >
                <span className="font-mono font-semibold text-foreground">{tr.code}</span>
                <span className="min-w-0 flex-1 truncate text-text-secondary">{tr.holds}</span>
                <span className="font-mono text-foreground">{tr.pieces ?? 0}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {tray && f.location ? <TrayPieces key={tray.key} trayId={tray.id} code={tray.code} location={f.location} /> : null}
    </section>
  )
}

function TrayPieces({ trayId, code, location }: { trayId: string | null; code: string; location: InventoryLocation }) {
  const { t } = useI18n()
  const fp = t.floorPlan
  const [state, setState] = useState<'loading' | 'failed' | TrayPiece[]>('loading')

  useEffect(() => {
    if (!trayId) return
    let live = true
    trayPiecesAction(trayId).then((r) => {
      if (live) setState(r.ok ? r.pieces : 'failed')
    })
    return () => {
      live = false
    }
  }, [trayId])

  return (
    <div className="border-t border-border px-4 py-3">
      <h3 className="text-sm font-semibold text-foreground">{fill(fp.tray.openList, { code })}</h3>
      <p className="mt-0.5 text-xs text-muted">{fill(fp.tray.howTo, { location: locationLabel(location, t), code })}</p>
      {state === 'loading' ? (
        <p className="mt-2 text-sm text-muted">{fp.tray.loading}</p>
      ) : state === 'failed' ? (
        <p className="mt-2 text-sm text-danger">{fp.tray.loadFailed}</p>
      ) : state.length === 0 ? (
        <p className="mt-2 text-sm text-text-secondary">{fp.tray.noPiecesIn}</p>
      ) : (
        <>
          <ul className="mt-2 max-h-96 divide-y divide-border overflow-y-auto">
            {state.map((p) => (
              <li key={p.id}>
                <Link href={`/inventory/${p.id}`} className="flex items-baseline gap-2 py-1.5 text-sm hover:text-blue">
                  <span className="font-mono text-xs text-muted">{p.sku}</span>
                  <span className="min-w-0 flex-1 truncate text-foreground">{p.description}</span>
                  <span className="font-mono text-foreground">{p.listPrice === null ? '' : formatMoney(p.listPrice)}</span>
                </Link>
              </li>
            ))}
          </ul>
          {state.length >= 500 ? <p className="mt-1 text-xs text-muted">{fill(fp.tray.showing, { n: 500 })}</p> : null}
        </>
      )}
    </div>
  )
}

// ── Edit: the room and one case ──────────────────────────────────────────

const inputClass =
  'block min-h-10 w-full rounded-md border border-border bg-card px-3 py-1.5 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10'
const labelClass = 'block text-xs font-semibold text-text-secondary'

function NumberBox({
  label,
  value,
  onChange,
  min,
  max,
  step = 0.5,
}: {
  label: string
  value: number
  onChange: (n: number) => void
  min: number
  max: number
  step?: number
}) {
  // What is being typed; null = show the value (a half-typed "1." stays).
  const [text, setText] = useState<string | null>(null)
  return (
    <label className="block space-y-1">
      <span className={labelClass}>{label}</span>
      <input
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        value={text ?? String(value)}
        onChange={(e) => {
          setText(e.target.value)
          const n = Number(e.target.value)
          if (e.target.value !== '' && Number.isFinite(n)) onChange(Math.min(max, Math.max(min, step === 1 ? Math.round(n) : snapHalf(n))))
        }}
        onBlur={() => setText(null)}
        className={`${inputClass} font-mono`}
      />
    </label>
  )
}

function RoomPanel({ draft, setDraft }: { draft: Draft; setDraft: React.Dispatch<React.SetStateAction<Draft>> }) {
  const { t } = useI18n()
  const fp = t.floorPlan
  // The room never shrinks under a case: its smallest size is what the cases need.
  const needW = Math.max(5, ...draft.fixtures.map((f) => f.x_ft + f.width_ft))
  const needD = Math.max(5, ...draft.fixtures.map((f) => f.y_ft + f.depth_ft))
  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4">
      <h2 className="text-sm font-semibold text-foreground">{fp.room}</h2>
      <label className="block space-y-1">
        <span className={labelClass}>{fp.roomName}</span>
        <input
          value={draft.name}
          maxLength={80}
          onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
          className={inputClass}
        />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <NumberBox label={fp.width} value={draft.width_ft} min={needW} max={200} onChange={(n) => setDraft((d) => ({ ...d, width_ft: n }))} />
        <NumberBox label={fp.depth} value={draft.depth_ft} min={needD} max={200} onChange={(n) => setDraft((d) => ({ ...d, depth_ft: n }))} />
      </div>
    </section>
  )
}

function FixtureEditor({
  f,
  onChange,
  onRotate,
  onDuplicate,
  onRemove,
  onAddTrays,
  onMoveTray,
}: {
  f: DraftFixture
  onChange: (patch: Partial<DraftFixture>) => void
  onRotate: () => void
  onDuplicate: () => void
  onRemove: () => void
  onAddTrays: (n: number) => void
  onMoveTray: (i: number, dir: -1 | 1) => void
}) {
  const { t } = useI18n()
  const fp = t.floorPlan
  const noPlace = NO_PLACE_KINDS.includes(f.kind)

  const setTray = (i: number, patch: Partial<DraftTray>) =>
    onChange({ trays: f.trays.map((tr, j) => (j === i ? { ...tr, ...patch } : tr)) })

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4">
      <div className="grid grid-cols-2 gap-3">
        <label className="block space-y-1">
          <span className={labelClass}>{fp.fixture.kind}</span>
          <select
            value={f.kind}
            onChange={(e) => {
              const kind = e.target.value as FixtureKind
              onChange({
                kind,
                location: NO_PLACE_KINDS.includes(kind) ? null : f.location ?? DEFAULT_LOCATION[kind] ?? 'case',
              })
            }}
            className={inputClass}
          >
            {FIXTURE_KINDS.map((k) => (
              <option key={k} value={k} disabled={NO_PLACE_KINDS.includes(k) && f.trays.length > 0}>
                {fp.kinds[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-1">
          <span className={labelClass}>{fp.fixture.code}</span>
          <input value={f.code} maxLength={20} onChange={(e) => onChange({ code: e.target.value })} className={`${inputClass} font-mono`} />
        </label>
      </div>
      <label className="block space-y-1">
        <span className={labelClass}>{fp.fixture.name}</span>
        <input value={f.name} maxLength={80} onChange={(e) => onChange({ name: e.target.value })} className={inputClass} />
      </label>
      {noPlace ? (
        <p className="text-xs text-muted">{fp.fixture.noPieces}</p>
      ) : (
        <label className="block space-y-1">
          <span className={labelClass}>{fp.fixture.location}</span>
          <select
            value={f.location ?? ''}
            onChange={(e) => onChange({ location: (e.target.value || null) as InventoryLocation | null })}
            className={inputClass}
          >
            <option value="" disabled={f.trays.length > 0}>{fp.fixture.noLocation}</option>
            {PLACE_LOCATIONS.map((l) => (
              <option key={l} value={l}>
                {locationLabel(l, t)}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="grid grid-cols-3 gap-3">
        <NumberBox label={fp.width} value={f.width_ft} min={0.5} max={200} onChange={(n) => onChange({ width_ft: n })} />
        <NumberBox label={fp.depth} value={f.depth_ft} min={0.5} max={200} onChange={(n) => onChange({ depth_ft: n })} />
        {noPlace ? null : (
          <NumberBox label={fp.fixture.traysPerRow} value={f.trays_per_row} min={1} max={20} step={1} onChange={(n) => onChange({ trays_per_row: n })} />
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <SmallButton onClick={onRotate} icon={<ArrowsClockwise size={14} />} label={fp.fixture.rotate} />
        <SmallButton onClick={onDuplicate} icon={<Copy size={14} />} label={fp.fixture.duplicate} />
        <SmallButton onClick={onRemove} icon={<Trash size={14} />} label={fp.fixture.remove} danger />
      </div>

      {noPlace || !f.location ? null : (
        <div className="space-y-2 border-t border-border pt-3">
          <h3 className="text-sm font-semibold text-foreground">{fp.tray.trays}</h3>
          {f.trays.length === 0 ? <p className="text-xs text-muted">{fp.tray.none}</p> : null}
          <ul className="space-y-2">
            {f.trays.map((tr, i) => (
              <li key={tr.key} className="flex items-center gap-1.5">
                <input
                  aria-label={fp.tray.code}
                  value={tr.code}
                  maxLength={60}
                  onChange={(e) => setTray(i, { code: e.target.value })}
                  className={`${inputClass} w-24 shrink-0 font-mono`}
                />
                <input
                  aria-label={fp.tray.holds}
                  placeholder={fp.tray.holdsPlaceholder}
                  value={tr.holds}
                  maxLength={80}
                  onChange={(e) => setTray(i, { holds: e.target.value })}
                  className={`${inputClass} min-w-0 flex-1`}
                />
                <IconButton onClick={() => onMoveTray(i, -1)} label={fp.tray.up} disabled={i === 0} icon={<ArrowUp size={14} />} />
                <IconButton onClick={() => onMoveTray(i, 1)} label={fp.tray.down} disabled={i === f.trays.length - 1} icon={<ArrowDown size={14} />} />
                <IconButton
                  onClick={() => onChange({ trays: f.trays.filter((_, j) => j !== i) })}
                  label={fp.tray.remove}
                  icon={<Trash size={14} />}
                />
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <SmallButton onClick={() => onAddTrays(1)} icon={<Plus size={14} />} label={fp.tray.add} />
            <SmallButton onClick={() => onAddTrays(f.trays_per_row)} icon={<Plus size={14} />} label={fp.tray.addRow} />
          </div>
        </div>
      )}
    </section>
  )
}

function SmallButton({ onClick, icon, label, danger }: { onClick: () => void; icon: React.ReactNode; label: string; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex min-h-9 items-center gap-1 rounded-lg border px-3 text-sm hover:bg-background ${
        danger ? 'border-danger/40 text-danger' : 'border-border text-foreground'
      }`}
    >
      {icon} {label}
    </button>
  )
}

function IconButton({ onClick, label, icon, disabled }: { onClick: () => void; label: string; icon: React.ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-border text-foreground hover:bg-background disabled:opacity-40"
    >
      {icon}
    </button>
  )
}
