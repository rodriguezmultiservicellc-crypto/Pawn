import { describe, expect, it } from 'vitest'
import {
  autoFinishStep,
  bestTarget,
  canAutoFinish,
  draw,
  isWon,
  move,
  newDeal,
  sendToFoundation,
  type Card,
  type State,
  type Suit,
} from './solitaire'

const c = (suit: Suit, rank: number, up = true, id = rank * 10 + 'SHDC'.indexOf(suit)): Card => ({ id, suit, rank, up })

const empty = (over: Partial<State> = {}): State => ({
  stock: [],
  waste: [],
  foundations: [[], [], [], []],
  tableau: [[], [], [], [], [], [], []],
  drawCount: 1,
  moves: 0,
  score: 0,
  ...over,
})

describe('newDeal', () => {
  it('deals 1…7 with the top card up and 24 in the stock', () => {
    const s = newDeal(42)
    expect(s.tableau.map((col) => col.length)).toEqual([1, 2, 3, 4, 5, 6, 7])
    s.tableau.forEach((col) => {
      expect(col[col.length - 1].up).toBe(true)
      expect(col.slice(0, -1).every((x) => !x.up)).toBe(true)
    })
    expect(s.stock).toHaveLength(24)
    const ids = new Set([...s.stock, ...s.tableau.flat()].map((x) => x.id))
    expect(ids.size).toBe(52)
  })

  it('the same seed deals the same game', () => {
    expect(newDeal(7)).toEqual(newDeal(7))
    expect(newDeal(7)).not.toEqual(newDeal(8))
  })
})

describe('move', () => {
  it('builds down in alternating colors and turns the card left behind', () => {
    const s = empty({
      tableau: [[c('S', 4, false), c('H', 6)], [c('C', 7)], [], [], [], [], []],
    })
    const next = move(s, { pile: 'tableau', index: 0, cardIndex: 1 }, { pile: 'tableau', index: 1 })!
    expect(next.tableau[1].map((x) => x.rank)).toEqual([7, 6])
    expect(next.tableau[0][0].up).toBe(true)
    expect(next.score).toBe(5)
    expect(next.moves).toBe(1)
    // Same color refused.
    expect(move(empty({ tableau: [[c('C', 6)], [c('S', 7)], [], [], [], [], []] }), { pile: 'tableau', index: 0, cardIndex: 0 }, { pile: 'tableau', index: 1 })).toBeNull()
  })

  it('only a King goes on an empty column', () => {
    const s = empty({ waste: [c('H', 12)], tableau: [[], [], [], [], [], [], []] })
    expect(move(s, { pile: 'waste' }, { pile: 'tableau', index: 0 })).toBeNull()
    const k = empty({ waste: [c('H', 13)] })
    expect(move(k, { pile: 'waste' }, { pile: 'tableau', index: 0 })!.tableau[0]).toHaveLength(1)
  })

  it('moves a whole run', () => {
    const s = empty({
      tableau: [[c('C', 9), c('H', 8), c('S', 7)], [c('S', 9)], [], [], [], [], []],
    })
    const next = move(s, { pile: 'tableau', index: 0, cardIndex: 1 }, { pile: 'tableau', index: 1 })!
    expect(next.tableau[1].map((x) => x.rank)).toEqual([9, 8, 7])
    expect(next.tableau[0].map((x) => x.rank)).toEqual([9])
  })

  it('foundations build up by suit from the Ace', () => {
    const s = empty({ waste: [c('H', 2)], foundations: [[c('H', 1)], [], [], []] })
    expect(move(s, { pile: 'waste' }, { pile: 'foundation', index: 0 })!.foundations[0]).toHaveLength(2)
    expect(move(s, { pile: 'waste' }, { pile: 'foundation', index: 1 })).toBeNull()
    expect(move(empty({ waste: [c('S', 2)], foundations: [[c('H', 1)], [], [], []] }), { pile: 'waste' }, { pile: 'foundation', index: 0 })).toBeNull()
  })

  it('does not touch the state it was given', () => {
    const s = empty({ waste: [c('H', 1)] })
    const before = JSON.stringify(s)
    move(s, { pile: 'waste' }, { pile: 'foundation', index: 0 })
    expect(JSON.stringify(s)).toBe(before)
  })
})

describe('draw', () => {
  it('turns 1 or 3 and takes the waste back when the stock is empty', () => {
    const s = empty({ stock: [c('S', 1, false), c('S', 2, false), c('S', 3, false), c('S', 4, false)] })
    const one = draw(s)!
    expect(one.waste.map((x) => x.rank)).toEqual([4])
    expect(one.waste[0].up).toBe(true)
    const three = draw({ ...s, drawCount: 3 })!
    expect(three.waste.map((x) => x.rank)).toEqual([4, 3, 2])
    expect(three.stock).toHaveLength(1)

    const back = draw(empty({ waste: [c('S', 1), c('S', 2)], score: 150 }))!
    expect(back.stock.map((x) => x.rank)).toEqual([2, 1])
    expect(back.stock.every((x) => !x.up)).toBe(true)
    expect(back.score).toBe(50)
    expect(draw(empty())).toBeNull()
  })
})

describe('helpers', () => {
  it('sendToFoundation finds the suit pile or an empty one for an Ace', () => {
    const s = empty({ waste: [c('D', 1)], foundations: [[c('H', 1)], [], [], []] })
    expect(sendToFoundation(s, { pile: 'waste' })!.foundations[1].map((x) => x.suit)).toEqual(['D'])
  })

  it('bestTarget prefers the foundation, then the first column that fits', () => {
    const s = empty({ waste: [c('H', 6)], tableau: [[c('H', 7)], [c('S', 7)], [], [], [], [], []] })
    expect(bestTarget(s, { pile: 'waste' })).toEqual({ pile: 'tableau', index: 1 })
  })

  it('finishes a game whose cards are all up', () => {
    let s: State = empty({
      foundations: SUITS_FULL(12),
      tableau: [[c('S', 13)], [c('H', 13)], [c('D', 13)], [c('C', 13)], [], [], []],
    })
    expect(canAutoFinish(s)).toBe(true)
    for (let i = 0; i < 4; i++) s = autoFinishStep(s)!
    expect(isWon(s)).toBe(true)
    expect(canAutoFinish(s)).toBe(false)
  })
})

function SUITS_FULL(upTo: number): Card[][] {
  return (['S', 'H', 'D', 'C'] as Suit[]).map((suit) => Array.from({ length: upTo }, (_, i) => c(suit, i + 1)))
}
