'use client'

/**
 * The floor plan drawing (patches/0304). One SVG in FEET: the room is the
 * viewBox, every fixture a rectangle, its trays a grid inside it
 * (trays_per_row across). In edit mode a fixture is dragged to move and its
 * corner dragged to resize, both snapped to the half foot and kept inside the
 * room; the arrow keys move the selected one.
 */

import { useRef } from 'react'
import { snapHalf, type FixtureKind, type TrayCountState } from '@/lib/floor-plan/model'

/**
 * A tray cell. `pieces` = the number under the code (null = none, while
 * editing); `count` = the "Last count" view: the cell is colored by it and
 * shows its mark instead of the number (color AND a mark, never color alone).
 */
export type DrawTray = { key: string; code: string; pieces: number | null; count?: TrayCountState }

const COUNT_CLASS: Record<TrayCountState, string> = {
  clean: 'fill-success/25 stroke-success',
  differences: 'fill-danger/20 stroke-danger',
  stale: 'fill-warning/25 stroke-warning',
  never: 'fill-background stroke-text-secondary',
}
/** The mark drawn in a tray on the "Last count" view (the legend explains it). */
export const COUNT_MARK: Record<TrayCountState, string> = { clean: '✓', differences: '!', stale: '…', never: '–' }
export type DrawFixture = {
  key: string
  kind: FixtureKind
  code: string
  name: string | null
  x_ft: number
  y_ft: number
  width_ft: number
  depth_ft: number
  trays_per_row: number
  holdsPieces: boolean
  trays: DrawTray[]
}

const KIND_CLASS: Record<FixtureKind, string> = {
  showcase: 'fill-card stroke-navy',
  wall_case: 'fill-card stroke-navy',
  vault: 'fill-navy/10 stroke-navy',
  safe: 'fill-navy/10 stroke-navy',
  counter: 'fill-border/60 stroke-text-secondary',
  door: 'fill-gold/20 stroke-gold',
  other: 'fill-background stroke-text-secondary',
}

type Drag = {
  key: string
  mode: 'move' | 'resize'
  startX: number
  startY: number
  orig: { x: number; y: number; w: number; d: number }
}

