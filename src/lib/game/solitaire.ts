/**
 * Gem Solitaire (Eddy, 2026-12-08) — the rules of a classic seven-column
 * patience game, pure and tested. The page (/tools/solitaire) only draws a
 * State and calls these. Nothing is saved to the database.
 *
 * - 7 tableau columns dealt 1…7, top card face up; 24 cards in the stock.
 * - Tableau builds DOWN in alternating colors; an empty column takes a King.
 * - Foundations build UP by suit from the Ace.
 * - The stock turns 1 or 3 cards to the waste; an empty stock takes the waste
 *   back (unlimited passes).
 * Every move returns a NEW state (the page keeps the old ones for Undo), or
 * null when the move is not allowed.
 */

export type Suit = 'S' | 'H' | 'D' | 'C'
export const SUITS: Suit[] = ['S', 'H', 'D', 'C']

export type Card = { id: number; suit: Suit; rank: number; up: boolean }

export type DrawCount = 1 | 3

export type State = {
  stock: Card[] // last = top
  waste: Card[] // last = top
  foundations: Card[][] // 4
  tableau: Card[][] // 7
  drawCount: DrawCount
  moves: number
  score: number
}

/** Where cards come from. */
export type Source =
  | { pile: 'waste' }
  | { pile: 'foundation'; index: number }
  | { pile: 'tableau'; index: number; cardIndex: number }

/** Where cards go. */
export type Target = { pile: 'foundation'; index: number } | { pile: 'tableau'; index: number }

// Scoring (a common table): to the foundation +10, waste to a column +5,
// turning a column's card up +5, back off a foundation −15, the waste taken
// back with Draw 1 −100. Never below 0.
const PTS = { toFoundation: 10, wasteToTableau: 5, flip: 5, offFoundation: -15, recycle: -100 }

export const isRed = (s: Suit) => s === 'H' || s === 'D'

/** A small seeded generator, so a deal can be replayed and tested. */
function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function newDeal(seed: number, drawCount: DrawCount = 1): State {
  const deck: Card[] = []
  let id = 0
  for (const suit of SUITS) for (let rank = 1; rank <= 13; rank++) deck.push({ id: id++, suit, rank, up: false })
  const rnd = mulberry32(seed)
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[deck[i], deck[j]] = [deck[j], deck[i]]
  }
  const tableau: Card[][] = []
  for (let c = 0; c < 7; c++) {
    const col = deck.splice(0, c + 1)
    col[col.length - 1] = { ...col[col.length - 1], up: true }
    tableau.push(col)
  }
  return { stock: deck, waste: [], foundations: [[], [], [], []], tableau, drawCount, moves: 0, score: 0 }
}

const top = <T,>(a: T[]): T | undefined => a[a.length - 1]

export function canPlaceOnTableau(card: Card, column: Card[]): boolean {
  const t = top(column)
  if (!t) return card.rank === 13
  return t.up && isRed(t.suit) !== isRed(card.suit) && t.rank === card.rank + 1
}

export function canPlaceOnFoundation(card: Card, foundation: Card[]): boolean {
  const t = top(foundation)
  if (!t) return card.rank === 1
  return t.suit === card.suit && card.rank === t.rank + 1
}

/** The cards a source would move (a run from a column), or null. */
export function pickUp(s: State, from: Source): Card[] | null {
  if (from.pile === 'waste') {
    const c = top(s.waste)
    return c ? [c] : null
  }
  if (from.pile === 'foundation') {
    const c = top(s.foundations[from.index] ?? [])
    return c ? [c] : null
  }
  const col = s.tableau[from.index]
  if (!col || from.cardIndex < 0 || from.cardIndex >= col.length) return null
  const run = col.slice(from.cardIndex)
  if (!run.every((c) => c.up)) return null
  // A run must itself be in sequence (always true for cards turned up by play).
  for (let i = 1; i < run.length; i++) {
    if (isRed(run[i].suit) === isRed(run[i - 1].suit) || run[i].rank !== run[i - 1].rank - 1) return null
  }
  return run
}

function clampScore(n: number) {
  return Math.max(0, n)
}

