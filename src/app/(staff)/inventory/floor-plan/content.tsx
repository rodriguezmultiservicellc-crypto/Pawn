'use client'

/**
 * /inventory/floor-plan (patches/0304). View: the drawing with how many
 * pieces each tray holds; click a tray for its pieces. Edit (permission
 * 'inventory.floor_plan'): add / move / resize / turn / duplicate / remove
 * cases, their trays, the room — saved as ONE drawing by floor_plan_save,
 * refused when someone else saved since the page was opened.
 * F3 (patches/0306): Find a piece (its tray lights up) and Fill this tray —
 * each read (RFID tag, barcode, SKU) moves that piece into the tray.
 */

import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  ArrowDown,
  ArrowSquareIn,
  ArrowUp,
  ArrowsClockwise,
  Copy,
  MagnifyingGlass,
  MapTrifold,
  PencilSimple,
  Plus,
  Trash,
} from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import type { Dictionary } from '@/lib/i18n/en'
import { formatMoney } from '@/lib/format/money'
import { inventoryStatusLabel, locationLabel } from '@/lib/inventory/labels'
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
  type TrayCountState,
  type TrayLastCount,
  STALE_DAYS_DEFAULT,
  STALE_DAYS_MAX,
  STALE_DAYS_MIN,
  trayCountState,
} from '@/lib/floor-plan/model'
import type { FloorPlan, TrayPiece, UnplacedGroup } from '@/lib/floor-plan/server'
import { COUNT_MARK, FloorDrawing, type DrawFixture } from '@/components/floor-plan/FloorDrawing'
import { shopDate } from '@/lib/format/datetime'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { startCountAction } from '../counts/actions'
import {
  fillTrayAction,
  findPieceAction,
  movePiecesToTrayAction,
  saveFloorPlanAction,
  trayPiecesAction,
  type FillTrayResult,
  type SaveFloorPlanResult,
} from './actions'

type DraftTray = {
  key: string
  id: string | null
  code: string
  holds: string
  pieces: number | null
  lastCount: TrayLastCount | null
  openCountId: string | null
}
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
type Draft = { name: string; width_ft: number; depth_ft: number; count_stale_days: number; fixtures: DraftFixture[] }

let keySeq = 0
const newKey = () => `new-${++keySeq}`

function fill(s: string, vars: Record<string, string | number>): string {
  return Object.entries(vars).reduce((acc, [k, v]) => acc.split(`{${k}}`).join(String(v)), s)
}

function draftOf(plan: FloorPlan | null, defaultName: string): Draft {
  if (!plan) return { name: defaultName, width_ft: 30, depth_ft: 20, count_stale_days: STALE_DAYS_DEFAULT, fixtures: [] }
  return {
    name: plan.name,
    width_ft: plan.width_ft,
    depth_ft: plan.depth_ft,
    count_stale_days: plan.count_stale_days,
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
      trays: f.trays.map((t) => ({
        key: t.id,
        id: t.id,
        code: t.code,
        holds: t.holds ?? '',
        pieces: t.pieces,
        lastCount: t.lastCount,
        openCountId: t.openCountId,
      })),
    })),
  }
}

