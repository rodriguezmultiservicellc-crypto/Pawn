'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Diamond,
  Pause,
  Play,
} from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { colors } from '@/lib/tokens'
import {
  COLS,
  ROWS,
  cellKind,
  moverPos,
  newGame,
  stepGame,
  type Dir,
  type GameState,
  type Thief,
} from '@/lib/game/gem-chase'

const TILE = 24
const W = COLS * TILE
const H = ROWS * TILE
const BEST_KEY = 'gemChase.best'

const KEY_DIRS: Record<string, Dir> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  w: 'up',
  s: 'down',
  a: 'left',
  d: 'right',
}

/** Each thief's bandana, from the brand palette. */
const BANDANAS = [colors.gold, colors.blue2, colors.muted, colors.gold2]

type Hud = {
  score: number
  level: number
  lives: number
  phase: GameState['phase']
}

function readBest(): number {
  try {
    return Number(localStorage.getItem(BEST_KEY)) || 0
  } catch {
    return 0
  }
}

const BEST_EVENT = 'gemchase-best'
function subscribeBest(cb: () => void) {
  window.addEventListener(BEST_EVENT, cb)
  window.addEventListener('storage', cb)
  return () => {
    window.removeEventListener(BEST_EVENT, cb)
    window.removeEventListener('storage', cb)
  }
}
function saveBest(score: number) {
  try {
    localStorage.setItem(BEST_KEY, String(score))
  } catch {}
  window.dispatchEvent(new Event(BEST_EVENT))
}

