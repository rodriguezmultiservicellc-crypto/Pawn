/**
 * A store's side-menu LOOK (patches/0231; Eddy, 2026-12-10: "change the
 * menu style, different colors, font types" — themes to start from, then any
 * color and a font from a list). Pure — the browser may import it.
 *
 * Stored in tenants / store_types.menu_style (NULL = the default theme, the
 * first of MENU_THEMES), as the colors + font — never a theme id — so a theme
 * removed from the list leaves saved styles drawn as custom colors,
 * the same way as the menu layout: a store with a type shows the TYPE's.
 *
 * Three colors are chosen — background, text, highlight (the page you are
 * on). Every softer shade the menu draws (dimmed rows, hover, dividers) is
 * mixed from them in CSS (menuStyleVars), so any choice stays coherent.
 * READABILITY IS CHECKED, not trusted: cleanMenuStyle refuses a style whose
 * text, dimmed text or highlight is too faint on its background
 * (menuStyleProblems, WCAG contrast). This is the ONE place the locked
 * design system is relaxed, and only for the side menu (Eddy chose it).
 */

export const MENU_FONTS = [
  { id: 'dm-sans', label: 'DM Sans', css: 'var(--font-dm-sans)' },
  { id: 'inter', label: 'Inter', css: 'var(--font-menu-inter)' },
  { id: 'poppins', label: 'Poppins', css: 'var(--font-menu-poppins)' },
  { id: 'montserrat', label: 'Montserrat', css: 'var(--font-menu-montserrat)' },
  { id: 'nunito', label: 'Nunito', css: 'var(--font-menu-nunito)' },
  { id: 'raleway', label: 'Raleway', css: 'var(--font-menu-raleway)' },
  { id: 'lora', label: 'Lora (serif)', css: 'var(--font-menu-lora)' },
  { id: 'playfair', label: 'Playfair Display (serif)', css: 'var(--font-playfair)' },
  { id: 'jost', label: 'Jost', css: 'var(--font-menu-jost)' },
  { id: 'manrope', label: 'Manrope', css: 'var(--font-menu-manrope)' },
  { id: 'outfit', label: 'Outfit', css: 'var(--font-menu-outfit)' },
  { id: 'figtree', label: 'Figtree', css: 'var(--font-menu-figtree)' },
] as const
export type MenuFontId = (typeof MENU_FONTS)[number]['id']

export type MenuStyle = {
  bg: string
  text: string
  active: string
  font: MenuFontId
}

export const MENU_THEMES = [
  { id: 'onyx_champagne', style: { bg: '#0d0d0f', text: '#ece7df', active: '#c9a96e', font: 'jost' } },
  { id: 'ivory_gold', style: { bg: '#faf7f2', text: '#1c1917', active: '#8a6a2f', font: 'jost' } },
  { id: 'midnight_sapphire', style: { bg: '#0b1530', text: '#e8ecf5', active: '#d4b483', font: 'manrope' } },
  { id: 'emerald_vault', style: { bg: '#0a2e26', text: '#eaf2ee', active: '#d1b377', font: 'outfit' } },
  { id: 'bordeaux_rose_gold', style: { bg: '#2a0e17', text: '#f5e9ea', active: '#dba58c', font: 'figtree' } },
  { id: 'graphite_platinum', style: { bg: '#1b1d20', text: '#e6e8ea', active: '#b9c2cb', font: 'manrope' } },
  { id: 'blush_rose_gold', style: { bg: '#fbf3f0', text: '#2b1d1b', active: '#96523f', font: 'outfit' } },
  { id: 'pearl_sapphire', style: { bg: '#f4f5f7', text: '#14181f', active: '#1f3a8a', font: 'figtree' } },
] as const satisfies ReadonlyArray<{ id: string; style: MenuStyle }>
export type MenuThemeId = (typeof MENU_THEMES)[number]['id']

/** The default theme: the first one (Onyx & champagne since 2026-12-10). */
export const DEFAULT_MENU_THEME_ID: MenuThemeId = MENU_THEMES[0].id
/** What a store with no saved style (NULL) shows. */
export const DEFAULT_MENU_STYLE: MenuStyle = { ...MENU_THEMES[0].style }

/** How much of the text color the dimmed rows keep (the old white/65). */
const MUTED_SHARE = 0.65
const HEX = /^#[0-9a-f]{6}$/

/** WCAG minimums: body text, dimmed menu labels, the highlight. */
export const MIN_CONTRAST = { text: 4.5, muted: 4.5, active: 3 } as const

export type MenuStyleProblem = 'text' | 'muted' | 'active'

// ── Color math ──────────────────────────────────────────────────────────────