/** Move the cards at `from` to `to`; null when not allowed. */
export function move(s: State, from: Source, to: Target): State | null {
  const cards = pickUp(s, from)
  if (!cards) return null
  if (from.pile !== 'waste' && from.pile === to.pile && from.index === to.index) return null
  if (to.pile === 'foundation') {
    const f = s.foundations[to.index]
    if (!f || cards.length !== 1 || !canPlaceOnFoundation(cards[0], f)) return null
  } else {
    const col = s.tableau[to.index]
    if (!col || !canPlaceOnTableau(cards[0], col)) return null
  }

  const next: State = {
    ...s,
    stock: s.stock,
    waste: [...s.waste],
    foundations: s.foundations.map((f) => [...f]),
    tableau: s.tableau.map((c) => [...c]),
    moves: s.moves + 1,
  }
  let score = s.score

  // Take them off the source.
  if (from.pile === 'waste') next.waste.pop()
  else if (from.pile === 'foundation') {
    next.foundations[from.index].pop()
    score += PTS.offFoundation
  } else {
    const col = next.tableau[from.index]
    col.splice(from.cardIndex)
    const t = top(col)
    if (t && !t.up) {
      col[col.length - 1] = { ...t, up: true }
      score += PTS.flip
    }
  }

  // Put them on the target.
  if (to.pile === 'foundation') {
    next.foundations[to.index].push(cards[0])
    if (from.pile !== 'foundation') score += PTS.toFoundation
  } else {
    next.tableau[to.index].push(...cards)
    if (from.pile === 'waste') score += PTS.wasteToTableau
  }

  next.score = clampScore(score)
  return next
}

/** Turn cards from the stock, or take the waste back when the stock is empty. */
export function draw(s: State): State | null {
  if (s.stock.length === 0) {
    if (s.waste.length === 0) return null
    return {
      ...s,
      stock: [...s.waste].reverse().map((c) => ({ ...c, up: false })),
      waste: [],
      moves: s.moves + 1,
      score: clampScore(s.score + (s.drawCount === 1 ? PTS.recycle : 0)),
    }
  }
  const n = Math.min(s.drawCount, s.stock.length)
  const stock = s.stock.slice(0, s.stock.length - n)
  const turned = s.stock
    .slice(s.stock.length - n)
    .reverse()
    .map((c) => ({ ...c, up: true }))
  return { ...s, stock, waste: [...s.waste, ...turned], moves: s.moves + 1 }
}

/** The foundation a single card can go to, or null. */
export function foundationFor(s: State, card: Card): number | null {
  // Its own suit's pile first, then an empty one for an Ace.
  const own = s.foundations.findIndex((f) => f.length > 0 && f[0].suit === card.suit)
  if (own >= 0) return canPlaceOnFoundation(card, s.foundations[own]) ? own : null
  if (card.rank !== 1) return null
  const empty = s.foundations.findIndex((f) => f.length === 0)
  return empty >= 0 ? empty : null
}

/** Send the card at `from` to its foundation (double-click); null when it can't go. */
export function sendToFoundation(s: State, from: Source): State | null {
  const cards = pickUp(s, from)
  if (!cards || cards.length !== 1 || from.pile === 'foundation') return null
  const f = foundationFor(s, cards[0])
  return f === null ? null : move(s, from, { pile: 'foundation', index: f })
}

/** The first column (left to right) a pick-up fits, the foundation first for one card. */
export function bestTarget(s: State, from: Source): Target | null {
  const cards = pickUp(s, from)
  if (!cards) return null
  if (cards.length === 1 && from.pile !== 'foundation') {
    const f = foundationFor(s, cards[0])
    if (f !== null) return { pile: 'foundation', index: f }
  }
  for (let i = 0; i < 7; i++) {
    if (from.pile === 'tableau' && from.index === i) continue
    // Never shuffle a King that already heads a column into another empty one.
    if (from.pile === 'tableau' && from.cardIndex === 0 && s.tableau[i].length === 0) continue
    if (canPlaceOnTableau(cards[0], s.tableau[i])) return { pile: 'tableau', index: i }
  }
  return null
}

export function isWon(s: State): boolean {
  return s.foundations.every((f) => f.length === 13)
}

/** Every card is turned up and nothing waits in the stock: the rest plays itself. */
export function canAutoFinish(s: State): boolean {
  return !isWon(s) && s.stock.length === 0 && s.waste.length === 0 && s.tableau.every((c) => c.every((x) => x.up))
}

/** One step of the auto-finish: the lowest card that can go up. */
export function autoFinishStep(s: State): State | null {
  const options: { from: Source; rank: number }[] = []
  s.tableau.forEach((col, i) => {
    const c = top(col)
    if (c && foundationFor(s, c) !== null) options.push({ from: { pile: 'tableau', index: i, cardIndex: col.length - 1 }, rank: c.rank })
  })
  const w = top(s.waste)
  if (w && foundationFor(s, w) !== null) options.push({ from: { pile: 'waste' }, rank: w.rank })
  if (options.length === 0) return null
  options.sort((a, b) => a.rank - b.rank)
  return sendToFoundation(s, options[0].from)
}
