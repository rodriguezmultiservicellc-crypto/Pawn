import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { en } from '@/lib/i18n/en'
import { es } from '@/lib/i18n/es'
import {
  cleanHiddenLinks,
  isMenuLinkHidden,
  MENU_GROUP_KEY,
  MENU_LINKS,
  MENU_LINKS_NOT_PER_STORE,
  menuLinkModuleOn,
} from './menu-links'

const sidebar = readFileSync(resolve(__dirname, '../../components/layout/Sidebar.tsx'), 'utf8')

describe('MENU_LINKS follows the Sidebar', () => {
  // Every `href: '…'` the Sidebar's item list writes.
  const hrefs = new Set([...sidebar.matchAll(/href: '([^']+)'/g)].map((m) => m[1]))

  it('has every Sidebar link (add a new link here when you add it there)', () => {
    const known = new Set([...MENU_LINKS.map((l) => l.key), ...MENU_LINKS_NOT_PER_STORE])
    expect([...hrefs].filter((h) => !known.has(h))).toEqual([])
  })

  it('has no link the Sidebar no longer has', () => {
    expect(MENU_LINKS.map((l) => l.key).filter((k) => !hrefs.has(k))).toEqual([])
  })

  it('has each key once', () => {
    const keys = MENU_LINKS.map((l) => l.key)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('has a label in both languages', () => {
    for (const l of MENU_LINKS) {
      expect(typeof en.nav[l.label], `en.nav.${l.label}`).toBe('string')
      expect(typeof (es.nav as Record<string, unknown>)[l.label], `es.nav.${l.label}`).toBe('string')
    }
  })

  it('has one row per group, and it is the group key', () => {
    for (const [group, key] of Object.entries(MENU_GROUP_KEY)) {
      const rows = MENU_LINKS.filter((l) => l.isGroup && l.group === group)
      expect(rows.map((r) => r.key)).toEqual([key])
    }
  })
})

describe('cleanHiddenLinks', () => {
  it('keeps known keys once, in the menu order', () => {
    expect(cleanHiddenLinks(['/settings', '/pawn/new', '/settings'])).toEqual(['/pawn/new', '/settings'])
  })

  it('drops what is not a menu link', () => {
    expect(cleanHiddenLinks(['/admin', 'javascript:alert(1)', 7, null, '/all-stores'])).toEqual([])
    expect(cleanHiddenLinks('nope')).toEqual([])
    expect(cleanHiddenLinks(undefined)).toEqual([])
  })
})

describe('isMenuLinkHidden', () => {
  it('hides the link that was unticked', () => {
    const hidden = new Set(['/tools/game'])
    expect(isMenuLinkHidden(hidden, { href: '/tools/game', group: 'tools' })).toBe(true)
    expect(isMenuLinkHidden(hidden, { href: '/tools', group: 'tools' })).toBe(false)
  })

  it('hides everything under an unticked group', () => {
    const hidden = new Set(['#pawns'])
    expect(isMenuLinkHidden(hidden, { href: '#pawns', group: 'pawns' })).toBe(true)
    expect(isMenuLinkHidden(hidden, { href: '/pawn/new', group: 'pawns' })).toBe(true)
    expect(isMenuLinkHidden(hidden, { href: '#pos', group: 'pos' })).toBe(false)
  })

  it('hides Inventory and its sub-links when Inventory is unticked', () => {
    const hidden = new Set(['/inventory'])
    expect(isMenuLinkHidden(hidden, { href: '/inventory/new', group: 'inventory' })).toBe(true)
    expect(isMenuLinkHidden(hidden, { href: '/customers' })).toBe(false)
  })

  it('shows everything when nothing is hidden', () => {
    expect(isMenuLinkHidden(new Set(), { href: '/pawn', group: 'pawns' })).toBe(false)
  })
})

describe('menuLinkModuleOn', () => {
  const none = { has_pawn: false, has_repair: false, has_retail: false, has_firearms: false }
  const link = (key: string) => MENU_LINKS.find((l) => l.key === key)!

  it('follows the store modules', () => {
    expect(menuLinkModuleOn(link('/pawn/new'), none)).toBe(false)
    expect(menuLinkModuleOn(link('/pawn/new'), { ...none, has_pawn: true })).toBe(true)
    expect(menuLinkModuleOn(link('/buy/sell'), { ...none, has_retail: true })).toBe(true)
    expect(menuLinkModuleOn(link('/ffl'), { ...none, has_pawn: true })).toBe(false)
  })

  it('is always on for a link with no module', () => {
    expect(menuLinkModuleOn(link('/customers'), none)).toBe(true)
  })
})
