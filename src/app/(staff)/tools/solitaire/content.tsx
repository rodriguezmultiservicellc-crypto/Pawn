'use client'

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { ArrowCounterClockwise, ArrowsClockwise, Cards, Play } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { colors } from '@/lib/tokens'
import {
  autoFinishStep,
  bestTarget,
  canAutoFinish,
  draw,
  isRed,
  isWon,
  move,
  newDeal,
  pickUp,
  sendToFoundation,
  type Card,
  type DrawCount,
  type Source,
  type State,
  type Suit,
  type Target,
} from '@/lib/game/solitaire'

// ── Stats kept in this browser only ─────────────────────────────────────────

type Stats = { wins: number; bestSeconds: number | null }
const STATS_KEY = 'gemSolitaire.stats'
const STATS_EVENT = 'gemsolitaire-stats'
const NO_STATS: Stats = { wins: 0, bestSeconds: null }
let statsCache: { raw: string | null; value: Stats } = { raw: null, value: NO_STATS }

function readStats(): Stats {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(STATS_KEY)
  } catch {}
  if (raw === statsCache.raw) return statsCache.value
  let value = NO_STATS
  try {
    const p = raw ? JSON.parse(raw) : null
    if (p && typeof p.wins === 'number') value = { wins: p.wins, bestSeconds: typeof p.bestSeconds === 'number' ? p.bestSeconds : null }
  } catch {}
  statsCache = { raw, value }
  return value
}
function subscribeStats(cb: () => void) {
  window.addEventListener(STATS_EVENT, cb)
  window.addEventListener('storage', cb)
  return () => {
    window.removeEventListener(STATS_EVENT, cb)
    window.removeEventListener('storage', cb)
  }
}
function recordWin(seconds: number) {
  const s = readStats()
  const next: Stats = {
    wins: s.wins + 1,
    bestSeconds: s.bestSeconds === null ? seconds : Math.min(s.bestSeconds, seconds),
  }
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(next))
  } catch {}
  window.dispatchEvent(new Event(STATS_EVENT))
}

// ── Drawing helpers ─────────────────────────────────────────────────────────

const RANKS = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']
const SUIT_CHAR: Record<Suit, string> = { S: '♠', H: '♥', D: '♦', C: '♣' }
/** Ruby for hearts and diamonds — game art, not a status color. */
const RUBY = '#b4232f'
const GAP = 8