function rgb(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]
}

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast ratio of two #rrggbb colors (1 … 21). */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** `share` of `fg` over `bg`, as the browser paints color-mix(in srgb …). */
export function mixHex(fg: string, bg: string, share: number): string {
  const f = rgb(fg)
  const b = rgb(bg)
  return `#${f.map((c, i) => Math.round(c * share + b[i] * (1 - share)).toString(16).padStart(2, '0')).join('')}`
}

/** How readable the dimmed rows are (the text mixed into the background). */
export function mutedContrast(s: MenuStyle): number {
  return contrastRatio(mixHex(s.text, s.bg, MUTED_SHARE), s.bg)
}

/** What would be hard to read: none = the style may be saved. */
export function menuStyleProblems(s: MenuStyle): MenuStyleProblem[] {
  const out: MenuStyleProblem[] = []
  if (contrastRatio(s.text, s.bg) < MIN_CONTRAST.text) out.push('text')
  if (mutedContrast(s) < MIN_CONTRAST.muted) out.push('muted')
  if (contrastRatio(s.active, s.bg) < MIN_CONTRAST.active) out.push('active')
  return out
}

// ── Stored value ────────────────────────────────────────────────────────────

function isFont(v: unknown): v is MenuFontId {
  return typeof v === 'string' && MENU_FONTS.some((f) => f.id === v)
}

function hexOf(v: unknown): string | null {
  return typeof v === 'string' && HEX.test(v.toLowerCase()) ? v.toLowerCase() : null
}

/** The stored value as a full style; anything missing or broken = the default. */
export function resolveMenuStyle(stored: unknown): MenuStyle {
  if (!stored || typeof stored !== 'object') return { ...DEFAULT_MENU_STYLE }
  const o = stored as Record<string, unknown>
  const s: MenuStyle = {
    bg: hexOf(o.bg) ?? DEFAULT_MENU_STYLE.bg,
    text: hexOf(o.text) ?? DEFAULT_MENU_STYLE.text,
    active: hexOf(o.active) ?? DEFAULT_MENU_STYLE.active,
    font: isFont(o.font) ? o.font : DEFAULT_MENU_STYLE.font,
  }
  // Something saved before the rules got stricter: never draw it unreadable.
  return menuStyleProblems(s).length ? { ...DEFAULT_MENU_STYLE } : s
}

export type CleanMenuStyle =
  | { ok: true; value: MenuStyle | null }
  | { ok: false; problems: MenuStyleProblem[] | ['invalid'] }

/**
 * What may be saved: four known fields, hex colors, a listed font, readable.
 * Equal to the default → null (the store follows the app's own look).
 */
export function cleanMenuStyle(input: unknown): CleanMenuStyle {
  if (input === null) return { ok: true, value: null }
  if (!input || typeof input !== 'object') return { ok: false, problems: ['invalid'] }
  const o = input as Record<string, unknown>
  const bg = hexOf(o.bg)
  const text = hexOf(o.text)
  const active = hexOf(o.active)
  if (!bg || !text || !active || !isFont(o.font)) return { ok: false, problems: ['invalid'] }
  const s: MenuStyle = { bg, text, active, font: o.font }
  const problems = menuStyleProblems(s)
  if (problems.length) return { ok: false, problems }
  return { ok: true, value: sameStyle(s, DEFAULT_MENU_STYLE) ? null : s }
}

export function sameStyle(a: MenuStyle, b: MenuStyle): boolean {
  return a.bg === b.bg && a.text === b.text && a.active === b.active && a.font === b.font
}

/** The theme a style is exactly, or null (a custom one). */
export function themeOf(s: MenuStyle): MenuThemeId | null {
  return MENU_THEMES.find((t) => sameStyle(t.style, s))?.id ?? null
}

/**
 * The CSS custom properties the Sidebar paints with. The shades are mixed
 * from the three colors by the browser (color-mix), the same shares the old
 * fixed classes used (white/65, /40, /10, /5).
 */
export function menuStyleVars(s: MenuStyle): Record<string, string> {
  const font = MENU_FONTS.find((f) => f.id === s.font)?.css ?? MENU_FONTS[0].css
  return {
    '--mn-bg': s.bg,
    '--mn-text': s.text,
    '--mn-active': s.active,
    '--mn-muted': `color-mix(in srgb, ${s.text} ${MUTED_SHARE * 100}%, ${s.bg})`,
    '--mn-faint': `color-mix(in srgb, ${s.text} 40%, ${s.bg})`,
    '--mn-hover': `color-mix(in srgb, ${s.text} 5%, transparent)`,
    '--mn-lit': `color-mix(in srgb, ${s.text} 10%, transparent)`,
    '--mn-line': `color-mix(in srgb, ${s.text} 10%, transparent)`,
    '--mn-ring': `color-mix(in srgb, ${s.active} 50%, transparent)`,
    '--mn-scroll': `color-mix(in srgb, ${s.text} 20%, transparent)`,
    '--mn-font': `${font}, var(--font-dm-sans), system-ui, sans-serif`,
  }
}
