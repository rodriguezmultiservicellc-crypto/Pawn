/**
 * Gem Chase — a maze-chase game for the slow minutes at the counter
 * (Eddy, 2026-11-28). The player is a gem that collects gold coins while
 * four thieves give chase; a vault key turns the tables for a few seconds.
 *
 * Pure game logic: no DOM, no canvas, no clock. `stepGame` advances the
 * state by `dt` seconds; the page draws it (`src/app/(staff)/tools/game`).
 * Randomness comes in through `rand` so tests are repeatable.
 */

/** '#' wall · '.' coin · 'o' vault key · '-' thief door · 'T' thief house ·
 *  'P' player start · ' ' open floor. Row 9 wraps left ↔ right. */
export const MAZE_ROWS = [
  '#####################',
  '#.........#.........#',
  '#o##.####.#.####.##o#',
  '#...................#',
  '#.##.#.#######.#.##.#',
  '#....#....#....#....#',
  '####.#### # ####.####',
  '   #.#         #.#   ',
  '####.# ###-### #.####',
  '    .  #TTTTT#  .    ',
  '####.# ####### #.####',
  '   #.#         #.#   ',
  '####.# ####### #.####',
  '#.........#.........#',
  '#.##.####.#.####.##.#',
  '#o.#......P......#.o#',
  '##.#.#.#######.#.#.##',
  '#....#....#....#....#',
  '#.#######.#.#######.#',
  '#...................#',
  '#####################',
] as const

export const COLS = MAZE_ROWS[0].length
export const ROWS = MAZE_ROWS.length

export type Dir = 'up' | 'down' | 'left' | 'right'
export const DIRS: readonly Dir[] = ['up', 'left', 'down', 'right']
const VEC: Record<Dir, [number, number]> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
}
const OPPOSITE: Record<Dir, Dir> = { up: 'down', down: 'up', left: 'right', right: 'left' }

export type Pickup = 'coin' | 'key' | null

type Cell = { wall: boolean; door: boolean; house: boolean }

const CELLS: Cell[][] = MAZE_ROWS.map((row) =>
  [...row].map((ch) => ({ wall: ch === '#', door: ch === '-', house: ch === 'T' })),
)

function findAll(ch: string): Array<[number, number]> {
  const out: Array<[number, number]> = []
  MAZE_ROWS.forEach((row, y) =>
    [...row].forEach((c, x) => {
      if (c === ch) out.push([x, y])
    }),
  )
  return out
}

const PLAYER_START = findAll('P')[0]
const HOUSE = findAll('T')
const DOOR = findAll('-')[0]
/** The tile just outside the door: where a thief leaves and re-enters. */
const EXIT: [number, number] = [DOOR[0], DOOR[1] - 1]
const HOUSE_CENTER: [number, number] = [DOOR[0], DOOR[1] + 1]

const wrapX = (x: number) => ((x % COLS) + COLS) % COLS

export function isWall(x: number, y: number): boolean {
  if (y < 0 || y >= ROWS) return true
  return CELLS[y][wrapX(x)].wall
}

/** Can this mover step from (x, y) toward `dir`? The player never goes
 *  through the door or into the house; a thief only does when leaving or
 *  going home. */
function canMove(x: number, y: number, dir: Dir, throughDoor: boolean): boolean {
  const [dx, dy] = VEC[dir]
  const nx = wrapX(x + dx)
  const ny = y + dy
  if (isWall(nx, ny)) return false
  const cell = CELLS[ny][nx]
  if (!throughDoor && (cell.door || cell.house)) return false
  return true
}

export type Mover = {
  /** The tile it is on (or leaving). */
  x: number
  y: number
  dir: Dir | null
  /** 0..1 of the way to the next tile in `dir`. */
  p: number
}

export type ThiefMode = 'house' | 'leaving' | 'chase' | 'scatter' | 'scared' | 'eaten'

export type Thief = Mover & {
  id: number
  mode: ThiefMode
  /** Seconds left in the house before leaving. */
  wait: number
}

export type Phase = 'ready' | 'playing' | 'dying' | 'cleared' | 'over'

export type GameState = {
  phase: Phase
  /** Seconds left in the current ready / dying / cleared pause. */
  timer: number
  level: number
  score: number
  lives: number
  /** The next score that earns a life. */
  nextLifeAt: number
  pickups: Pickup[][]
  remaining: number
  player: Mover
  /** The direction the player asked for, taken at the next open turn. */
  wanted: Dir | null
  thieves: Thief[]
  /** Seconds left of the vault key. */
  scared: number
  /** How many thieves caught on this key (points double each). */
  combo: number
  /** Seconds since the level (or life) began, for scatter / chase waves. */
  clock: number
  /** A short score label where a thief was caught. */
  popup: { x: number; y: number; points: number; t: number } | null
}

