import { describe, expect, it } from 'vitest'
import { MENU_LINKS } from './menu-links'
import {
  addMenuDivider,
  cleanMenuLayout,
  defaultMenuLayout,
  MENU_DIVIDER,
  MENU_LABEL_MAX,
  menuLabel,
  menuRows,
  moveMenuItem,
  moveMenuItemToGroup,
  nudgeMenuItem,
  removeMenuDivider,
  resolveMenuLayout,
  type MenuBlock,
} from './menu-layout'

const keysOf = (blocks: MenuBlock[]) => blocks.flatMap((b) => [b.key, ...(b.children ?? [])])
const idx = (blocks: MenuBlock[], key: string) => blocks.findIndex((b) => b.key === key)

describe('defaultMenuLayout', () => {
  const d = defaultMenuLayout()

  it('has every menu link exactly once', () => {
    const keys = keysOf(d.blocks).filter((k) => k !== MENU_DIVIDER)
    expect(keys.sort()).toEqual(MENU_LINKS.map((l) => l.key).sort())
  })

  it('puts the Sidebar’s dividers before Sessions, System tools and Team', () => {
    for (const key of ['/sessions', '#system-tools', '/team']) {
      expect(d.blocks[idx(d.blocks, key) - 1].key).toBe(MENU_DIVIDER)
    }
    expect(d.blocks.filter((b) => b.key === MENU_DIVIDER)).toHaveLength(3)
  })

  it('keeps the police report under Pawns', () => {
    expect(d.blocks.find((b) => b.key === '#pawns')?.children).toContain('/reports/police-report')
  })
})

describe('resolveMenuLayout', () => {
  it('gives the default for nothing or junk', () => {
    const d = defaultMenuLayout()
    expect(resolveMenuLayout(null)).toEqual(d)
    expect(resolveMenuLayout('x')).toEqual(d)
    expect(resolveMenuLayout({ blocks: 'no' })).toEqual(d)
  })

  it('drops unknown keys and repeats, and never nests a group', () => {
    const r = resolveMenuLayout({
      blocks: [
        { key: '/settings' },
        { key: '/settings' },
        { key: 'javascript:alert(1)' },
        { key: '#pawns', children: ['/pawn', '#repair', '/nope', '/pawn'] },
      ],
    })
    // The saved order holds: Settings before Pawns (Dashboard, missing, goes first).
    expect(idx(r.blocks, '/settings')).toBeLessThan(idx(r.blocks, '#pawns'))
    expect(r.blocks[0]).toEqual({ key: '/dashboard' })
    expect(r.blocks.filter((b) => b.key === '/settings')).toHaveLength(1)
    const pawnKids = r.blocks.find((b) => b.key === '#pawns')!.children!
    expect(pawnKids.filter((k) => k === '/pawn')).toHaveLength(1)
    expect(pawnKids).not.toContain('#repair')
    expect(pawnKids).not.toContain('/nope')
    expect(keysOf(r.blocks)).not.toContain('javascript:alert(1)')
    // #repair stays a group at the top.
    expect(r.blocks.find((b) => b.key === '#repair')?.children).toBeDefined()
  })

  it('puts back every link a saved layout lacks (a link added later)', () => {
    const r = resolveMenuLayout({ blocks: [{ key: '/settings' }, { key: '#pawns', children: ['/pawn'] }] })
    const keys = keysOf(r.blocks).filter((k) => k !== MENU_DIVIDER)
    expect(keys.sort()).toEqual(MENU_LINKS.map((l) => l.key).sort())
    // A missing child goes back into its default group, after its default sibling.
    const pawns = r.blocks.find((b) => b.key === '#pawns')!.children!
    expect(pawns.indexOf('/buy/new')).toBeGreaterThan(pawns.indexOf('/pawn'))
    expect(pawns[0]).toBe('/pawn/new')
  })

  it('keeps a link moved out of its group where it was put', () => {
    const d = defaultMenuLayout()
    const moved = moveMenuItemToGroup(d.blocks, { block: idx(d.blocks, '#pawns'), child: 4 }, null)
    const r = resolveMenuLayout({ blocks: moved })
    expect(r.blocks.find((b) => b.key === '#pawns')?.children).not.toContain('/reports/police-report')
    expect(r.blocks.some((b) => b.key === '/reports/police-report')).toBe(true)
  })

  it('never keeps two dividers in a row', () => {
    const r = resolveMenuLayout({ blocks: [{ key: '/dashboard' }, { key: MENU_DIVIDER }, { key: MENU_DIVIDER }, { key: '/customers' }] })
    expect(r.blocks.slice(0, 3).map((b) => b.key)).toEqual(['/dashboard', MENU_DIVIDER, '/customers'])
  })

  it('cleans labels: known links only, trimmed, cut to the limit, blanks dropped', () => {
    const r = resolveMenuLayout({
      blocks: [],
      labels: {
        '/pawn': { en: '  Tickets  ', es: '' },
        '/nope': { en: 'x' },
        '/settings': { en: 'a'.repeat(99) },
        '/team': { en: '   ' },
      },
    })
    expect(r.labels['/pawn']).toEqual({ en: 'Tickets' })
    expect(r.labels['/nope']).toBeUndefined()
    expect(r.labels['/settings'].en).toHaveLength(MENU_LABEL_MAX)
    expect(r.labels['/team']).toBeUndefined()
    expect(menuLabel(r, '/pawn', 'en')).toBe('Tickets')
    expect(menuLabel(r, '/pawn', 'es')).toBeUndefined()
  })
})