function planInputOf(d: Draft): PlanInput {
  return {
    name: d.name,
    width_ft: d.width_ft,
    depth_ft: d.depth_ft,
    count_stale_days: d.count_stale_days,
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
  canCount,
  openTray,
  unplaced,
  nowIso,
}: {
  plan: FloorPlan | null
  chainHq: boolean
  canEdit: boolean
  /** 'inventory.count': Count this tray. */
  canCount: boolean
  openTray: string | null
  /** Pieces whose shelf name is not on the plan; null = the read failed. */
  unplaced: UnplacedGroup[] | null
  /** The server's clock, so the "Last count" colors match on both sides. */
  nowIso: string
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
  // The view: pieces per tray, or each tray's last count.
  const [show, setShow] = useState<'pieces' | 'count'>('pieces')
  const now = useMemo(() => new Date(nowIso), [nowIso])
  const countOf = (tr: DraftTray): TrayCountState => trayCountState(tr.lastCount, initial.count_stale_days, now)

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
  const hasTrays = initial.fixtures.some((f) => f.trays.length > 0)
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
    trays: f.trays.map((tr) => ({
      key: tr.key,
      code: tr.code,
      pieces: editing ? null : tr.pieces,
      count: !editing && show === 'count' ? countOf(tr) : undefined,
    })),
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
        ? nextTrayCodes(code, 4, allTrayCodes()).map((c) => ({ key: newKey(), id: null, code: c, holds: '', pieces: null, lastCount: null, openCountId: null }))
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
      trays: f.trays.map((tr, i) => ({ key: newKey(), id: null, code: codes[i], holds: tr.holds, pieces: null, lastCount: null, openCountId: null })),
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
      trays: [...f.trays, ...codes.map((c) => ({ key: newKey(), id: null, code: c, holds: '', pieces: null, lastCount: null, openCountId: null }))],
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

      {!editing && hasTrays ? (
        <FindPiece
          fixtures={initial.fixtures}
          onFound={(fk, tk) => {
            setSelectedKey(fk)
            setSelectedTrayKey(tk)
          }}
        />
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section className="rounded-xl border border-border bg-card p-3">
          <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-2 px-1 text-sm">
            <span className="font-semibold text-foreground">{shown.name}</span>
            <span className="text-muted">{fill(fp.feet, { w: shown.width_ft, d: shown.depth_ft })}</span>
            {!editing && hasTrays ? (
              <div role="radiogroup" aria-label={fp.show} className="ml-auto inline-flex rounded-lg border border-border p-0.5">
                {(['pieces', 'count'] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    role="radio"
                    aria-checked={show === v}
                    onClick={() => setShow(v)}
                    className={`min-h-8 rounded-md px-3 text-sm font-semibold ${
                      show === v ? 'bg-navy text-white' : 'text-text-secondary hover:text-foreground'
                    }`}
                  >
                    {v === 'pieces' ? fp.showPieces : fp.showLastCount}
                  </button>
                ))}
              </div>
            ) : null}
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
          {!editing && show === 'count' ? (
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 px-1 text-xs text-text-secondary">
              {(['clean', 'differences', 'stale', 'never'] as const).map((st) => (
                <li key={st} className="inline-flex items-center gap-1.5">
                  <span aria-hidden className={`inline-flex size-5 items-center justify-center rounded border font-mono font-bold ${COUNT_LEGEND[st]}`}>
                    {COUNT_MARK[st]}
                  </span>
                  {countWord(t, st, initial.count_stale_days)}
                </li>
              ))}
            </ul>
          ) : null}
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
                  onAddTrays={(n) => addTrays(selected, n)}
                  onMoveTray={(i, dir) => moveTray(selected, i, dir)}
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
              show={show}
              countOf={countOf}
              staleDays={initial.count_stale_days}
              canCount={canCount}
              canEdit={canEdit}
            />
          ) : (
            <p className="rounded-xl border border-border bg-card p-4 text-sm text-text-secondary">{fp.fixture.pickOne}</p>
          )}
        </aside>
      </div>

      {!editing && plan ? (
        <UnplacedCard
          groups={unplaced}
          trays={initial.fixtures.flatMap((f) =>
            f.location && f.trays.some((tr) => tr.id)
              ? f.trays.filter((tr) => tr.id).map((tr) => ({ id: tr.id as string, code: tr.code, fixture: f.code }))
              : [],
          )}
          canEdit={canEdit}
        />
      ) : null}
    </div>
  )
}

const COUNT_LEGEND: Record<TrayCountState, string> = {
  clean: 'border-success bg-success/25',
  differences: 'border-danger bg-danger/20',
  stale: 'border-warning bg-warning/25',
  never: 'border-text-secondary bg-background',
}