export function FloorDrawing({
  width,
  depth,
  fixtures,
  editing,
  selectedKey,
  selectedTrayKey,
  onSelect,
  onSelectTray,
  onChange,
  labels,
}: {
  width: number
  depth: number
  fixtures: DrawFixture[]
  editing: boolean
  selectedKey: string | null
  selectedTrayKey: string | null
  onSelect: (key: string | null) => void
  onSelectTray: (fixtureKey: string, trayKey: string) => void
  /** Edit mode: a fixture moved or resized. */
  onChange: (key: string, box: { x_ft: number; y_ft: number; width_ft: number; depth_ft: number }) => void
  labels: { fixture: (f: DrawFixture) => string; tray: (f: DrawFixture, t: DrawTray) => string }
}) {
  const svgRef = useRef<SVGSVGElement | null>(null)
  const drag = useRef<Drag | null>(null)

  // Text sizes in feet, scaled to the room so a big room stays readable.
  const unit = Math.max(width, depth) / 40
  const pad = unit * 1.2

  function toFeet(e: React.PointerEvent): { x: number; y: number } | null {
    const svg = svgRef.current
    const m = svg?.getScreenCTM()
    if (!svg || !m) return null
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse())
    return { x: p.x, y: p.y }
  }

  function startDrag(e: React.PointerEvent, f: DrawFixture, mode: Drag['mode']) {
    if (!editing) return
    const p = toFeet(e)
    if (!p) return
    e.stopPropagation()
    ;(e.target as Element).setPointerCapture?.(e.pointerId)
    onSelect(f.key)
    drag.current = {
      key: f.key,
      mode,
      startX: p.x,
      startY: p.y,
      orig: { x: f.x_ft, y: f.y_ft, w: f.width_ft, d: f.depth_ft },
    }
  }

  function moveDrag(e: React.PointerEvent) {
    const d = drag.current
    if (!d) return
    const p = toFeet(e)
    if (!p) return
    const dx = p.x - d.startX
    const dy = p.y - d.startY
    if (d.mode === 'move') {
      const x = clamp(snapHalf(d.orig.x + dx), 0, width - d.orig.w)
      const y = clamp(snapHalf(d.orig.y + dy), 0, depth - d.orig.d)
      onChange(d.key, { x_ft: x, y_ft: y, width_ft: d.orig.w, depth_ft: d.orig.d })
    } else {
      const w = clamp(snapHalf(d.orig.w + dx), 0.5, width - d.orig.x)
      const h = clamp(snapHalf(d.orig.d + dy), 0.5, depth - d.orig.y)
      onChange(d.key, { x_ft: d.orig.x, y_ft: d.orig.y, width_ft: w, depth_ft: h })
    }
  }

  function endDrag() {
    drag.current = null
  }

  function onKey(e: React.KeyboardEvent, f: DrawFixture) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onSelect(f.key)
      return
    }
    if (!editing) return
    const step = e.shiftKey ? 1 : 0.5
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }
    const mv = moves[e.key]
    if (!mv) return
    e.preventDefault()
    onChange(f.key, {
      x_ft: clamp(f.x_ft + mv[0], 0, width - f.width_ft),
      y_ft: clamp(f.y_ft + mv[1], 0, depth - f.depth_ft),
      width_ft: f.width_ft,
      depth_ft: f.depth_ft,
    })
  }

  const gridLines: React.ReactNode[] = []
  if (editing) {
    for (let x = 1; x < width; x++) {
      gridLines.push(<line key={`gx${x}`} x1={x} y1={0} x2={x} y2={depth} className="stroke-border" strokeWidth={x % 5 === 0 ? 0.06 : 0.025} />)
    }
    for (let y = 1; y < depth; y++) {
      gridLines.push(<line key={`gy${y}`} x1={0} y1={y} x2={width} y2={y} className="stroke-border" strokeWidth={y % 5 === 0 ? 0.06 : 0.025} />)
    }
  }

  return (
    <svg
      ref={svgRef}
      viewBox={`${-pad} ${-pad} ${width + pad * 2} ${depth + pad * 2}`}
      className="block h-auto w-full touch-none select-none"
      onPointerMove={moveDrag}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onPointerDown={() => onSelect(null)}
      role="group"
    >
      <rect x={0} y={0} width={width} height={depth} className="fill-background stroke-navy" strokeWidth={unit * 0.15} />
      {gridLines}
      {fixtures.map((f) => {
        const selected = f.key === selectedKey
        const perRow = Math.max(1, Math.min(f.trays_per_row, f.trays.length || 1))
        const rows = Math.max(1, Math.ceil(f.trays.length / perRow))
        const inset = Math.min(f.width_ft, f.depth_ft) * 0.08
        const cellW = (f.width_ft - inset * 2) / perRow
        const cellH = (f.depth_ft - inset * 2) / rows
        const textSize = Math.min(unit * 0.7, cellH * 0.38, cellW * 0.22)
        return (
          <g
            key={f.key}
            role="button"
            tabIndex={0}
            aria-label={labels.fixture(f)}
            aria-pressed={selected}
            onKeyDown={(e) => onKey(e, f)}
            onPointerDown={(e) => {
              e.stopPropagation()
              if (editing) startDrag(e, f, 'move')
              else onSelect(f.key)
            }}
            className={`outline-none ${editing ? 'cursor-move' : 'cursor-pointer'}`}
          >
            <rect
              x={f.x_ft}
              y={f.y_ft}
              width={f.width_ft}
              height={f.depth_ft}
              rx={unit * 0.15}
              className={`${KIND_CLASS[f.kind]} ${selected ? '!stroke-gold' : ''}`}
              strokeWidth={selected ? unit * 0.22 : unit * 0.08}
              strokeDasharray={f.kind === 'door' ? `${unit * 0.3} ${unit * 0.2}` : undefined}
            />
            {f.trays.map((tr, i) => {
              const col = i % perRow
              const row = Math.floor(i / perRow)
              const x = f.x_ft + inset + col * cellW
              const y = f.y_ft + inset + row * cellH
              const on = tr.key === selectedTrayKey
              return (
                <g
                  key={tr.key}
                  role="button"
                  aria-label={labels.tray(f, tr)}
                  onPointerDown={(e) => {
                    if (editing) return
                    e.stopPropagation()
                    onSelectTray(f.key, tr.key)
                  }}
                >
                  <rect
                    x={x + cellW * 0.04}
                    y={y + cellH * 0.06}
                    width={cellW * 0.92}
                    height={cellH * 0.88}
                    rx={unit * 0.08}
                    className={
                      on
                        ? 'fill-gold/30 stroke-gold'
                        : tr.count
                          ? COUNT_CLASS[tr.count]
                          : tr.pieces === 0
                            ? 'fill-background stroke-border'
                            : 'fill-blue/10 stroke-blue/40'
                    }
                    strokeWidth={on ? unit * 0.12 : unit * 0.04}
                  />
                  <text
                    x={x + cellW / 2}
                    y={y + cellH / 2}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fontSize={textSize}
                    className="pointer-events-none fill-foreground font-mono"
                  >
                    <tspan x={x + cellW / 2} dy={tr.pieces === null && !tr.count ? 0 : -textSize * 0.55}>{tr.code}</tspan>
                    {tr.count ? (
                      <tspan x={x + cellW / 2} dy={textSize * 1.15} fontWeight={700}>
                        {COUNT_MARK[tr.count]}
                      </tspan>
                    ) : tr.pieces !== null ? (
                      <tspan x={x + cellW / 2} dy={textSize * 1.15} fontWeight={700}>
                        {tr.pieces}
                      </tspan>
                    ) : null}
                  </text>
                </g>
              )
            })}
            {f.trays.length === 0 ? (
              <text
                x={f.x_ft + f.width_ft / 2}
                y={f.y_ft + f.depth_ft / 2}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize={Math.min(unit * 0.8, f.depth_ft * 0.45, f.width_ft * 0.3)}
                className="pointer-events-none fill-foreground font-semibold"
              >
                {f.name || f.code}
              </text>
            ) : (
              <text
                x={f.x_ft}
                y={f.y_ft - unit * 0.25}
                fontSize={unit * 0.65}
                className="pointer-events-none fill-text-secondary font-semibold"
              >
                {f.name ? `${f.code} · ${f.name}` : f.code}
              </text>
            )}
            {editing && selected ? (
              <rect
                x={f.x_ft + f.width_ft - unit * 0.35}
                y={f.y_ft + f.depth_ft - unit * 0.35}
                width={unit * 0.7}
                height={unit * 0.7}
                className="cursor-nwse-resize fill-gold stroke-navy"
                strokeWidth={unit * 0.05}
                onPointerDown={(e) => startDrag(e, f, 'resize')}
              />
            ) : null}
          </g>
        )
      })}
    </svg>
  )
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(Math.max(n, min), Math.max(min, max))
}
