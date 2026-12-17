/**
 * The store floor plan (patches/0304; Eddy, 2026-12-17;
 * PLAN-2026-12-17-store-floor-plan.md). Pure rules — the database checks
 * every one of them again in floor_plan_save().
 *
 * A tray IS a named shelf: a piece is in tray "A1-T3" when its location is
 * the tray's case's location and its shelf_location equals the code
 * (case and spaces ignored — the same match count_start uses).
 *
 * FIXTURE_KINDS is ALSO the CHECK on floor_fixtures.kind — change both.
 */

import type { Database } from '@/types/database'

export type InventoryLocation = Database['public']['Enums']['inventory_location']

export const FIXTURE_KINDS = ['showcase', 'wall_case', 'vault', 'safe', 'counter', 'door', 'other'] as const
export type FixtureKind = (typeof FIXTURE_KINDS)[number]

/** Kinds that never hold pieces (CHECK floor_fixtures_no_place_for_counter_door). */
export const NO_PLACE_KINDS: ReadonlyArray<FixtureKind> = ['counter', 'door']

/** Where a new fixture's pieces live by default. */
export const DEFAULT_LOCATION: Record<FixtureKind, InventoryLocation | null> = {
  showcase: 'case',
  wall_case: 'display',
  vault: 'vault',
  safe: 'safe',
  counter: null,
  door: null,
  other: null,
}

/** Default size of a new fixture, in feet (width × depth). */
export const DEFAULT_SIZE: Record<FixtureKind, [number, number]> = {
  showcase: [6, 2],
  wall_case: [8, 1.5],
  vault: [4, 4],
  safe: [3, 2.5],
  counter: [8, 2.5],
  door: [3, 0.5],
  other: [3, 3],
}

/** Locations a case may carry ('transfer' is a status, not a place). */
export const PLACE_LOCATIONS: ReadonlyArray<InventoryLocation> = [
  'case', 'display', 'safe', 'vault', 'workshop', 'offsite',
]

export const ROOM_MIN_FT = 5
export const ROOM_MAX_FT = 200
export const MAX_FIXTURES = 200
export const MAX_TRAYS_PER_FIXTURE = 100
export const FIXTURE_CODE_MAX = 20
export const TRAY_CODE_MAX = 60
export const NAME_MAX = 80
/** How many days a tray's last count stays recent (patches/0305 CHECK). */
export const STALE_DAYS_MIN = 1
export const STALE_DAYS_MAX = 365
export const STALE_DAYS_DEFAULT = 30

export type TrayInput = { id?: string | null; code: string; holds?: string | null }

export type FixtureInput = {
  id?: string | null
  kind: FixtureKind
  code: string
  name?: string | null
  location: InventoryLocation | null
  x_ft: number
  y_ft: number
  width_ft: number
  depth_ft: number
  trays_per_row: number
  trays: TrayInput[]
}

export type PlanInput = {
  name: string
  width_ft: number
  depth_ft: number
  /** Days a tray's last count stays recent on the drawing. */
  count_stale_days: number
  fixtures: FixtureInput[]
}

export type PlanError =
  | 'bad_plan'
  | 'bad_name'
  | 'bad_room_size'
  | 'bad_stale_days'
  | 'too_many_fixtures'
  | 'too_many_trays'
  | 'bad_fixture_code'
  | 'duplicate_fixture_code'
  | 'bad_fixture_size'
  | 'outside_room'
  | 'trays_need_location'
  | 'bad_tray_code'
  | 'duplicate_tray_code'
  | 'bad_holds'

export type PlanProblem = { error: PlanError; code?: string }

/** Round to the nearest half foot. */
export function snapHalf(n: number): number {
  return Math.round(n * 2) / 2
}

function isHalfStep(n: number): boolean {
  return Number.isFinite(n) && Math.abs(n * 2 - Math.round(n * 2)) < 1e-9
}

/** Same rule as the database's unique index: lower(btrim(code)). */
export function codeKey(code: string): string {
  return code.trim().toLowerCase()
}

