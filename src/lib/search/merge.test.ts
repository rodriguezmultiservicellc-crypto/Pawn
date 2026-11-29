import { describe, expect, it } from 'vitest'
import { containsPattern, mergeNewest } from './merge'

describe('containsPattern', () => {
  it('wraps the word and escapes like wildcards', () => {
    expect(containsPattern('PT-0156')).toBe('%PT-0156%')
    expect(containsPattern('50%_off\\')).toBe('%50\\%\\_off\\\\%')
  })
  it('drops PostgREST filter syntax', () => {
    expect(containsPattern('(813),389')).toBe('%813389%')
  })
})

describe('mergeNewest', () => {
  it('keeps each row once, the first list winning, newest first', () => {
    const a = [{ id: '1', created_at: '2026-11-01', from: 'a' }, { id: '2', created_at: '2026-11-03', from: 'a' }]
    const b = [{ id: '2', created_at: '2026-11-03', from: 'b' }, { id: '3', created_at: '2026-11-02', from: 'b' }]
    expect(mergeNewest(a, b).map((r) => `${r.id}${r.from}`)).toEqual(['2a', '3b', '1a'])
  })
})
