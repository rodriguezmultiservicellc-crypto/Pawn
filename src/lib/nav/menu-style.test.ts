import { describe, expect, it } from 'vitest'
import {
  DEFAULT_MENU_STYLE,
  MENU_THEMES,
  cleanMenuStyle,
  contrastRatio,
  menuStyleProblems,
  mixHex,
  resolveMenuStyle,
  themeOf,
} from './menu-style'

describe('menu style', () => {
  it('measures contrast like WCAG', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 0)
    expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 5)
    expect(mixHex('#ffffff', '#000000', 0.5)).toBe('#808080')
  })

  it('every theme is readable', () => {
    for (const t of MENU_THEMES) expect([t.id, menuStyleProblems(t.style)]).toEqual([t.id, []])
  })

  it('refuses what cannot be read, and junk', () => {
    expect(cleanMenuStyle({ bg: '#ffffff', text: '#eeeeee', active: '#e8a020', font: 'inter' })).toEqual({
      ok: false,
      problems: ['text', 'muted', 'active'],
    })
    expect(cleanMenuStyle({ bg: 'red', text: '#fff', active: '#000', font: 'inter' }).ok).toBe(false)
    expect(cleanMenuStyle({ ...DEFAULT_MENU_STYLE, font: 'comic-sans' }).ok).toBe(false)
  })

  it('the default saves as null; a theme as itself', () => {
    expect(cleanMenuStyle({ ...DEFAULT_MENU_STYLE })).toEqual({ ok: true, value: null })
    const rose = MENU_THEMES.find((t) => t.id === 'bordeaux_rose_gold')!.style
    expect(cleanMenuStyle({ ...rose, bg: rose.bg.toUpperCase() })).toEqual({ ok: true, value: rose })
    expect(themeOf(rose)).toBe('bordeaux_rose_gold')
    expect(themeOf({ ...rose, active: '#ffffff' })).toBeNull()
  })

  it('the default is the first theme', () => {
    expect(DEFAULT_MENU_STYLE).toEqual(MENU_THEMES[0].style)
    expect(themeOf(DEFAULT_MENU_STYLE)).toBe('onyx_champagne')
  })

  it('a style saved from a removed theme is kept as custom colors', () => {
    // Store type "Basic" saved the old Sand colors with DM Sans (2026-12-10).
    const oldSand = { bg: '#f5efe6', text: '#1f1612', active: '#9a3412', font: 'dm-sans' }
    expect(resolveMenuStyle(oldSand)).toEqual(oldSand)
    expect(themeOf(resolveMenuStyle(oldSand))).toBeNull()
    // The old default, if anyone saved it explicitly.
    const oldNavy = { bg: '#0d1b2a', text: '#ffffff', active: '#e8a020', font: 'dm-sans' }
    expect(resolveMenuStyle(oldNavy)).toEqual(oldNavy)
  })

  it('reads anything back as something drawable', () => {
    expect(resolveMenuStyle(null)).toEqual(DEFAULT_MENU_STYLE)
    expect(resolveMenuStyle({ bg: '#ffffff', text: '#ffffff', active: '#ffffff', font: 'inter' })).toEqual(DEFAULT_MENU_STYLE)
    expect(resolveMenuStyle({ bg: '#1e293b' })).toEqual({ ...DEFAULT_MENU_STYLE, bg: '#1e293b' })
  })
})