/** Tray codes for a new case: A1-T1, A1-T2… skipping codes already used. */
export function nextTrayCodes(fixtureCode: string, count: number, taken: Iterable<string>): string[] {
  const used = new Set([...taken].map(codeKey))
  const out: string[] = []
  const base = fixtureCode.trim() || 'T'
  for (let i = 1; out.length < count && i < 1000; i++) {
    const code = `${base}-T${i}`
    if (!used.has(codeKey(code))) {
      out.push(code)
      used.add(codeKey(code))
    }
  }
  return out
}

/** The next free fixture code for a kind: A1, A2… (showcases), V1 (vault)… */
export function nextFixtureCode(kind: FixtureKind, taken: Iterable<string>): string {
  const prefix: Record<FixtureKind, string> = {
    showcase: 'A', wall_case: 'W', vault: 'V', safe: 'S', counter: 'C', door: 'D', other: 'X',
  }
  const used = new Set([...taken].map(codeKey))
  for (let i = 1; i < 10000; i++) {
    const code = `${prefix[kind]}${i}`
    if (!used.has(codeKey(code))) return code
  }
  return `${prefix[kind]}${Date.now()}`
}

/**
 * Check a drawing before it is sent to floor_plan_save. Returns the plan
 * with trimmed text, or the FIRST problem (with the code it is about).
 */
export function cleanPlan(input: PlanInput): { ok: true; plan: PlanInput } | ({ ok: false } & PlanProblem) {
  if (!input || !Array.isArray(input.fixtures)) return { ok: false, error: 'bad_plan' }
  const name = (input.name ?? '').trim()
  if (name.length < 1 || name.length > NAME_MAX) return { ok: false, error: 'bad_name' }
  const w = Number(input.width_ft)
  const d = Number(input.depth_ft)
  if (!(w >= ROOM_MIN_FT && w <= ROOM_MAX_FT && d >= ROOM_MIN_FT && d <= ROOM_MAX_FT) || !isHalfStep(w) || !isHalfStep(d)) {
    return { ok: false, error: 'bad_room_size' }
  }
  const stale = Number(input.count_stale_days ?? STALE_DAYS_DEFAULT)
  if (!Number.isInteger(stale) || stale < STALE_DAYS_MIN || stale > STALE_DAYS_MAX) {
    return { ok: false, error: 'bad_stale_days' }
  }
  if (input.fixtures.length > MAX_FIXTURES) return { ok: false, error: 'too_many_fixtures' }

  const fixtureCodes = new Set<string>()
  const trayCodes = new Set<string>()
  const fixtures: FixtureInput[] = []

  for (const f of input.fixtures) {
    if (!FIXTURE_KINDS.includes(f.kind)) return { ok: false, error: 'bad_plan' }
    const code = (f.code ?? '').trim()
    if (code.length < 1 || code.length > FIXTURE_CODE_MAX) return { ok: false, error: 'bad_fixture_code', code }
    if (fixtureCodes.has(codeKey(code))) return { ok: false, error: 'duplicate_fixture_code', code }
    fixtureCodes.add(codeKey(code))

    const fname = (f.name ?? '').trim()
    if (fname.length > NAME_MAX) return { ok: false, error: 'bad_name', code }

    const nums = [f.x_ft, f.y_ft, f.width_ft, f.depth_ft].map(Number)
    if (!nums.every(isHalfStep) || nums[2] < 0.5 || nums[3] < 0.5 || nums[0] < 0 || nums[1] < 0) {
      return { ok: false, error: 'bad_fixture_size', code }
    }
    if (nums[0] + nums[2] > w || nums[1] + nums[3] > d) return { ok: false, error: 'outside_room', code }

    const noPlace = NO_PLACE_KINDS.includes(f.kind)
    const location = noPlace ? null : f.location ?? null
    if (location !== null && !PLACE_LOCATIONS.includes(location)) return { ok: false, error: 'bad_plan', code }

    const trays = Array.isArray(f.trays) ? f.trays : []
    if (trays.length > 0 && location === null) return { ok: false, error: 'trays_need_location', code }
    if (trays.length > MAX_TRAYS_PER_FIXTURE) return { ok: false, error: 'too_many_trays', code }

    const cleanTrays: TrayInput[] = []
    for (const tr of trays) {
      const tcode = (tr.code ?? '').trim()
      if (tcode.length < 1 || tcode.length > TRAY_CODE_MAX) return { ok: false, error: 'bad_tray_code', code: tcode || code }
      if (trayCodes.has(codeKey(tcode))) return { ok: false, error: 'duplicate_tray_code', code: tcode }
      trayCodes.add(codeKey(tcode))
      const holds = (tr.holds ?? '').trim()
      if (holds.length > NAME_MAX) return { ok: false, error: 'bad_holds', code: tcode }
      cleanTrays.push({ id: tr.id || null, code: tcode, holds: holds || null })
    }

    const perRow = Math.trunc(Number(f.trays_per_row))
    fixtures.push({
      id: f.id || null,
      kind: f.kind,
      code,
      name: fname || null,
      location,
      x_ft: nums[0],
      y_ft: nums[1],
      width_ft: nums[2],
      depth_ft: nums[3],
      trays_per_row: perRow >= 1 && perRow <= 20 ? perRow : 4,
      trays: cleanTrays,
    })
  }

  return { ok: true, plan: { name, width_ft: w, depth_ft: d, count_stale_days: stale, fixtures } }
}