export const COIN_POINTS = 10
export const KEY_POINTS = 50
export const THIEF_POINTS = 200
export const EXTRA_LIFE_EVERY = 10000
export const START_LIVES = 3

const READY_SECONDS = 2
const DYING_SECONDS = 1.5
const CLEARED_SECONDS = 2
const SCORE_POPUP_SECONDS = 1

/** Speeds in tiles per second; a little faster each level, capped. */
export function speeds(level: number) {
  const k = Math.min(level - 1, 6)
  return {
    player: 7 + k * 0.35,
    thief: 6.4 + k * 0.45,
    scared: 3.8,
    eaten: 14,
    tunnel: 3.6,
  }
}

/** Seconds a vault key lasts: shorter each level, never under 2. */
export function keySeconds(level: number): number {
  return Math.max(2, 7 - (level - 1))
}

/** Scatter / chase waves (seconds since the level began). */
function waveMode(clock: number): 'scatter' | 'chase' {
  const waves = [7, 20, 7, 20, 5]
  let t = 0
  for (let i = 0; i < waves.length; i++) {
    t += waves[i]
    if (clock < t) return i % 2 === 0 ? 'scatter' : 'chase'
  }
  return 'chase'
}

/** Each thief's home corner for scatter. */
const CORNERS: Array<[number, number]> = [
  [COLS - 2, -2],
  [1, -2],
  [COLS - 1, ROWS + 1],
  [0, ROWS + 1],
]

function freshPickups(): { pickups: Pickup[][]; remaining: number } {
  let remaining = 0
  const pickups = MAZE_ROWS.map((row) =>
    [...row].map((ch): Pickup => {
      if (ch === '.') {
        remaining++
        return 'coin'
      }
      if (ch === 'o') {
        remaining++
        return 'key'
      }
      return null
    }),
  )
  return { pickups, remaining }
}

function freshThieves(): Thief[] {
  // Thief 0 starts outside, the others in the house, leaving one by one.
  const houseSpots = [HOUSE[1], HOUSE[2], HOUSE[3]]
  return [
    { id: 0, x: EXIT[0], y: EXIT[1], dir: 'left', p: 0, mode: 'scatter', wait: 0 },
    ...houseSpots.map(
      ([x, y], i): Thief => ({ id: i + 1, x, y, dir: null, p: 0, mode: 'house', wait: 2 + i * 3 }),
    ),
  ]
}

function freshPlayer(): Mover {
  return { x: PLAYER_START[0], y: PLAYER_START[1], dir: null, p: 0 }
}

export function newGame(): GameState {
  const { pickups, remaining } = freshPickups()
  return {
    phase: 'ready',
    timer: READY_SECONDS,
    level: 1,
    score: 0,
    lives: START_LIVES,
    nextLifeAt: EXTRA_LIFE_EVERY,
    pickups,
    remaining,
    player: freshPlayer(),
    wanted: null,
    thieves: freshThieves(),
    scared: 0,
    combo: 0,
    clock: 0,
    popup: null,
  }
}

/** Where a mover is drawn, in tiles (centre of tile = whole number). */
export function moverPos(m: Mover): { x: number; y: number } {
  if (!m.dir) return { x: m.x, y: m.y }
  const [dx, dy] = VEC[m.dir]
  let x = m.x + dx * m.p
  // Draw across the tunnel: past the right edge comes in from the left.
  if (x > COLS - 0.5) x -= COLS
  if (x < -0.5) x += COLS
  return { x, y: m.y + dy * m.p }
}

function distSq(ax: number, ay: number, bx: number, by: number) {
  return (ax - bx) ** 2 + (ay - by) ** 2
}

/** At a tile centre: the thief's next direction. Never straight back
 *  unless it is a dead end. Ties break in the order up, left, down, right. */
function chooseThiefDir(t: Thief, s: GameState, rand: () => number): Dir | null {
  const throughDoor = t.mode === 'leaving' || t.mode === 'eaten'
  const open = DIRS.filter((d) => canMove(t.x, t.y, d, throughDoor))
  if (open.length === 0) return null
  const forward = t.dir ? open.filter((d) => d !== OPPOSITE[t.dir!]) : open
  const options = forward.length > 0 ? forward : open

  if (t.mode === 'scared') return options[Math.floor(rand() * options.length)]

  const [tx, ty] = thiefTarget(t, s)
  let best = options[0]
  let bestD = Infinity
  for (const d of options) {
    const [dx, dy] = VEC[d]
    const dd = distSq(t.x + dx, t.y + dy, tx, ty)
    if (dd < bestD) {
      bestD = dd
      best = d
    }
  }
  return best
}