export default function GemChase() {
  const { t } = useI18n()
  const g = t.game
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stateRef = useRef<GameState | null>(null)
  const pausedRef = useRef(false)
  const [started, setStarted] = useState(false)
  const [paused, setPaused] = useState(false)
  const [hud, setHud] = useState<Hud>({ score: 0, level: 1, lives: 3, phase: 'ready' })
  const best = useSyncExternalStore(subscribeBest, readBest, () => 0)
  const [newBest, setNewBest] = useState(false)

  const start = useCallback(() => {
    stateRef.current = newGame()
    pausedRef.current = false
    setPaused(false)
    setNewBest(false)
    setStarted(true)
  }, [])

  const togglePause = useCallback(() => {
    const s = stateRef.current
    if (!s || s.phase === 'over') return
    pausedRef.current = !pausedRef.current
    setPaused(pausedRef.current)
  }, [])

  const steer = useCallback((dir: Dir) => {
    const s = stateRef.current
    if (s) s.wanted = dir
  }, [])

  // Keyboard: arrows / WASD steer, Space / P pause, Enter starts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return
      const dir = KEY_DIRS[e.key] ?? KEY_DIRS[e.key.toLowerCase()]
      if (dir) {
        e.preventDefault()
        steer(dir)
        return
      }
      if (e.key === ' ' || e.key.toLowerCase() === 'p') {
        e.preventDefault()
        togglePause()
      } else if (e.key === 'Enter') {
        const s = stateRef.current
        if (!s || s.phase === 'over') {
          e.preventDefault()
          start()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [start, steer, togglePause])

  // Leaving the tab pauses the game.
  useEffect(() => {
    const onHide = () => {
      if (document.hidden && stateRef.current?.phase === 'playing') {
        pausedRef.current = true
        setPaused(true)
      }
    }
    document.addEventListener('visibilitychange', onHide)
    return () => document.removeEventListener('visibilitychange', onHide)
  }, [])

  // The game loop: step, draw, and copy the HUD numbers when they change.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const dpr = window.devicePixelRatio || 1
    canvas.width = W * dpr
    canvas.height = H * dpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const font = getComputedStyle(document.body).fontFamily

    let raf = 0
    let last = performance.now()
    let shown: Hud | null = null
    const frame = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05)
      last = now
      const s = stateRef.current
      if (s && !pausedRef.current) stepGame(s, dt)
      draw(ctx, s, now / 1000, font)
      if (s) {
        const next: Hud = { score: s.score, level: s.level, lives: s.lives, phase: s.phase }
        if (
          !shown ||
          shown.score !== next.score ||
          shown.level !== next.level ||
          shown.lives !== next.lives ||
          shown.phase !== next.phase
        ) {
          shown = next
          setHud(next)
          if (next.phase === 'over') {
            if (next.score > readBest()) {
              saveBest(next.score)
              setNewBest(true)
            }
          }
        }
      }
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [])

  // Swipe on the board.
  const swipeFrom = useRef<{ x: number; y: number } | null>(null)
  const onPointerDown = (e: React.PointerEvent) => {
    swipeFrom.current = { x: e.clientX, y: e.clientY }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const from = swipeFrom.current
    if (!from) return
    const dx = e.clientX - from.x
    const dy = e.clientY - from.y
    if (Math.hypot(dx, dy) < 20) return
    steer(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up')
    swipeFrom.current = { x: e.clientX, y: e.clientY }
  }
  const onPointerUp = () => {
    swipeFrom.current = null
  }

  const overlay = !started
    ? null
    : paused
      ? g.paused
      : hud.phase === 'ready'
        ? g.ready
        : hud.phase === 'cleared'
          ? g.cleared
          : hud.phase === 'over'
            ? g.gameOver
            : null

  const shownBest = Math.max(best, hud.score)
  const padBtn =
    'flex h-14 w-14 items-center justify-center rounded-xl border border-border bg-card text-foreground active:bg-background'

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display flex items-center gap-2 text-2xl font-bold">
          <Diamond size={22} weight="bold" />
          {g.title}
        </h1>
        <p className="text-sm text-muted">{g.subtitle}</p>
      </div>

      <div className="mx-auto w-full max-w-[504px] space-y-3">
        <div className="grid grid-cols-4 gap-2 rounded-xl border border-border bg-card p-3 text-center">
          <Stat label={g.score} value={hud.score} />
          <Stat label={g.best} value={shownBest} />
          <Stat label={g.level} value={hud.level} />
          <Stat label={g.lives} value={started ? hud.lives : 3} />
        </div>

        <div className="relative overflow-hidden rounded-xl bg-navy">
          <canvas
            ref={canvasRef}
            aria-label={g.canvasLabel}
            role="img"
            className="block aspect-square h-auto w-full touch-none select-none"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          />
          {!started || hud.phase === 'over' ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-navy/70">
              {started ? (
                <p className="font-display text-3xl font-bold text-white">{g.gameOver}</p>
              ) : null}
              {started && newBest ? <p className="font-semibold text-gold">{g.newBest}</p> : null}
              <button
                type="button"
                onClick={start}
                className="inline-flex items-center gap-2 rounded-xl bg-gold px-6 py-3 font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg"
              >
                <Play size={16} weight="fill" />
                {started ? g.playAgain : g.start}
              </button>
            </div>
          ) : overlay ? (
            <div className="pointer-events-none absolute inset-x-0 top-[44%] text-center">
              <span className="font-display rounded-xl bg-navy/80 px-4 py-1 text-2xl font-bold text-gold">
                {overlay}
              </span>
            </div>
          ) : null}
        </div>

        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={togglePause}
            disabled={!started || hud.phase === 'over'}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-4 py-2 text-sm font-medium hover:bg-background disabled:opacity-50"
          >
            {paused ? <Play size={14} weight="fill" /> : <Pause size={14} weight="fill" />}
            {paused ? g.resume : g.pause}
          </button>
          <Legend g={g} />
        </div>

        {/* On-screen pad for phones and tablets. */}
        <div className="grid justify-center gap-2 md:hidden" style={{ gridTemplateColumns: 'repeat(3, 3.5rem)' }}>
          <span />
          <button type="button" aria-label={g.up} className={padBtn} onPointerDown={() => steer('up')}>
            <ArrowUp size={20} weight="bold" />
          </button>
          <span />
          <button type="button" aria-label={g.left} className={padBtn} onPointerDown={() => steer('left')}>
            <ArrowLeft size={20} weight="bold" />
          </button>
          <button type="button" aria-label={g.down} className={padBtn} onPointerDown={() => steer('down')}>
            <ArrowDown size={20} weight="bold" />
          </button>
          <button type="button" aria-label={g.right} className={padBtn} onPointerDown={() => steer('right')}>
            <ArrowRight size={20} weight="bold" />
          </button>
        </div>

        <p className="text-center text-xs text-muted">{g.howTo}</p>
      </div>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="text-xs font-semibold text-muted">{label}</div>
      <div className="font-mono text-lg font-bold tabular-nums">{value}</div>
    </div>
  )
}