describe('cleanMenuLayout', () => {
  it('is null for the default (so later default changes reach the store)', () => {
    expect(cleanMenuLayout(defaultMenuLayout())).toBeNull()
    expect(cleanMenuLayout(undefined)).toBeNull()
  })

  it('keeps a changed order or a label', () => {
    const d = defaultMenuLayout()
    expect(cleanMenuLayout({ ...d, blocks: nudgeMenuItem(d.blocks, { block: 0 }, 1) })).not.toBeNull()
    expect(cleanMenuLayout({ ...d, labels: { '/pawn': { en: 'Tickets' } } })).not.toBeNull()
  })
})

describe('moving rows', () => {
  const d = defaultMenuLayout().blocks
  const pawns = idx(d, '#pawns')
  const tools = idx(d, '#system-tools')

  it('moves a link into another group, before the row it is dropped on', () => {
    const next = moveMenuItem(d, { block: pawns, child: 4 }, { block: tools, child: 0 })
    expect(next[pawns].children).not.toContain('/reports/police-report')
    expect(next[tools].children?.[0]).toBe('/reports/police-report')
    expect(d[pawns].children).toContain('/reports/police-report') // input untouched
  })

  it('moves a link down within its group', () => {
    const next = moveMenuItem(d, { block: pawns, child: 0 }, { block: pawns, child: 2 })
    expect(next[pawns].children?.slice(0, 2)).toEqual(['/pawn', '/pawn/new'])
  })

  it('moves a top row down past a group', () => {
    // Default order: Dashboard, Customers, the Messaging group, the Sales CRM group, …
    const next = moveMenuItem(d, { block: 0 }, { block: 3 })
    expect(next.map((b) => b.key).slice(0, 4)).toEqual(['/customers', '#messaging', '/dashboard', '#clienteling'])
  })

  it('refuses a group or a divider inside a group', () => {
    expect(moveMenuItem(d, { block: pawns }, { block: tools, child: 0 })).toBe(d)
    const div = idx(d, MENU_DIVIDER)
    expect(moveMenuItem(d, { block: div }, { block: tools, child: 0 })).toBe(d)
  })

  it('nudges within its neighbours and stops at the ends', () => {
    expect(nudgeMenuItem(d, { block: 0 }, -1)).toBe(d)
    expect(nudgeMenuItem(d, { block: 0 }, 1).map((b) => b.key).slice(0, 2)).toEqual(['/customers', '/dashboard'])
    const up = nudgeMenuItem(d, { block: pawns, child: 1 }, -1)
    expect(up[pawns].children?.slice(0, 2)).toEqual(['/pawn', '/pawn/new'])
  })

  it('moves a link to a group’s end, or out to just under its group', () => {
    const into = moveMenuItemToGroup(d, { block: 0 }, '#pawns')
    expect(into.find((b) => b.key === '#pawns')?.children?.at(-1)).toBe('/dashboard')
    expect(into.some((b) => b.key === '/dashboard' && !b.children)).toBe(false)
    const out = moveMenuItemToGroup(d, { block: pawns, child: 0 }, null)
    expect(out[pawns + 1]).toEqual({ key: '/pawn/new' })
    expect(moveMenuItemToGroup(d, { block: pawns }, null)).toBe(d)
  })

  it('adds and removes dividers', () => {
    const added = addMenuDivider(d)
    expect(added.at(-1)?.key).toBe(MENU_DIVIDER)
    expect(addMenuDivider(added)).toBe(added)
    expect(removeMenuDivider(added, added.length - 1)).toHaveLength(d.length)
    expect(removeMenuDivider(d, 0)).toBe(d)
  })
})

describe('menuRows', () => {
  it('gives a moved link its new group', () => {
    const d = defaultMenuLayout()
    const blocks = moveMenuItem(d.blocks, { block: idx(d.blocks, '#pawns'), child: 4 }, { block: idx(d.blocks, '#system-tools'), child: 0 })
    const row = menuRows({ ...d, blocks }).find((r) => r.kind === 'link' && r.key === '/reports/police-report')
    expect(row).toEqual({ kind: 'link', key: '/reports/police-report', group: 'tools', child: true, isGroup: false })
  })

  it('draws a top link without a group, and dividers', () => {
    const rows = menuRows(defaultMenuLayout())
    expect(rows[0]).toEqual({ kind: 'link', key: '/dashboard', child: false, isGroup: false })
    expect(rows.filter((r) => r.kind === 'divider')).toHaveLength(3)
  })
})