function thiefTarget(t: Thief, s: GameState): [number, number] {
  if (t.mode === 'leaving') return EXIT
  if (t.mode === 'eaten') return t.x === EXIT[0] && t.y === EXIT[1] ? HOUSE_CENTER : EXIT
  if (t.mode === 'scatter') return CORNERS[t.id]
  const px = s.player.x
  const py = s.player.y
  const pd = s.player.dir ? VEC[s.player.dir] : [0, 0]
  switch (t.id) {
    case 0:
      // Straight at the player.
      return [px, py]
    case 1:
      // Cuts the player off: four tiles ahead.
      return [px + pd[0] * 4, py + pd[1] * 4]
    case 2: {
      // Works with thief 0: the point opposite it, two tiles ahead of the player.
      const lead = s.thieves[0]
      const ax = px + pd[0] * 2
      const ay = py + pd[1] * 2
      return [ax * 2 - lead.x, ay * 2 - lead.y]
    }
    default:
      // Chases from afar, backs off when close.
      return distSq(t.x, t.y, px, py) > 64 ? [px, py] : CORNERS[t.id]
  }
}

function isTunnel(m: Mover): boolean {
  return m.y === DOOR[1] + 1 && (m.x < 4 || m.x > COLS - 5)
}

function thiefSpeed(t: Thief, level: number): number {
  const sp = speeds(level)
  if (t.mode === 'eaten') return sp.eaten
  if (t.mode === 'scared') return sp.scared
  if (isTunnel(t)) return sp.tunnel
  if (t.mode === 'house' || t.mode === 'leaving') return sp.scared
  return sp.thief
}

/** Moves the player `dist` tiles, turning where `wanted` opens up. */
function movePlayer(s: GameState, dist: number) {
  const m = s.player
  // Turning back is allowed anywhere, not only at a tile centre.
  if (m.dir && s.wanted === OPPOSITE[m.dir] && m.p > 0) {
    const [dx, dy] = VEC[m.dir]
    m.x = wrapX(m.x + dx)
    m.y += dy
    m.p = 1 - m.p
    m.dir = s.wanted
  }
  let left = dist
  while (left > 0) {
    if (m.p === 0) {
      eatAt(s, m.x, m.y)
      if (s.wanted && canMove(m.x, m.y, s.wanted, false)) m.dir = s.wanted
      else if (m.dir && !canMove(m.x, m.y, m.dir, false)) m.dir = null
      if (!m.dir) return
    }
    const step = Math.min(left, 1 - m.p)
    m.p += step
    left -= step
    if (m.p >= 1 - 1e-9) {
      const [dx, dy] = VEC[m.dir!]
      m.x = wrapX(m.x + dx)
      m.y += dy
      m.p = 0
    }
  }
  if (m.p === 0) eatAt(s, m.x, m.y)
}

function eatAt(s: GameState, x: number, y: number) {
  const item = s.pickups[y]?.[x]
  if (!item) return
  s.pickups[y][x] = null
  s.remaining--
  if (item === 'coin') addScore(s, COIN_POINTS)
  else {
    addScore(s, KEY_POINTS)
    s.scared = keySeconds(s.level)
    s.combo = 0
    for (const t of s.thieves) {
      if (t.mode === 'chase' || t.mode === 'scatter') {
        t.mode = 'scared'
        // A scared thief turns around at once.
        if (t.dir) {
          if (t.p > 0) {
            const [dx, dy] = VEC[t.dir]
            t.x = wrapX(t.x + dx)
            t.y += dy
            t.p = 1 - t.p
          }
          t.dir = OPPOSITE[t.dir]
        }
      }
    }
  }
}

function addScore(s: GameState, points: number) {
  s.score += points
  if (s.score >= s.nextLifeAt) {
    s.lives++
    s.nextLifeAt += EXTRA_LIFE_EVERY
  }
}

function moveThief(t: Thief, s: GameState, dist: number, rand: () => number) {
  let left = dist
  while (left > 0) {
    if (t.p === 0) {
      arrive(t, s)
      if (t.mode === 'house') return
      t.dir = chooseThiefDir(t, s, rand)
      if (!t.dir) return
    }
    const step = Math.min(left, 1 - t.p)
    t.p += step
    left -= step
    if (t.p >= 1 - 1e-9) {
      const [dx, dy] = VEC[t.dir!]
      t.x = wrapX(t.x + dx)
      t.y += dy
      t.p = 0
    }
  }
}