export type SaveError =
  | PlanError
  | 'changed'
  | 'code_taken'
  | 'tray_has_pieces'
  | 'chain_hq'
  | 'failed'

/** The database's refusal, as a code the screen translates. */
export function saveErrorOf(message: string | null | undefined): { error: SaveError; code?: string; pieces?: number } {
  const m = message ?? ''
  if (m.includes('floor_plan_changed')) return { error: 'changed' }
  if (m.includes('floor_code_taken')) return { error: 'code_taken' }
  if (m.includes('floor_plan_chain_hq')) return { error: 'chain_hq' }
  const has = /floor_tray_has_pieces:(.*):(\d+)/.exec(m)
  if (has) return { error: 'tray_has_pieces', code: has[1], pieces: Number(has[2]) }
  const need = /floor_trays_need_location:(.*)$/m.exec(m)
  if (need) return { error: 'trays_need_location', code: need[1].trim() }
  if (m.includes('floor_plan_too_big')) return { error: 'too_many_fixtures' }
  if (m.includes('floor_plan_bad')) return { error: 'bad_plan' }
  return { error: 'failed' }
}

/** A tray as the item form offers it. */
export type TrayOption = {
  code: string
  location: InventoryLocation
  fixtureCode: string
  fixtureName: string | null
  holds: string | null
}

/**
 * The tray a piece is in, from its location + shelf text (null = none).
 * The same match as the database (lower + trim).
 */
export function trayOfPiece(
  trays: ReadonlyArray<TrayOption>,
  location: string | null | undefined,
  shelf: string | null | undefined,
): TrayOption | null {
  if (!shelf || !location) return null
  const key = codeKey(shelf)
  if (!key) return null
  return trays.find((t) => t.location === location && codeKey(t.code) === key) ?? null
}

/**
 * Saving a piece whose shelf text names a tray: the text becomes the tray's
 * own code and the location its case's location, so the piece always lands
 * IN the tray (typing "a1-t3" with the wrong location would hide it).
 */
export function placeOnPlan(
  trays: ReadonlyArray<TrayOption>,
  location: InventoryLocation,
  shelf: string | null,
): { location: InventoryLocation; shelf: string | null } {
  if (!shelf) return { location, shelf }
  const key = codeKey(shelf)
  const tray = trays.find((t) => codeKey(t.code) === key)
  return tray ? { location: tray.location, shelf: tray.code } : { location, shelf }
}

/** A tray's last closed count, as floor_plan_summary returns it. */
export type TrayLastCount = {
  id: string
  number: string
  at: string
  expected: number
  missing: number
  unexpected: number
}

/**
 * How a tray stands on the "Last count" view: never counted; counted with
 * nothing missing and nothing extra (clean); counted with differences; or
 * its last count is older than the plan's days (stale — whatever it found).
 */
export type TrayCountState = 'never' | 'clean' | 'differences' | 'stale'

export function trayCountState(last: TrayLastCount | null, staleDays: number, now: Date): TrayCountState {
  if (!last) return 'never'
  const ageDays = (now.getTime() - new Date(last.at).getTime()) / 86_400_000
  if (ageDays > staleDays) return 'stale'
  return last.missing > 0 || last.unexpected > 0 ? 'differences' : 'clean'
}