function clock(seconds: number) {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

type Drag = { from: Source; cards: Card[]; x: number; y: number; offX: number; offY: number }
type Press = { from: Source; startX: number; startY: number; offX: number; offY: number; moved: boolean }

export default function GemSolitaire() {
  const { t } = useI18n()
  const g = t.solitaire

  const [drawCount, setDrawCount] = useState<DrawCount>(1)
  const [history, setHistory] = useState<State[]>([])
  const state = history.length ? history[history.length - 1] : null
  const [selected, setSelected] = useState<Source | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [now, setNow] = useState(0)
  const [wonSeconds, setWonSeconds] = useState<number | null>(null)
  const stats = useSyncExternalStore(subscribeStats, readStats, () => NO_STATS)

  // Card size follows the board's width.
  const boardRef = useRef<HTMLDivElement>(null)
  const [cardW, setCardW] = useState(80)
  useLayoutEffect(() => {
    const el = boardRef.current
    if (!el) return
    const measure = () => setCardW(Math.max(36, Math.floor((el.clientWidth - GAP * 6) / 7)))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const cardH = Math.round(cardW * 1.4)

  const won = state ? isWon(state) : false
  const elapsed = startedAt === null ? 0 : Math.max(0, Math.floor(((wonSeconds !== null ? startedAt + wonSeconds * 1000 : now) - startedAt) / 1000))

  // The clock ticks while a game is under way.
  useEffect(() => {
    if (startedAt === null || won) return
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [startedAt, won])

  const commit = useCallback(
    (next: State | null) => {
      if (!next) return false
      setHistory((h) => [...h, next])
      setSelected(null)
      if (startedAt === null) {
        const t0 = Date.now()
        setStartedAt(t0)
        setNow(t0)
      }
      if (isWon(next)) {
        const secs = Math.floor((Date.now() - (startedAt ?? Date.now())) / 1000)
        setWonSeconds(secs)
        recordWin(secs)
      }
      return true
    },
    [startedAt],
  )

  // Everything turned up and the stock empty: the cards go up by themselves.
  useEffect(() => {
    if (!state || !canAutoFinish(state)) return
    const id = window.setTimeout(() => commit(autoFinishStep(state)), 110)
    return () => window.clearTimeout(id)
  }, [state, commit])

  const deal = useCallback(() => {
    setHistory([newDeal(Math.floor(Math.random() * 2 ** 31), drawCount)])
    setSelected(null)
    setStartedAt(null)
    setWonSeconds(null)
  }, [drawCount])

  const undo = useCallback(() => {
    setHistory((h) => (h.length > 1 && !isWon(h[h.length - 1]) ? h.slice(0, -1) : h))
    setSelected(null)
  }, [])

  // Ctrl+Z / U = undo, N = new game.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if ((e.key === 'z' && (e.ctrlKey || e.metaKey)) || e.key === 'u') {
        e.preventDefault()
        undo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo])

  // ── Taps and drags ────────────────────────────────────────────────────────

  const press = useRef<Press | null>(null)

  const targetOf = (from: Source): Target | null =>
    from.pile === 'foundation'
      ? { pile: 'foundation', index: from.index }
      : from.pile === 'tableau'
        ? { pile: 'tableau', index: from.index }
        : null

  /** A tap on a face-up card: a held card goes there, else this card goes where it fits. */
  const tapCard = (from: Source) => {
    if (!state) return
    if (selected) {
      const to = targetOf(from)
      if (to && commit(move(state, selected, to))) return
    }
    const to = bestTarget(state, from)
    if (to && commit(move(state, from, to))) return
    // Nowhere to go: hold it so the next tap picks its place.
    setSelected(pickUp(state, from) ? from : null)
  }

  /** A tap on an empty column or a foundation pile. */
  const tapSlot = (to: Target) => {
    if (!state || !selected) return
    commit(move(state, selected, to))
  }

  const onCardDown = (e: ReactPointerEvent<HTMLDivElement>, from: Source) => {
    if (!state || won || e.button !== 0) return
    if (!pickUp(state, from)) return
    const r = e.currentTarget.getBoundingClientRect()
    press.current = { from, startX: e.clientX, startY: e.clientY, offX: e.clientX - r.left, offY: e.clientY - r.top, moved: false }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const onCardMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = press.current
    if (!p || !state) return
    if (!p.moved && Math.hypot(e.clientX - p.startX, e.clientY - p.startY) < 6) return
    p.moved = true
    const cards = pickUp(state, p.from)
    if (cards) setDrag({ from: p.from, cards, x: e.clientX, y: e.clientY, offX: p.offX, offY: p.offY })
  }

  const onCardUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = press.current
    press.current = null
    if (!p || !state) return
    if (!p.moved) {
      tapCard(p.from)
      return
    }
    setDrag(null)
    // Where was it dropped? (the dragged copy ignores the pointer)
    const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-drop]')
    const code = hit?.dataset.drop
    if (!code) return
    const index = Number(code.slice(1))
    commit(move(state, p.from, code[0] === 'f' ? { pile: 'foundation', index } : { pile: 'tableau', index }))
  }

  const onCardDouble = (from: Source) => {
    if (state) commit(sendToFoundation(state, from))
  }

  const cardEvents = (from: Source) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => onCardDown(e, from),
    onPointerMove: onCardMove,
    onPointerUp: onCardUp,
    onPointerCancel: () => {
      press.current = null
      setDrag(null)
    },
    onDoubleClick: () => onCardDouble(from),
  })

  const isDragged = (from: Source, cardIndex?: number) => {
    if (!drag) return false
    const d = drag.from
    if (d.pile !== from.pile) return false
    if (d.pile === 'waste') return true
    if (d.pile === 'foundation') return from.pile === 'foundation' && d.index === from.index
    return from.pile === 'tableau' && d.index === from.index && (cardIndex ?? 0) >= d.cardIndex
  }
  const isSelected = (from: Source, cardIndex?: number) => {
    if (!selected) return false
    if (selected.pile !== from.pile) return false
    if (selected.pile === 'waste') return true
    if (selected.pile === 'foundation') return from.pile === 'foundation' && selected.index === from.index
    return from.pile === 'tableau' && selected.index === from.index && (cardIndex ?? 0) >= selected.cardIndex
  }

  // ── Layout ────────────────────────────────────────────────────────────────

  const slot = (i: number): CSSProperties => ({ left: i * (cardW + GAP), top: 0, width: cardW, height: cardH })
  const fanDown = Math.round(cardH * 0.12)
  const fanUpWanted = Math.round(cardH * 0.27)
  const maxColH = cardH * 4.6
  const colOffsets = (col: Card[]) => {
    const downs = col.filter((c) => !c.up).length
    const ups = Math.max(0, col.length - downs - 1)
    const room = maxColH - cardH - downs * fanDown
    const fanUp = ups > 0 ? Math.max(Math.round(cardH * 0.14), Math.min(fanUpWanted, Math.floor(room / ups))) : fanUpWanted
    let y = 0
    return col.map((c) => {
      const top = y
      y += c.up ? fanUp : fanDown
      return top
    })
  }
  const tableauTop = cardH + Math.round(cardH * 0.2)
  const tallest = state ? Math.max(...state.tableau.map((col) => { const o = colOffsets(col); return o.length ? o[o.length - 1] : 0 })) : 0
  const boardH = tableauTop + Math.max(maxColH, tallest + cardH) + 4

  const wasteShown = state ? state.waste.slice(-(state.drawCount === 3 ? 3 : 1)) : []
  const wasteFan = Math.round(cardW * 0.22)

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display flex items-center gap-2 text-2xl font-bold">
          <Cards size={22} weight="bold" />
          {g.title}
        </h1>
        <p className="text-sm text-muted">{g.subtitle}</p>
      </div>

      <div className="mx-auto w-full max-w-[860px] space-y-3">
        <div className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-card p-3 text-center sm:grid-cols-5">
          <Stat label={g.moves} value={String(state?.moves ?? 0)} />
          <Stat label={g.score} value={String(state?.score ?? 0)} />
          <Stat label={g.time} value={clock(elapsed)} />
          <Stat label={g.wins} value={String(stats.wins)} />
          <Stat label={g.bestTime} value={stats.bestSeconds === null ? '—' : clock(stats.bestSeconds)} />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-xl border border-border bg-card p-1 text-sm" role="group" aria-label={g.drawLabel}>
            {([1, 3] as DrawCount[]).map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setDrawCount(n)}
                aria-pressed={drawCount === n}
                className={`rounded-lg px-3 py-1 font-semibold ${drawCount === n ? 'bg-navy text-white' : 'text-text-secondary hover:bg-background'}`}
              >
                {n === 1 ? g.draw1 : g.draw3}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={undo}
              disabled={!state || history.length < 2 || won}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-4 py-2 text-sm font-medium hover:bg-background disabled:opacity-50"
            >
              <ArrowCounterClockwise size={14} weight="bold" />
              {g.undo}
            </button>
            <button
              type="button"
              onClick={deal}
              className="inline-flex items-center gap-1 rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg"
            >
              <ArrowsClockwise size={14} weight="bold" />
              {g.newGame}
            </button>
          </div>
        </div>
        {state && state.drawCount !== drawCount ? <p className="text-xs text-muted">{g.drawNextGame}</p> : null}

        <div className="relative rounded-xl bg-navy p-3">
          <div
            ref={boardRef}
            role="application"
            aria-label={g.boardLabel}
            className="relative w-full touch-none select-none"
            style={{ height: boardH }}
            onPointerDown={(e) => {
              if (e.target === e.currentTarget) setSelected(null)
            }}
          >
            {/* Stock */}
            <button
              type="button"
              aria-label={state && state.stock.length === 0 ? g.recycle : g.stock}
              onClick={() => state && !won && commit(draw(state))}
              className="absolute"
              style={slot(0)}
            >
              {state && state.stock.length > 0 ? (
                <CardBack w={cardW} h={cardH} />
              ) : (
                <EmptySlot w={cardW} h={cardH}>
                  <ArrowsClockwise size={Math.round(cardW * 0.35)} weight="bold" />
                </EmptySlot>
              )}
            </button>

            {/* Waste: the top card only is played */}
            <div className="absolute" style={slot(1)}>
              {wasteShown.length === 0 ? <EmptySlot w={cardW} h={cardH} /> : null}
              {wasteShown.map((c, i) => {
                const isTop = i === wasteShown.length - 1
                const from: Source = { pile: 'waste' }
                return (
                  <div
                    key={c.id}
                    className="absolute top-0"
                    style={{ left: i * wasteFan, opacity: isTop && isDragged(from) ? 0 : 1, cursor: isTop ? 'grab' : 'default' }}
                    {...(isTop ? cardEvents(from) : {})}
                  >
                    <CardFace card={c} w={cardW} h={cardH} selected={isTop && isSelected(from)} />
                  </div>
                )
              })}
            </div>

            {/* Foundations */}
            {[0, 1, 2, 3].map((fi) => {
              const pile = state?.foundations[fi] ?? []
              const topCard = pile[pile.length - 1]
              const under = pile[pile.length - 2]
              const from: Source = { pile: 'foundation', index: fi }
              return (
                <div
                  key={fi}
                  data-drop={`f${fi}`}
                  aria-label={g.foundation}
                  className="absolute"
                  style={slot(3 + fi)}
                  onClick={() => !topCard && tapSlot({ pile: 'foundation', index: fi })}
                >
                  <EmptySlot w={cardW} h={cardH}>
                    <span className="font-display" style={{ fontSize: cardW * 0.32 }}>A</span>
                  </EmptySlot>
                  {under && isDragged(from) ? (
                    <div className="absolute inset-0">
                      <CardFace card={under} w={cardW} h={cardH} />
                    </div>
                  ) : null}
                  {topCard ? (
                    <div
                      className="absolute inset-0"
                      style={{ opacity: isDragged(from) ? 0 : 1, cursor: 'grab' }}
                      {...cardEvents(from)}
                    >
                      <CardFace card={topCard} w={cardW} h={cardH} selected={isSelected(from)} />
                    </div>
                  ) : null}
                </div>
              )
            })}

            {/* Tableau */}
            {(state?.tableau ?? Array.from({ length: 7 }, () => [] as Card[])).map((col, ci) => {
              const offs = colOffsets(col)
              const colH = (offs.length ? offs[offs.length - 1] : 0) + cardH
              return (
                <div
                  key={ci}
                  data-drop={`t${ci}`}
                  aria-label={g.column.replace('{n}', String(ci + 1))}
                  className="absolute"
                  style={{ left: ci * (cardW + GAP), top: tableauTop, width: cardW, height: Math.max(colH, cardH) }}
                  onClick={() => col.length === 0 && tapSlot({ pile: 'tableau', index: ci })}
                >
                  {col.length === 0 ? <EmptySlot w={cardW} h={cardH}><span className="font-display" style={{ fontSize: cardW * 0.32 }}>K</span></EmptySlot> : null}
                  {col.map((c, i) => {
                    const from: Source = { pile: 'tableau', index: ci, cardIndex: i }
                    return (
                      <div
                        key={c.id}
                        className="absolute left-0"
                        style={{ top: offs[i], opacity: isDragged(from, i) ? 0 : 1, cursor: c.up ? 'grab' : 'default' }}
                        {...(c.up ? cardEvents(from) : {})}
                      >
                        {c.up ? (
                          <CardFace card={c} w={cardW} h={cardH} selected={isSelected(from, i)} />
                        ) : (
                          <CardBack w={cardW} h={cardH} />
                        )}
                      </div>
                    )
                  })}
                </div>
              )
            })}
          </div>

          {!state || won ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-xl bg-navy/75 p-4 text-center">
              {won ? (
                <>
                  <p className="font-display text-3xl font-bold text-white">{g.won}</p>
                  <p className="text-gold">
                    {g.wonDetail
                      .replace('{moves}', String(state?.moves ?? 0))
                      .replace('{time}', clock(elapsed))
                      .replace('{score}', String(state?.score ?? 0))}
                  </p>
                </>
              ) : null}
              <button
                type="button"
                onClick={deal}
                className="inline-flex items-center gap-2 rounded-xl bg-gold px-6 py-3 font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg"
              >
                <Play size={16} weight="fill" />
                {won ? g.playAgain : g.deal}
              </button>
            </div>
          ) : null}
        </div>

        <p className="text-center text-xs text-muted">{g.howTo}</p>
      </div>

      {/* The cards being dragged follow the pointer (they ignore it, so the drop spot can be found). */}
      {drag ? (
        <div
          className="pointer-events-none fixed z-50"
          style={{ left: drag.x - drag.offX, top: drag.y - drag.offY, width: cardW }}
        >
          {drag.cards.map((c, i) => (
            <div key={c.id} className="absolute left-0" style={{ top: i * fanUpWanted }}>
              <CardFace card={c} w={cardW} h={cardH} lifted />
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs font-semibold text-muted">{label}</div>
      <div className="font-mono text-lg font-bold tabular-nums">{value}</div>
    </div>
  )
}

function CardFace({ card, w, h, selected, lifted }: { card: Card; w: number; h: number; selected?: boolean; lifted?: boolean }) {
  const color = isRed(card.suit) ? RUBY : colors.navy
  const corner = Math.max(10, Math.round(w * 0.2))
  const suit = SUIT_CHAR[card.suit]
  return (
    <div
      className={`relative overflow-hidden rounded-md border bg-white ${selected ? 'border-gold ring-2 ring-gold' : 'border-border'} ${lifted ? 'shadow-lg' : 'shadow-sm'}`}
      style={{ width: w, height: h, color }}
    >
      <div className="absolute left-1 top-0.5 flex flex-col items-center font-bold leading-none" style={{ fontSize: corner }}>
        <span>{RANKS[card.rank]}</span>
        <span style={{ fontSize: corner * 0.9 }}>{suit}</span>
      </div>
      <div className="absolute inset-0 flex items-center justify-center" style={{ fontSize: w * 0.5, paddingTop: h * 0.18 }}>
        {card.rank > 10 ? <span className="font-display font-bold" style={{ fontSize: w * 0.42 }}>{RANKS[card.rank]}</span> : suit}
      </div>
    </div>
  )
}

function CardBack({ w, h }: { w: number; h: number }) {
  return (
    <div
      className="rounded-md border border-white/20 shadow-sm"
      style={{
        width: w,
        height: h,
        background: `repeating-linear-gradient(45deg, ${colors.navy3} 0 6px, ${colors.navy2} 6px 12px)`,
        boxShadow: `inset 0 0 0 3px ${colors.navy}, inset 0 0 0 4px ${colors.gold}`,
      }}
    />
  )
}

function EmptySlot({ w, h, children }: { w: number; h: number; children?: ReactNode }) {
  return (
    <div
      className="flex items-center justify-center rounded-md border-2 border-dashed border-white/20 text-white/25"
      style={{ width: w, height: h }}
    >
      {children}
    </div>
  )
}