/** Mode changes that happen on reaching a tile. */
function arrive(t: Thief, s: GameState) {
  if (t.mode === 'leaving' && t.x === EXIT[0] && t.y === EXIT[1]) {
    t.mode = s.scared > 0 ? 'scared' : waveMode(s.clock)
    t.dir = 'left'
  } else if (t.mode === 'eaten' && t.x === HOUSE_CENTER[0] && t.y === HOUSE_CENTER[1]) {
    t.mode = 'leaving'
    t.dir = null
  }
}

/** Resets positions after a lost life (coins stay eaten). */
function resetPositions(s: GameState) {
  s.player = freshPlayer()
  s.wanted = null
  s.thieves = freshThieves()
  s.scared = 0
  s.combo = 0
  s.clock = 0
}

/** Advances the game by `dt` seconds. Mutates and returns `s`. */
export function stepGame(s: GameState, dt: number, rand: () => number = Math.random): GameState {
  if (s.popup) {
    s.popup.t -= dt
    if (s.popup.t <= 0) s.popup = null
  }

  if (s.phase === 'over') return s
  if (s.phase === 'ready' || s.phase === 'dying' || s.phase === 'cleared') {
    s.timer -= dt
    if (s.timer > 0) return s
    if (s.phase === 'dying') {
      if (s.lives <= 0) {
        s.phase = 'over'
        return s
      }
      resetPositions(s)
    } else if (s.phase === 'cleared') {
      s.level++
      const { pickups, remaining } = freshPickups()
      s.pickups = pickups
      s.remaining = remaining
      resetPositions(s)
    }
    s.phase = s.phase === 'ready' ? 'playing' : 'ready'
    s.timer = s.phase === 'ready' ? READY_SECONDS : 0
    return s
  }

  s.clock += dt
  if (s.scared > 0) {
    s.scared = Math.max(0, s.scared - dt)
    if (s.scared === 0) {
      for (const t of s.thieves) if (t.mode === 'scared') t.mode = waveMode(s.clock)
    }
  }
  // Scatter / chase waves (a thief only turns when it reaches a tile).
  const wave = waveMode(s.clock)
  for (const t of s.thieves) {
    if (t.mode === 'chase' || t.mode === 'scatter') t.mode = wave
    if (t.mode === 'house') {
      t.wait -= dt
      if (t.wait <= 0) t.mode = 'leaving'
    }
  }

  const sp = speeds(s.level)
  movePlayer(s, (isTunnel(s.player) ? sp.player * 0.9 : sp.player) * dt)
  if (s.remaining === 0) {
    s.phase = 'cleared'
    s.timer = CLEARED_SECONDS
    return s
  }
  for (const t of s.thieves) moveThief(t, s, thiefSpeed(t, s.level) * dt, rand)

  checkCatches(s)
  return s
}

function checkCatches(s: GameState) {
  const pp = moverPos(s.player)
  for (const t of s.thieves) {
    if (t.mode === 'eaten' || t.mode === 'house') continue
    const tp = moverPos(t)
    if (distSq(pp.x, pp.y, tp.x, tp.y) > 0.36) continue
    if (t.mode === 'scared') {
      const points = THIEF_POINTS * 2 ** s.combo
      s.combo++
      addScore(s, points)
      s.popup = { x: tp.x, y: tp.y, points, t: SCORE_POPUP_SECONDS }
      t.mode = 'eaten'
    } else {
      s.lives--
      s.phase = 'dying'
      s.timer = DYING_SECONDS
      return
    }
  }
}

/** Every open tile the player can reach from the start (for tests). */
export function reachableFromStart(): Set<string> {
  const seen = new Set<string>([`${PLAYER_START[0]},${PLAYER_START[1]}`])
  const queue: Array<[number, number]> = [PLAYER_START]
  while (queue.length) {
    const [x, y] = queue.shift()!
    for (const d of DIRS) {
      if (!canMove(x, y, d, false)) continue
      const [dx, dy] = VEC[d]
      const nx = wrapX(x + dx)
      const ny = y + dy
      const k = `${nx},${ny}`
      if (!seen.has(k)) {
        seen.add(k)
        queue.push([nx, ny])
      }
    }
  }
  return seen
}

/** Thieves' house and door tiles, for drawing. */
export function cellKind(x: number, y: number): 'wall' | 'door' | 'floor' {
  const c = CELLS[y][x]
  return c.wall ? 'wall' : c.door ? 'door' : 'floor'
}