function Legend({ g }: { g: { coin: string; key: string; thief: string } }) {
  return (
    <div className="flex items-center gap-3 text-xs text-text-secondary">
      <span className="inline-flex items-center gap-1">
        <span className="inline-block h-2 w-2 rounded-full bg-gold" />
        {g.coin}
      </span>
      <span className="inline-flex items-center gap-1">
        <span className="inline-block h-3 w-3 rounded-full border-2 border-gold" />
        {g.key}
      </span>
      <span className="inline-flex items-center gap-1">
        <span className="inline-block h-3 w-3 rounded-t-full bg-navy" />
        {g.thief}
      </span>
    </div>
  )
}

// ── Drawing ──────────────────────────────────────────────────────────────

/** The maze never changes: drawn once, then copied every frame. */
let mazeLayer: HTMLCanvasElement | null = null

function mazeImage(): HTMLCanvasElement {
  if (mazeLayer) return mazeLayer
  const dpr = window.devicePixelRatio || 1
  const c = document.createElement('canvas')
  c.width = W * dpr
  c.height = H * dpr
  const ctx = c.getContext('2d')!
  ctx.scale(dpr, dpr)
  ctx.fillStyle = colors.navy
  ctx.fillRect(0, 0, W, H)
  const wall = (x: number, y: number) =>
    x >= 0 && x < COLS && y >= 0 && y < ROWS && cellKind(x, y) === 'wall'
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const kind = cellKind(x, y)
      const px = x * TILE
      const py = y * TILE
      if (kind === 'door') {
        ctx.fillStyle = colors.gold2
        ctx.fillRect(px, py + TILE / 2 - 2, TILE, 4)
        continue
      }
      if (kind !== 'wall') continue
      ctx.fillStyle = colors.navy3
      ctx.fillRect(px, py, TILE, TILE)
      // A blue edge wherever the wall faces open floor.
      ctx.strokeStyle = colors.blue2
      ctx.lineWidth = 2
      ctx.beginPath()
      if (!wall(x, y - 1) && y > 0) {
        ctx.moveTo(px, py + 1)
        ctx.lineTo(px + TILE, py + 1)
      }
      if (!wall(x, y + 1) && y < ROWS - 1) {
        ctx.moveTo(px, py + TILE - 1)
        ctx.lineTo(px + TILE, py + TILE - 1)
      }
      if (!wall(x - 1, y) && x > 0) {
        ctx.moveTo(px + 1, py)
        ctx.lineTo(px + 1, py + TILE)
      }
      if (!wall(x + 1, y) && x < COLS - 1) {
        ctx.moveTo(px + TILE - 1, py)
        ctx.lineTo(px + TILE - 1, py + TILE)
      }
      ctx.stroke()
    }
  }
  mazeLayer = c
  return c
}