function countWord(t: Dictionary, st: TrayCountState, staleDays: number): string {
  const c = t.floorPlan.count
  return st === 'stale' ? fill(c.stale, { n: staleDays }) : c[st]
}

// ── View: a case, its trays, the pieces of one tray ──────────────────────

function FixtureView({
  f,
  selectedTrayKey,
  onSelectTray,
  show,
  countOf,
  staleDays,
  canCount,
  canEdit,
}: {
  f: DraftFixture
  selectedTrayKey: string | null
  onSelectTray: (key: string) => void
  show: 'pieces' | 'count'
  countOf: (tr: DraftTray) => TrayCountState
  staleDays: number
  canCount: boolean
  /** 'inventory.floor_plan': Fill this tray. */
  canEdit: boolean
}) {
  const { t } = useI18n()
  const fp = t.floorPlan
  const router = useRouter()
  const tray = f.trays.find((x) => x.key === selectedTrayKey) ?? null
  // Which tray is being filled; a fill that moved pieces reloads the list.
  const [filling, setFilling] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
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
                {show === 'count' ? (
                  <span className="inline-flex items-center gap-1.5 text-xs text-text-secondary">
                    <span aria-hidden className={`inline-flex size-5 items-center justify-center rounded border font-mono font-bold ${COUNT_LEGEND[countOf(tr)]}`}>
                      {COUNT_MARK[countOf(tr)]}
                    </span>
                    {countWord(t, countOf(tr), staleDays)}
                  </span>
                ) : (
                  <span className="font-mono text-foreground">{tr.pieces ?? 0}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      {tray && f.location ? (
        <>
          <TrayCount tray={tray} location={f.location} canCount={canCount} />
          {canEdit && tray.id ? (
            filling === tray.key ? (
              <FillTray
                trayId={tray.id}
                code={tray.code}
                location={f.location}
                onClose={(moved) => {
                  setFilling(null)
                  if (moved) {
                    setReload((n) => n + 1)
                    router.refresh()
                  }
                }}
              />
            ) : (
              <div className="border-t border-border px-4 py-3">
                <button
                  type="button"
                  onClick={() => setFilling(tray.key)}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground hover:bg-background"
                >
                  <ArrowSquareIn size={16} /> {fp.fill.button}
                </button>
              </div>
            )
          ) : null}
          <TrayPieces key={`${tray.key}-${reload}`} trayId={tray.id} code={tray.code} location={f.location} />
        </>
      ) : null}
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
                  {p.status === 'held' ? (
                    <span className="rounded-full border border-warning/40 bg-warning/10 px-1.5 text-xs text-foreground">{t.inventory.statusHeld}</span>
                  ) : null}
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

// ── Find a piece / Fill a tray (patches/0306) ────────────────────────────

type StatusKey = Parameters<typeof inventoryStatusLabel>[0]

function FindPiece({
  fixtures,
  onFound,
}: {
  fixtures: DraftFixture[]
  onFound: (fixtureKey: string, trayKey: string) => void
}) {
  const { t } = useI18n()
  const fd = t.floorPlan.find
  const [value, setValue] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string; href?: string } | null>(null)
  const [pending, start] = useTransition()

  function find(e: React.FormEvent) {
    e.preventDefault()
    const code = value.trim()
    if (!code) return
    setMsg(null)
    start(async () => {
      const r = await findPieceAction(code)
      if (!r.ok) {
        setMsg({ ok: false, text: fd.errors[r.error] })
        return
      }
      setValue('')
      const href = `/inventory/${r.id}`
      if (r.status !== 'available' && r.status !== 'held') {
        setMsg({ ok: false, text: fill(fd.notOnHand, { sku: r.sku, status: inventoryStatusLabel(r.status as StatusKey, t) }), href })
        return
      }
      for (const f of fixtures) {
        if (f.location !== r.location || !r.shelf) continue
        const tr = f.trays.find((x) => codeKey(x.code) === codeKey(r.shelf as string))
        if (tr) {
          onFound(f.key, tr.key)
          setMsg({ ok: true, text: fill(fd.inTray, { sku: r.sku, code: tr.code }), href })
          return
        }
      }
      setMsg({
        ok: false,
        text: fill(fd.notInTray, { sku: r.sku, location: locationLabel(r.location, t), shelf: r.shelf || fd.noShelf }),
        href,
      })
    })
  }

  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3">
      <form onSubmit={find} className="flex flex-wrap items-center gap-2">
        <label htmlFor="fp-find" className="text-sm font-semibold text-foreground">
          {fd.label}
        </label>
        <input
          id="fp-find"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={fd.placeholder}
          autoComplete="off"
          className="min-h-10 min-w-0 flex-1 rounded-md border border-border bg-card px-3 font-mono text-sm focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10"
        />
        <button
          type="submit"
          disabled={pending || !value.trim()}
          className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-border px-4 text-sm font-semibold text-foreground hover:bg-background disabled:opacity-50"
        >
          <MagnifyingGlass size={16} /> {fd.button}
        </button>
      </form>
      {msg ? (
        <p role="status" className={`mt-2 text-sm ${msg.ok ? 'text-success' : 'text-text-secondary'}`}>
          {msg.text}{' '}
          {msg.href ? (
            <Link href={msg.href} className="text-blue hover:underline">
              {fd.open}
            </Link>
          ) : null}
        </p>
      ) : null}
    </div>
  )
}

type FillLine =
  | { key: number; code: string; state: 'working' | 'repeat' }
  | { key: number; code: string; state: 'done'; r: FillTrayResult }

/**
 * Fill this tray: a reader (or scanner) TYPES each code and Enter. Reads go
 * to the server one at a time, in order; a code read again in the same fill
 * is not sent twice (a failed one may be read again).
 */
function FillTray({
  trayId,
  code,
  location,
  onClose,
}: {
  trayId: string
  code: string
  location: InventoryLocation
  onClose: (moved: boolean) => void
}) {
  const { t } = useI18n()
  const fl = t.floorPlan.fill
  const [value, setValue] = useState('')
  const [lines, setLines] = useState<FillLine[]>([])
  const queue = useRef<{ key: number; code: string }[]>([])
  const running = useRef(false)
  const seen = useRef(new Set<string>())
  const seq = useRef(0)

  async function pump() {
    if (running.current) return
    running.current = true
    while (queue.current.length > 0) {
      const job = queue.current.shift() as { key: number; code: string }
      let r: FillTrayResult
      try {
        r = await fillTrayAction(trayId, job.code)
      } catch {
        r = { ok: false, error: 'failed' }
      }
      if (!r.ok) seen.current.delete(job.code.toUpperCase())
      setLines((ls) => ls.map((l) => (l.key === job.key ? { key: l.key, code: l.code, state: 'done', r } : l)))
    }
    running.current = false
  }

  function read(e: React.FormEvent) {
    e.preventDefault()
    const c = value.trim().slice(0, 200)
    setValue('')
    if (!c) return
    const key = ++seq.current
    if (seen.current.has(c.toUpperCase())) {
      setLines((ls) => [{ key, code: c, state: 'repeat' as const }, ...ls].slice(0, 300))
      return
    }
    seen.current.add(c.toUpperCase())
    setLines((ls) => [{ key, code: c, state: 'working' as const }, ...ls].slice(0, 300))
    queue.current.push({ key, code: c })
    void pump()
  }

  const placed = lines.filter((l) => l.state === 'done' && l.r.ok && l.r.result === 'placed').length
  const busy = lines.some((l) => l.state === 'working')

  const lineText = (l: FillLine): { tone: string; text: string } => {
    if (l.state === 'working') return { tone: 'text-muted', text: fl.working }
    if (l.state !== 'done') return { tone: 'text-muted', text: fl.readTwice }
    const r = l.r
    if (!r.ok) {
      const status = r.status ? inventoryStatusLabel(r.status as StatusKey, t) : ''
      return { tone: 'text-danger', text: fill(fl.errors[r.error], { status }) }
    }
    if (r.result === 'already') return { tone: 'text-text-secondary', text: `${r.sku} · ${fl.already}` }
    const where = r.fromShelf ? `${r.fromShelf} (${locationLabel(r.fromLocation, t)})` : `${locationLabel(r.fromLocation, t)}, ${fl.nowhere}`
    return { tone: 'text-success', text: `${r.sku} · ${fl.placed} — ${fill(fl.from, { where })}` }
  }

  return (
    <div className="space-y-2 border-t border-border bg-gold/5 px-4 py-3">
      <h3 className="text-sm font-semibold text-foreground">{fill(fl.title, { code })}</h3>
      <p className="text-xs text-muted">{fill(fl.help, { code, location: locationLabel(location, t) })}</p>
      <form onSubmit={read}>
        <label className="block space-y-1">
          <span className="block text-xs font-semibold text-text-secondary">{fl.input}</span>
          <input
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={fl.placeholder}
            autoComplete="off"
            className="block min-h-10 w-full rounded-md border border-border bg-card px-3 font-mono text-sm focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10"
          />
        </label>
      </form>
      <p role="status" className="text-sm font-semibold text-foreground">
        {placed === 1 ? fl.placedOne : fill(fl.placedCount, { n: placed })}
      </p>
      {lines.length > 0 ? (
        <ul className="max-h-64 divide-y divide-border overflow-y-auto text-sm">
          {lines.map((l) => {
            const x = lineText(l)
            return (
              <li key={l.key} className="flex items-baseline gap-2 py-1">
                <span className="max-w-[40%] shrink-0 truncate font-mono text-xs text-muted">{l.code}</span>
                <span className={`min-w-0 flex-1 ${x.tone}`}>{x.text}</span>
              </li>
            )
          })}
        </ul>
      ) : null}
      <button
        type="button"
        disabled={busy}
        onClick={() => onClose(placed > 0)}
        className="inline-flex min-h-10 items-center rounded-xl bg-gold px-4 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:translate-y-0 disabled:opacity-60 disabled:shadow-none"
      >
        {busy ? fl.working : fl.done}
      </button>
    </div>
  )
}

// ── Count a tray (patches/0305) ──────────────────────────────────────────
// "Count this tray" = a case count of the tray's Location and code — the
// same count Counts starts by hand; it opens the count page.

function TrayCount({ tray, location, canCount }: { tray: DraftTray; location: InventoryLocation; canCount: boolean }) {
  const { t } = useI18n()
  const c = t.floorPlan.count
  const tz = useShopTimeZone()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const last = tray.lastCount

  function countIt() {
    setError(null)
    start(async () => {
      const r = await startCountAction({ kind: 'case', location, shelf: tray.code })
      // On success the action opens the count page.
      if (r && !r.ok) setError(t.counts.errors[r.error])
    })
  }

  return (
    <div className="space-y-2 border-t border-border px-4 py-3">
      {last ? (
        <p className="text-sm text-text-secondary">
          <Link href={`/inventory/counts/${last.id}`} className="text-blue hover:underline">
            {fill(c.lastLine, {
              number: last.number,
              date: shopDate(last.at, tz),
              expected: last.expected,
              missing: last.missing,
              unexpected: last.unexpected,
            })}
          </Link>
        </p>
      ) : (
        <p className="text-sm text-text-secondary">{c.never}</p>
      )}
      {tray.openCountId ? (
        <Link
          href={`/inventory/counts/${tray.openCountId}`}
          className="inline-flex min-h-10 items-center rounded-xl bg-gold px-4 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg"
        >
          {c.continueCount}
        </Link>
      ) : canCount && tray.id ? (
        <>
          <button
            type="button"
            onClick={countIt}
            disabled={pending}
            className="inline-flex min-h-10 items-center rounded-xl bg-gold px-4 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:translate-y-0 disabled:opacity-60 disabled:shadow-none"
          >
            {pending ? c.starting : c.countTray}
          </button>
          <p className="text-xs text-muted">{fill(c.expects, { n: tray.pieces ?? 0 })}</p>
        </>
      ) : null}
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
    </div>
  )
}

// ── Pieces whose shelf name is not on the plan (patches/0305) ────────────

function UnplacedCard({
  groups,
  trays,
  canEdit,
}: {
  groups: UnplacedGroup[] | null
  trays: { id: string; code: string; fixture: string }[]
  canEdit: boolean
}) {
  const { t } = useI18n()
  const u = t.floorPlan.unplaced
  const router = useRouter()
  const [pick, setPick] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()

  function move(g: UnplacedGroup) {
    const trayId = pick[g.location + '|' + g.shelfKey]
    const tray = trays.find((x) => x.id === trayId)
    if (!tray) return
    setMsg(null)
    start(async () => {
      const r = await movePiecesToTrayAction({ location: g.location, shelfKey: g.shelfKey, trayId: tray.id })
      setMsg(r.ok ? { ok: true, text: fill(u.moved, { n: r.moved, code: tray.code }) } : { ok: false, text: u.moveFailed })
      if (r.ok) router.refresh()
    })
  }

  return (
    <section className="rounded-xl border border-border bg-card">
      <div className="border-b border-border px-5 py-3">
        <h2 className="text-sm font-semibold text-foreground">{u.title}</h2>
        <p className="text-xs text-muted">{u.help}</p>
      </div>
      {groups === null ? (
        <p className="px-5 py-3 text-sm text-danger">{u.failed}</p>
      ) : groups.length === 0 ? (
        <p className="px-5 py-3 text-sm text-text-secondary">{u.none}</p>
      ) : (
        <ul className="divide-y divide-border">
          {groups.map((g) => {
            const key = g.location + '|' + g.shelfKey
            return (
              <li key={key} className="flex flex-wrap items-center gap-3 px-5 py-2 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="font-mono text-foreground">{g.shelf}</span>
                  <span className="text-text-secondary"> · {locationLabel(g.location, t)}</span>
                </span>
                <span className="font-mono text-foreground">
                  {g.pieces === 1 ? t.floorPlan.tray.onePiece : fill(t.floorPlan.tray.pieces, { n: g.pieces })}
                </span>
                {canEdit ? (
                  trays.length === 0 ? (
                    <span className="text-xs text-muted">{u.noTrays}</span>
                  ) : (
                    <span className="inline-flex gap-2">
                      <select
                        aria-label={u.moveTo}
                        value={pick[key] ?? ''}
                        onChange={(e) => setPick((p) => ({ ...p, [key]: e.target.value }))}
                        className="min-h-9 rounded-md border border-border bg-card px-2 text-sm"
                      >
                        <option value="">{u.moveTo}</option>
                        {trays.map((tr) => (
                          <option key={tr.id} value={tr.id}>
                            {tr.fixture} — {tr.code}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={pending || !pick[key]}
                        onClick={() => move(g)}
                        className="min-h-9 rounded-lg border border-border px-3 text-sm font-semibold text-foreground hover:bg-background disabled:opacity-50"
                      >
                        {u.move}
                      </button>
                    </span>
                  )
                ) : null}
              </li>
            )
          })}
        </ul>
      )}
      {msg ? (
        <p role="status" className={`border-t border-border px-5 py-2 text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>
          {msg.text}
        </p>
      ) : null}
    </section>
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
      <NumberBox
        label={fp.staleDays}
        value={draft.count_stale_days}
        min={STALE_DAYS_MIN}
        max={STALE_DAYS_MAX}
        step={1}
        onChange={(n) => setDraft((d) => ({ ...d, count_stale_days: n }))}
      />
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
