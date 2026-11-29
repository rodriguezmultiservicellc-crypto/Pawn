import { describe, expect, it } from 'vitest'
import { cleanNumber, costGroup, splitCents, toScaled, type ReceiptGroupInput, type ReceiptPieceInput } from './receiving'

const piece = (p: Partial<ReceiptPieceInput>): ReceiptPieceInput => ({
  description: 'Chain',
  category: 'chain',
  weight: '',
  qty: '',
  listPrice: '',
  ...p,
})
const group = (g: Partial<ReceiptGroupInput>): ReceiptGroupInput => ({
  pricing: 'piece',
  rate: '10',
  groupGrams: '',
  metal: 'gold',
  karat: '14',
  pieces: [piece({})],
  ...g,
})
const costs = (g: ReceiptGroupInput) => {
  const r = costGroup(g)
  if (!r.ok) throw new Error(r.error)
  return r.items.map((i) => i.cost)
}

describe('toScaled', () => {
  it('reads up to 4 places and rounds the 5th like ROUND(x, 4)', () => {
    expect(toScaled('3.2')).toBe(BigInt(32000))
    expect(toScaled('.5')).toBe(BigInt(5000))
    expect(toScaled('1.00005')).toBe(BigInt(10001))
    expect(toScaled('-1')).toBeNull()
    expect(toScaled('abc')).toBeNull()
    expect(toScaled('')).toBeNull()
  })
})

describe('cleanNumber', () => {
  it('reads what a clerk types: units, $ and thousands commas', () => {
    expect(cleanNumber('1.2g')).toBe('1.2')
    expect(cleanNumber('1.2 g')).toBe('1.2')
    expect(cleanNumber('800 grams')).toBe('800')
    expect(cleanNumber('$70.00')).toBe('70.00')
    expect(cleanNumber('1,200.50')).toBe('1200.50')
    expect(cleanNumber('  ')).toBe('')
    expect(cleanNumber('abc')).toBeNull()
    expect(cleanNumber('1.2kg')).toBeNull()
    expect(toScaled('1.2g')).toBe(BigInt(12000))
  })
})

describe('splitCents', () => {
  it('adds up exactly, extra cents to the largest remainders', () => {
    expect(splitCents(BigInt(1000), [BigInt(1), BigInt(1), BigInt(1)])).toEqual([BigInt(334), BigInt(333), BigInt(333)])
    expect(splitCents(BigInt(825000), [BigInt(1000000), BigInt(500000)])).toEqual([BigInt(550000), BigInt(275000)])
  })
})

describe('costGroup', () => {
  it('per piece: every copy costs the rate', () => {
    expect(costs(group({ rate: '25', pieces: [piece({ qty: '3' })] }))).toEqual([25, 25, 25])
  })

  it('per gram: weight x rate to the cent, half up (not a float)', () => {
    expect(costs(group({ pricing: 'gram', rate: '55.5', pieces: [piece({ weight: '3.2' })] }))).toEqual([177.6])
    // 1.005 x 1 would be 1.00 in floats; ROUND(1.005, 2) is 1.01.
    expect(costs(group({ pricing: 'gram', rate: '1', pieces: [piece({ weight: '1.005' })] }))).toEqual([1.01])
  })

  it('per gram needs every piece weighed', () => {
    expect(costGroup(group({ pricing: 'gram', pieces: [piece({})] }))).toEqual({ ok: false, error: 'weightRequired', piece: 0 })
  })

  it('group by gram: split by weight, adds up to the group cost', () => {
    const r = costGroup(
      group({
        pricing: 'group_gram',
        rate: '55',
        groupGrams: '150',
        pieces: [piece({ weight: '18.2' }), piece({ weight: '14.9' }), piece({ weight: '116.9' })],
      }),
    )
    expect(r.ok && r.cost).toBe(8250)
    expect(r.ok && r.items.map((i) => i.cost)).toEqual([1001, 819.5, 6429.5])
    expect(r.ok && r.weighedGrams).toBe(150)
  })

  it('group by gram without piece weights: equal shares', () => {
    expect(costs(group({ pricing: 'group_gram', rate: '10', groupGrams: '10', pieces: [piece({ qty: '3' })] }))).toEqual([
      33.34, 33.33, 33.33,
    ])
  })

  it('leaves out a blank spare row (Eddy, 2026-11-29: "1.2g" + an empty row)', () => {
    const r = costGroup(
      group({
        pricing: 'group_gram',
        rate: '70.00',
        groupGrams: '800',
        pieces: [piece({ description: 'Diamond Ring', weight: '1.2g', listPrice: '200.00' }), piece({ description: '' })],
      }),
    )
    expect(r.ok && r.items.map((i) => [i.piece, i.cost])).toEqual([[0, 56000]])
  })

  it('refuses a group with nothing to price', () => {
    expect(costGroup(group({ rate: '' }))).toEqual({ ok: false, error: 'rate' })
    expect(costGroup(group({ pricing: 'group_gram', groupGrams: '' }))).toEqual({ ok: false, error: 'groupGrams' })
    expect(costGroup(group({ pieces: [piece({ description: ' ', weight: '2' })] }))).toEqual({ ok: false, error: 'description', piece: 0 })
    expect(costGroup(group({ pieces: [piece({ description: ' ' })] }))).toEqual({ ok: false, error: 'noPieces' })
    expect(costGroup(group({ pieces: [piece({ qty: '0' })] }))).toEqual({ ok: false, error: 'qty', piece: 0 })
    expect(costGroup(group({ pieces: [] }))).toEqual({ ok: false, error: 'noPieces' })
  })
})