function draw(ctx: CanvasRenderingContext2D, s: GameState | null, time: number, font: string) {
  ctx.drawImage(mazeImage(), 0, 0, W, H)
  if (!s) return

  // Coins and vault keys.
  const pulse = 0.75 + 0.25 * Math.sin(time * 6)
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const item = s.pickups[y][x]
      if (!item) continue
      const cx = x * TILE + TILE / 2
      const cy = y * TILE + TILE / 2
      ctx.fillStyle = colors.gold
      ctx.beginPath()
      if (item === 'coin') {
        ctx.arc(cx, cy, 3, 0, Math.PI * 2)
        ctx.fill()
      } else {
        drawKey(ctx, cx, cy, pulse)
      }
    }
  }

  for (const t of s.thieves) drawThief(ctx, t, s, time)
  drawGem(ctx, s, time)

  if (s.popup) {
    ctx.fillStyle = colors.gold2
    ctx.font = `bold 13px ${font}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(String(s.popup.points), s.popup.x * TILE + TILE / 2, s.popup.y * TILE + TILE / 2)
  }
}

function drawKey(ctx: CanvasRenderingContext2D, cx: number, cy: number, pulse: number) {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.scale(pulse, pulse)
  ctx.strokeStyle = colors.gold
  ctx.fillStyle = colors.gold
  ctx.lineWidth = 2.5
  // Bow (ring) and blade with two teeth.
  ctx.beginPath()
  ctx.arc(-3, 0, 4, 0, Math.PI * 2)
  ctx.stroke()
  ctx.fillRect(1, -1.25, 8, 2.5)
  ctx.fillRect(5, 1, 2, 3)
  ctx.fillRect(8, 1, 1.5, 2.5)
  ctx.restore()
}

function drawGem(ctx: CanvasRenderingContext2D, s: GameState, time: number) {
  const { x, y } = moverPos(s.player)
  const cx = x * TILE + TILE / 2
  const cy = y * TILE + TILE / 2
  let scale = 1
  let spin = 0
  if (s.phase === 'dying' || s.phase === 'over') {
    const k = s.phase === 'over' ? 0 : Math.max(0, s.timer / 1.5)
    scale = k
    spin = (1 - k) * Math.PI * 2
  }
  if (scale <= 0) return
  const r = TILE * 0.46 * scale
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(spin)
  // Outline: table, crown, girdle, pavilion point.
  const pts: Array<[number, number]> = [
    [-0.45, -0.6],
    [0.45, -0.6],
    [0.95, -0.15],
    [0, 0.9],
    [-0.95, -0.15],
  ]
  ctx.beginPath()
  pts.forEach(([px, py], i) => (i ? ctx.lineTo(px * r, py * r) : ctx.moveTo(px * r, py * r)))
  ctx.closePath()
  ctx.fillStyle = '#ffffff'
  ctx.fill()
  // Facets.
  ctx.strokeStyle = colors.blue2
  ctx.lineWidth = 1.2
  ctx.beginPath()
  ctx.moveTo(-0.95 * r, -0.15 * r)
  ctx.lineTo(0.95 * r, -0.15 * r)
  ctx.moveTo(-0.45 * r, -0.6 * r)
  ctx.lineTo(-0.2 * r, -0.15 * r)
  ctx.lineTo(0, 0.9 * r)
  ctx.lineTo(0.2 * r, -0.15 * r)
  ctx.lineTo(0.45 * r, -0.6 * r)
  ctx.stroke()
  ctx.restore()

  // A sparkle now and then.
  const sp = (time * 1.3) % 3
  if (sp < 0.35 && scale === 1) {
    const a = 1 - sp / 0.35
    ctx.save()
    ctx.globalAlpha = a
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 1.5
    const sx = cx + r * 0.6
    const sy = cy - r * 0.75
    ctx.beginPath()
    ctx.moveTo(sx - 4, sy)
    ctx.lineTo(sx + 4, sy)
    ctx.moveTo(sx, sy - 4)
    ctx.lineTo(sx, sy + 4)
    ctx.stroke()
    ctx.restore()
  }
}

function drawThief(ctx: CanvasRenderingContext2D, t: Thief, s: GameState, time: number) {
  if (s.phase === 'over') return
  const { x, y } = moverPos(t)
  const cx = x * TILE + TILE / 2
  const cy = y * TILE + TILE / 2
  const r = TILE * 0.44

  const scared = t.mode === 'scared'
  const flashing = scared && s.scared < 2 && Math.floor(time * 6) % 2 === 0

  if (t.mode !== 'eaten') {
    // Hooded figure: round hood, square shoulders, flat hem.
    ctx.fillStyle = scared ? (flashing ? '#ffffff' : colors.blue) : colors.navy2
    ctx.beginPath()
    ctx.arc(cx, cy - r * 0.15, r * 0.85, Math.PI, 0)
    ctx.lineTo(cx + r * 0.95, cy + r * 0.85)
    ctx.lineTo(cx - r * 0.95, cy + r * 0.85)
    ctx.closePath()
    ctx.fill()
    ctx.strokeStyle = scared ? colors.blue2 : '#ffffff'
    ctx.lineWidth = 1.5
    ctx.stroke()
    // Bandana across the eyes.
    ctx.fillStyle = scared ? colors.navy3 : BANDANAS[t.id % BANDANAS.length]
    ctx.fillRect(cx - r * 0.85, cy - r * 0.45, r * 1.7, r * 0.5)
  }

  // Eyes look where it is going.
  const look = t.dir
    ? { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[t.dir]
    : [0, 0]
  for (const side of [-1, 1]) {
    const ex = cx + side * r * 0.35
    const ey = cy - r * 0.2
    ctx.fillStyle = '#ffffff'
    ctx.beginPath()
    ctx.arc(ex, ey, r * 0.2, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = colors.navy
    ctx.beginPath()
    ctx.arc(ex + look[0] * r * 0.08, ey + look[1] * r * 0.08, r * 0.1, 0, Math.PI * 2)
    ctx.fill()
  }
}
