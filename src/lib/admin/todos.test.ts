import { describe, expect, it } from 'vitest'
import { cleanTodo, inView, sortTodos } from './todos'

describe('cleanTodo', () => {
  const base = { title: ' Build X ', notes: '', area: ' POS ', priority: 'high', status: 'open' }
  it('trims and keeps blanks as null', () => {
    expect(cleanTodo(base)).toEqual({ ok: true, value: { title: 'Build X', notes: null, area: 'POS', priority: 'high', status: 'open' } })
  })
  it('refuses a missing title and unknown values', () => {
    expect(cleanTodo({ ...base, title: ' ' })).toEqual({ ok: false, error: 'title_required' })
    expect(cleanTodo({ ...base, priority: 'asap' })).toEqual({ ok: false, error: 'bad_priority' })
    expect(cleanTodo({ ...base, status: 'later' })).toEqual({ ok: false, error: 'bad_status' })
    expect(cleanTodo({ ...base, title: 'x'.repeat(201) })).toEqual({ ok: false, error: 'title_too_long' })
  })
})

describe('sortTodos', () => {
  it('in progress, then planned, then open; urgent first; oldest first', () => {
    const list = [
      { id: 'a', status: 'open', priority: 'normal', created_at: '2026-12-01' },
      { id: 'b', status: 'open', priority: 'urgent', created_at: '2026-12-05' },
      { id: 'c', status: 'in_progress', priority: 'low', created_at: '2026-12-09' },
      { id: 'd', status: 'done', priority: 'urgent', created_at: '2026-11-01' },
      { id: 'e', status: 'open', priority: 'normal', created_at: '2026-11-30' },
    ] as const
    expect(sortTodos(list).map((x) => x.id)).toEqual(['c', 'b', 'e', 'a', 'd'])
  })
})

describe('inView', () => {
  it('active = open, planned, in progress', () => {
    expect(inView({ status: 'planned' }, 'active')).toBe(true)
    expect(inView({ status: 'done' }, 'active')).toBe(false)
    expect(inView({ status: 'dropped' }, 'dropped')).toBe(true)
    expect(inView({ status: 'done' }, 'all')).toBe(true)
  })
})
