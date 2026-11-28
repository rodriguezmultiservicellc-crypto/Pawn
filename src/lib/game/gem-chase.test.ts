import { describe, expect, it } from 'vitest'
import {
  COIN_POINTS,
  COLS,
  KEY_POINTS,
  MAZE_ROWS,
  ROWS,
  THIEF_POINTS,
  keySeconds,
  moverPos,
  newGame,
  reachableFromStart,
  stepGame,
  type GameState,
} from './gem-chase'

const fixedRand = () => 0.5

function playing(): GameState {
  const s = newGame()
  stepGame(s, 2.01, fixedRand) // past "Ready"
  expect(s.phase).toBe('playing')
  return s
}

describe('maze', () => {
  it('every row is the same width and mirrors left to right', () => {
    for (const row of MAZE_ROWS) {
      expect(row.length).toBe(COLS)
      expect([...row].reverse().join('').replace('P', '.')).toBe(row.replace('P', '.'))
    }
  })

  it('every coin and key can be reached by the player', () => {
    const reach = reachableFromStart()
    for (let y = 0; y < ROWS; y++)
      for (let x = 0; x < COLS; x++)
        if (MAZE_ROWS[y][x] === '.' || MAZE_ROWS[y][x] === 'o')
          expect(reach.has(`${x},${y}`), `${x},${y}`).toBe(true)
  })

  it('the player can never reach the thieves’ house', () => {
    const reach = reachableFromStart()
    for (let y = 0; y < ROWS; y++)
      for (let x = 0; x < COLS; x++)
        if (MAZE_ROWS[y][x] === 'T' || MAZE_ROWS[y][x] === '-')
          expect(reach.has(`${x},${y}`)).toBe(false)
  })
})

describe('play', () => {
  it('waits on Ready, then plays', () => {
    const s = newGame()
    stepGame(s, 1, fixedRand)
    expect(s.phase).toBe('ready')
    stepGame(s, 1.1, fixedRand)
    expect(s.phase).toBe('playing')
  })

  it('collecting a coin scores it once', () => {
    const s = playing()
    s.thieves = []
    s.wanted = 'left'
    const before = s.remaining
    stepGame(s, 0.3, fixedRand) // two tiles
    expect(s.score).toBeGreaterThanOrEqual(COIN_POINTS)
    expect(s.score % COIN_POINTS).toBe(0)
    expect(before - s.remaining).toBe(s.score / COIN_POINTS)
  })

  it('stops at a wall instead of going through it', () => {
    const s = playing()
    s.thieves = []
    s.wanted = 'down'
    stepGame(s, 2, fixedRand)
    // Below the start is a wall: the player has not moved.
    expect(moverPos(s.player)).toEqual({ x: 10, y: 15 })
  })

  it('a vault key scares the thieves; catching one doubles each time', () => {
    const s = playing()
    s.player = { x: 2, y: 15, dir: null, p: 0 }
    s.pickups[15][2] = null
    s.wanted = 'left'
    stepGame(s, 0.2, fixedRand)
    expect(s.score).toBe(KEY_POINTS)
    expect(s.scared).toBeGreaterThan(keySeconds(1) - 0.2)
    const outside = s.thieves.find((t) => t.id === 0)!
    expect(outside.mode).toBe('scared')

    // Put two scared thieves on the player.
    const p = s.player
    for (const t of s.thieves.slice(0, 2)) {
      t.mode = 'scared'
      t.x = p.x
      t.y = p.y
      t.dir = null
      t.p = 0
    }
    s.player.dir = null
    s.wanted = null
    const score = s.score
    stepGame(s, 0.01, fixedRand)
    expect(s.score - score).toBe(THIEF_POINTS + THIEF_POINTS * 2)
    expect(s.thieves[0].mode).toBe('eaten')
  })

  it('touching a thief costs a life; the last one ends the game', () => {
    const s = playing()
    s.lives = 1
    const t = s.thieves[0]
    t.mode = 'chase'
    t.x = s.player.x
    t.y = s.player.y
    t.dir = null
    stepGame(s, 0.01, fixedRand)
    expect(s.phase).toBe('dying')
    expect(s.lives).toBe(0)
    stepGame(s, 2, fixedRand)
    expect(s.phase).toBe('over')
  })

  it('clearing every coin goes to the next level with a full maze', () => {
    const s = playing()
    s.thieves = []
    for (const row of s.pickups) row.fill(null)
    s.pickups[15][9] = 'coin'
    s.remaining = 1
    s.wanted = 'left'
    stepGame(s, 0.3, fixedRand)
    expect(s.phase).toBe('cleared')
    stepGame(s, 2.1, fixedRand)
    expect(s.level).toBe(2)
    expect(s.phase).toBe('ready')
    expect(s.remaining).toBeGreaterThan(100)
  })

  it('thieves leave the house and keep moving without getting stuck', () => {
    const s = playing()
    s.lives = 1000
    s.player = { x: 10, y: 15, dir: null, p: 0 }
    for (let i = 0; i < 20 * 60; i++) {
      stepGame(s, 1 / 60, Math.random)
      if (s.phase !== 'playing') {
        s.phase = 'playing'
        s.timer = 0
      }
    }
    expect(s.thieves.filter((t) => t.mode === 'house')).toHaveLength(0)
  })
})
