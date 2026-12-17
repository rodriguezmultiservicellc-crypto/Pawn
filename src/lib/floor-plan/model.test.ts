import { describe, expect, it } from 'vitest'
import {
  cleanPlan,
  nextFixtureCode,
  nextTrayCodes,
  placeOnPlan,
  saveErrorOf,
  snapHalf,
  trayOfPiece,
  trayCountState,
  type TrayLastCount,
  type FixtureInput,
  type PlanInput,
  type TrayOption,
} from './model'

const showcase = (over: Partial<FixtureInput> = {}): FixtureInput => ({
  kind: 'showcase',
  code: 'A1',
  name: 'Front case',
  location: 'case',
  x_ft: 4,
  y_ft: 12,
  width_ft: 6,
  depth_ft: 2,
  trays_per_row: 4,
  trays: [{ code: 'A1-T1', holds: 'Rings' }],
  ...over,
})

const plan = (fixtures: FixtureInput[], over: Partial<PlanInput> = {}): PlanInput => ({
  name: 'Sales floor',
  width_ft: 30,
  depth_ft: 20,
  count_stale_days: 30,
  fixtures,
  ...over,
})

describe('cleanPlan', () => {
  it('accepts a normal drawing and trims text', () => {
    const r = cleanPlan(plan([showcase({ code: ' A1 ', trays: [{ code: ' A1-T1 ', holds: '  Rings ' }] })]))
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.plan.fixtures[0].code).toBe('A1')
      expect(r.plan.fixtures[0].trays[0]).toEqual({ id: null, code: 'A1-T1', holds: 'Rings' })
    }
  })

  it('refuses a room outside 5–200 ft or off the half foot', () => {
    expect(cleanPlan(plan([], { width_ft: 4 }))).toMatchObject({ ok: false, error: 'bad_room_size' })
    expect(cleanPlan(plan([], { depth_ft: 201 }))).toMatchObject({ ok: false, error: 'bad_room_size' })
    expect(cleanPlan(plan([], { depth_ft: 20.3 }))).toMatchObject({ ok: false, error: 'bad_room_size' })
  })

  it('refuses a case that sticks out of the room', () => {
    expect(cleanPlan(plan([showcase({ x_ft: 26 })]))).toMatchObject({ ok: false, error: 'outside_room', code: 'A1' })
  })

  it('refuses duplicate codes, case and spaces ignored', () => {
    expect(cleanPlan(plan([showcase(), showcase({ code: 'a1', trays: [] })]))).toMatchObject({
      ok: false,
      error: 'duplicate_fixture_code',
    })
    expect(
      cleanPlan(plan([showcase(), showcase({ code: 'A2', trays: [{ code: ' a1-t1' }] })])),
    ).toMatchObject({ ok: false, error: 'duplicate_tray_code' })
  })

  it('a counter or a door holds no pieces', () => {
    const r = cleanPlan(plan([showcase({ kind: 'door', code: 'D1', location: 'case', trays: [] })]))
    expect(r.ok && r.plan.fixtures[0].location).toBe(null)
    expect(cleanPlan(plan([showcase({ kind: 'counter', code: 'C1' })]))).toMatchObject({
      ok: false,
      error: 'trays_need_location',
    })
  })

  it('refuses the transfer location', () => {
    expect(cleanPlan(plan([showcase({ location: 'transfer' })]))).toMatchObject({ ok: false, error: 'bad_plan' })
  })
})

describe('codes', () => {
  it('next tray codes skip the used ones', () => {
    expect(nextTrayCodes('A1', 3, ['a1-t2'])).toEqual(['A1-T1', 'A1-T3', 'A1-T4'])
  })
  it('next fixture code by kind', () => {
    expect(nextFixtureCode('showcase', ['A1', 'a2'])).toBe('A3')
    expect(nextFixtureCode('vault', [])).toBe('V1')
  })
  it('snaps to the half foot', () => {
    expect(snapHalf(3.24)).toBe(3)
    expect(snapHalf(3.26)).toBe(3.5)
  })
})

describe('database refusals', () => {
  it('reads each code', () => {
    expect(saveErrorOf('floor_plan_changed')).toEqual({ error: 'changed' })
    expect(saveErrorOf('ERROR: floor_tray_has_pieces:A1-T3:12')).toEqual({
      error: 'tray_has_pieces',
      code: 'A1-T3',
      pieces: 12,
    })
    expect(saveErrorOf('floor_trays_need_location:Q')).toEqual({ error: 'trays_need_location', code: 'Q' })
    expect(saveErrorOf('something else')).toEqual({ error: 'failed' })
  })
})

describe('pieces and trays', () => {
  const trays: TrayOption[] = [
    { code: 'A1-T1', location: 'case', fixtureCode: 'A1', fixtureName: null, holds: null },
    { code: 'V1-T1', location: 'vault', fixtureCode: 'V1', fixtureName: null, holds: null },
  ]
  it('finds a piece in its tray only with the same location', () => {
    expect(trayOfPiece(trays, 'case', ' a1-t1 ')?.code).toBe('A1-T1')
    expect(trayOfPiece(trays, 'safe', 'A1-T1')).toBe(null)
    expect(trayOfPiece(trays, 'case', '')).toBe(null)
  })
  it('a typed tray code puts the piece in that tray', () => {
    expect(placeOnPlan(trays, 'case', 'v1-t1')).toEqual({ location: 'vault', shelf: 'V1-T1' })
    expect(placeOnPlan(trays, 'case', 'Drawer under register')).toEqual({
      location: 'case',
      shelf: 'Drawer under register',
    })
  })
})

describe('last count of a tray', () => {
  const now = new Date('2026-12-17T12:00:00Z')
  const last = (over: Partial<TrayLastCount> = {}): TrayLastCount => ({
    id: 'c', number: 'CNT-1', at: '2026-12-10T12:00:00Z', expected: 10, missing: 0, unexpected: 0, ...over,
  })
  it('never, clean, differences, stale', () => {
    expect(trayCountState(null, 30, now)).toBe('never')
    expect(trayCountState(last(), 30, now)).toBe('clean')
    expect(trayCountState(last({ missing: 1 }), 30, now)).toBe('differences')
    expect(trayCountState(last({ unexpected: 2 }), 30, now)).toBe('differences')
    expect(trayCountState(last(), 5, now)).toBe('stale')
  })
  it('the plan keeps 1 to 365 days', () => {
    expect(cleanPlan(plan([], { count_stale_days: 0 }))).toMatchObject({ ok: false, error: 'bad_stale_days' })
    expect(cleanPlan(plan([], { count_stale_days: 366 }))).toMatchObject({ ok: false, error: 'bad_stale_days' })
    expect(cleanPlan(plan([], { count_stale_days: 7 }))).toMatchObject({ ok: true })
  })
})
