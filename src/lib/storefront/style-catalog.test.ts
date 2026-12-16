import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  catalogDiff,
  catalogForDatabase,
  catalogHealth,
  CATALOG_STALE_HOURS,
  MAX_COLORS_PER_STYLE,
  MAX_STYLES,
  parseStyleCatalog,
  parseStyleCatalogText,
  type CatalogParse,
} from './style-catalog'

const color = (slug: string, extra: Record<string, unknown> = {}) => ({
  slug,
  name_en: slug[0].toUpperCase() + slug.slice(1),
  name_es: '',
  swatch: ['#0B0A09', '#c8a35a'],
  ...extra,
})

const style = (slug: string, extra: Record<string, unknown> = {}) => ({
  slug,
  name_en: 'Luxe',
  name_es: 'Lujo',
  description_en: 'Dark, gold accents, for fine jewelry.',
  description_es: 'Oscuro, detalles dorados, para joyería fina.',
  premium: false,
  preview_image_url: 'https://soljewelrysuite.com/storefronts/luxe.jpg',
  demo_url: 'https://soljewelrysuite.com/storefronts/luxe',
  colors: [color('noir'), color('ivory')],
  ...extra,
})

const file = (styles: unknown[], extra: Record<string, unknown> = {}) => ({ schema: 1, version: '2026-12-16.1', styles, ...extra })

function fail(r: CatalogParse) {
  if (r.ok) throw new Error('expected a refusal')
  return { error: r.error, at: r.at }
}

describe('parseStyleCatalog', () => {
  it('reads a good file, trims, lower-cases swatches, blank Spanish = null, ignores unknown fields', () => {
    const r = parseStyleCatalog(
      file([style('luxe', { extra_field: 1 }), style('modern', { premium: true, name_es: '  ', demo_url: undefined })], { publisher: 'x' }),
    )
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.catalog.version).toBe('2026-12-16.1')
    expect(r.catalog.styles).toHaveLength(2)
    const [luxe, modern] = r.catalog.styles
    expect(luxe).toEqual({
      slug: 'luxe',
      nameEn: 'Luxe',
      nameEs: 'Lujo',
      descriptionEn: 'Dark, gold accents, for fine jewelry.',
      descriptionEs: 'Oscuro, detalles dorados, para joyería fina.',
      premium: false,
      previewImageUrl: 'https://soljewelrysuite.com/storefronts/luxe.jpg',
      demoUrl: 'https://soljewelrysuite.com/storefronts/luxe',
      colors: [
        { slug: 'noir', nameEn: 'Noir', nameEs: null, swatch: ['#0b0a09', '#c8a35a'] },
        { slug: 'ivory', nameEn: 'Ivory', nameEs: null, swatch: ['#0b0a09', '#c8a35a'] },
      ],
    })
    expect(modern.premium).toBe(true)
    expect(modern.nameEs).toBeNull()
    expect(modern.demoUrl).toBeNull()
  })

  it('premium is optional (false) and description optional (null)', () => {
    const s = style('luxe') as Record<string, unknown>
    delete s.premium
    delete s.description_en
    delete s.description_es
    delete s.preview_image_url
    const r = parseStyleCatalog(file([s]))
    expect(r.ok && r.catalog.styles[0]).toMatchObject({ premium: false, descriptionEn: null, descriptionEs: null, previewImageUrl: null })
  })

  it('refuses what is not a catalog', () => {
    expect(fail(parseStyleCatalog(null)).error).toBe('not_object')
    expect(fail(parseStyleCatalog([])).error).toBe('not_object')
    expect(fail(parseStyleCatalog(file([style('luxe')], { schema: 2 }))).error).toBe('unknown_schema')
    expect(fail(parseStyleCatalog({ version: 'v', styles: [style('luxe')] })).error).toBe('unknown_schema')
    expect(fail(parseStyleCatalog(file([style('luxe')], { version: '  ' }))).error).toBe('bad_version')
    expect(fail(parseStyleCatalog(file([style('luxe')], { version: 'x'.repeat(101) }))).error).toBe('bad_version')
    expect(fail(parseStyleCatalog(file([]))).error).toBe('no_styles')
    expect(fail(parseStyleCatalog(file('luxe' as unknown as unknown[]))).error).toBe('no_styles')
  })

  it('refuses each bad field, naming where', () => {
    expect(fail(parseStyleCatalog(file([style('Luxe')])))).toEqual({ error: 'bad_slug', at: 'styles[0].slug' })
    expect(fail(parseStyleCatalog(file([style('a'.repeat(41))]))).error).toBe('bad_slug')
    expect(fail(parseStyleCatalog(file([style('lu xe')]))).error).toBe('bad_slug')
    expect(fail(parseStyleCatalog(file([style('luxe', { name_en: '' })])))).toEqual({ error: 'bad_name', at: 'styles[0].name_en' })
    expect(fail(parseStyleCatalog(file([style('luxe', { name_en: 'x'.repeat(61) })]))).error).toBe('bad_name')
    expect(fail(parseStyleCatalog(file([style('luxe', { name_es: 5 })])))).toEqual({ error: 'bad_name', at: 'styles[0].name_es' })
    expect(fail(parseStyleCatalog(file([style('luxe', { description_en: 'x'.repeat(401) })]))).error).toBe('bad_description')
    expect(fail(parseStyleCatalog(file([style('luxe', { premium: 'yes' })]))).error).toBe('bad_premium')
    expect(fail(parseStyleCatalog(file([style('luxe', { preview_image_url: 'http://x.com/a.jpg' })])))).toEqual({
      error: 'bad_url',
      at: 'styles[0].preview_image_url',
    })
    expect(fail(parseStyleCatalog(file([style('luxe', { demo_url: 'javascript:alert(1)' })]))).error).toBe('bad_url')
    expect(fail(parseStyleCatalog(file([style('luxe', { demo_url: 'https://user:pw@x.com/' })]))).error).toBe('bad_url')
    expect(fail(parseStyleCatalog(file([style('luxe', { demo_url: 'not a url' })]))).error).toBe('bad_url')
    expect(fail(parseStyleCatalog(file([style('luxe', { colors: [] })])))).toEqual({ error: 'no_colors', at: 'styles[0].colors' })
    expect(fail(parseStyleCatalog(file([style('luxe', { colors: [color('No ir')] })])))).toEqual({
      error: 'bad_slug',
      at: 'styles[0].colors[0].slug',
    })
    expect(fail(parseStyleCatalog(file([style('luxe', { colors: [color('noir', { name_en: ' ' })] })]))).error).toBe('bad_name')
  })

  it('a swatch is exactly two #rrggbb', () => {
    const bad = [['#fff', '#000000'], ['#000000'], ['#000000', '#000000', '#000000'], ['000000', '#000000'], '#000000', ['#00000g', '#000000']]
    for (const swatch of bad) {
      expect(fail(parseStyleCatalog(file([style('luxe', { colors: [color('noir', { swatch })] })])))).toEqual({
        error: 'bad_swatch',
        at: 'styles[0].colors[0].swatch',
      })
    }
  })

  it('refuses a duplicate style slug, or a duplicate color within one style (the same color slug in two styles is fine)', () => {
    expect(fail(parseStyleCatalog(file([style('luxe'), style('luxe')])))).toEqual({ error: 'duplicate_slug', at: 'styles[1].slug' })
    expect(fail(parseStyleCatalog(file([style('luxe', { colors: [color('noir'), color('noir')] })])))).toEqual({
      error: 'duplicate_slug',
      at: 'styles[0].colors[1].slug',
    })
    expect(parseStyleCatalog(file([style('luxe'), style('modern')])).ok).toBe(true)
  })

  it(`caps at ${MAX_STYLES} styles × ${MAX_COLORS_PER_STYLE} colors`, () => {
    const many = Array.from({ length: MAX_STYLES }, (_, i) => style(`s${i}`))
    expect(parseStyleCatalog(file(many)).ok).toBe(true)
    expect(fail(parseStyleCatalog(file([...many, style('one-more')]))).error).toBe('too_many_styles')
    const colors = Array.from({ length: MAX_COLORS_PER_STYLE }, (_, i) => color(`c${i}`))
    expect(parseStyleCatalog(file([style('luxe', { colors })])).ok).toBe(true)
    expect(fail(parseStyleCatalog(file([style('luxe', { colors: [...colors, color('c99')] })])))).toEqual({
      error: 'too_many_colors',
      at: 'styles[0].colors',
    })
  })
})

describe("Tocoloro's published catalog (fixture, 2026-12-15)", () => {
  it('parses, and holds exactly the 9 pairs + swatches seeded by patches/0257 (change both)', () => {
    const r = parseStyleCatalogText(readFileSync(resolve(__dirname, 'style-catalog.fixture.json'), 'utf8'))
    if (!r.ok) throw new Error(`refused: ${r.error} ${r.at ?? ''}`)
    expect(r.catalog.version).toBe('b64a21e1fdff')
    expect(r.catalog.styles.every((s) => !s.premium && s.previewImageUrl && s.demoUrl && s.descriptionEs)).toBe(true)
    const sql = readFileSync(resolve(__dirname, '../../../patches/0257-website-addon-catalog.sql'), 'utf8')
    const seed = sql.slice(sql.indexOf('INSERT INTO public.storefront_style_colors'))
    const seeded = [
      ...seed.slice(0, seed.indexOf(';')).matchAll(/\('([a-z]+)', '([a-z]+)', '[^']+', '[^']+', ARRAY\['(#[0-9a-f]{6})', '(#[0-9a-f]{6})'\]/g),
    ].map((m) => `${m[1]}:${m[2]}:${m[3]}:${m[4]}`)
    expect(seeded).toHaveLength(9)
    expect(r.catalog.styles.flatMap((s) => s.colors.map((c) => `${s.slug}:${c.slug}:${c.swatch[0]}:${c.swatch[1]}`))).toEqual(
      seeded,
    )
  })
})

describe('parseStyleCatalogText', () => {
  it('parses JSON text, refuses broken JSON', () => {
    expect(parseStyleCatalogText(JSON.stringify(file([style('luxe')]))).ok).toBe(true)
    expect(fail(parseStyleCatalogText('{"schema": 1,')).error).toBe('not_json')
  })
})

describe('catalogForDatabase', () => {
  it('writes the file shape back (what storefront_style_catalog_apply reads), in order', () => {
    const r = parseStyleCatalog(file([style('luxe', { colors: [color('noir')] })]))
    if (!r.ok) throw new Error('parse')
    expect(catalogForDatabase(r.catalog)).toEqual([
      {
        slug: 'luxe',
        name_en: 'Luxe',
        name_es: 'Lujo',
        description_en: 'Dark, gold accents, for fine jewelry.',
        description_es: 'Oscuro, detalles dorados, para joyería fina.',
        premium: false,
        preview_image_url: 'https://soljewelrysuite.com/storefronts/luxe.jpg',
        demo_url: 'https://soljewelrysuite.com/storefronts/luxe',
        sort: 0,
        colors: [{ slug: 'noir', name_en: 'Noir', name_es: null, swatch: ['#0b0a09', '#c8a35a'], sort: 0 }],
      },
    ])
  })
})

describe('catalogHealth', () => {
  const now = Date.UTC(2026, 11, 16, 12)
  const H = 3_600_000
  const row = (r: Partial<{ version: string; checked_at: string | null; last_error: string | null; last_error_at: string | null }>) => ({
    version: 'v1',
    checked_at: new Date(now - 2 * H).toISOString(),
    last_error: null,
    last_error_at: null,
    ...r,
  })

  it('no address = not set up (the cached styles are used)', () => {
    expect(catalogHealth(false, row({}), now)).toEqual({ status: 'unknown', detail: 'not_set_up' })
  })
  it('a failed read of the row = unknown', () => {
    expect(catalogHealth(true, null, now)).toEqual({ status: 'unknown', detail: 'unreadable' })
  })
  it('never read yet', () => {
    expect(catalogHealth(true, row({ checked_at: null }), now)).toEqual({ status: 'unknown', detail: 'not_fetched', note: 'v1' })
  })
  it('read recently = ok, with the version', () => {
    expect(catalogHealth(true, row({}), now)).toEqual({ status: 'ok', detail: 'ok', note: 'v1' })
  })
  it('a failure newer than the last good read = warning, with the error', () => {
    const at = new Date(now - H).toISOString()
    expect(catalogHealth(true, row({ last_error: 'HTTP 500', last_error_at: at }), now)).toEqual({
      status: 'warning',
      detail: 'error',
      note: 'HTTP 500',
    })
    expect(catalogHealth(true, row({ checked_at: null, last_error: 'HTTP 500', last_error_at: at }), now).detail).toBe('error')
  })
  it(`no good read for more than ${CATALOG_STALE_HOURS} h = warning`, () => {
    expect(catalogHealth(true, row({ checked_at: new Date(now - (CATALOG_STALE_HOURS + 1) * H).toISOString() }), now)).toEqual({
      status: 'warning',
      detail: 'stale',
      note: 'v1',
    })
  })
})

describe('catalogDiff', () => {
  const current = [
    { slug: 'luxe', removed: false, colors: [{ slug: 'noir', removed: false }, { slug: 'ivory', removed: false }] },
    { slug: 'deals', removed: false, colors: [{ slug: 'classic', removed: false }] },
    { slug: 'old', removed: true, colors: [{ slug: 'gray', removed: true }] },
  ]

  it('names what is added, removed and brought back', () => {
    const r = parseStyleCatalog(
      file([
        style('luxe', { colors: [color('noir'), color('emerald')] }),
        style('old', { colors: [color('gray')] }),
        style('modern', { colors: [color('white')] }),
      ]),
    )
    if (!r.ok) throw new Error('parse')
    expect(catalogDiff(current, r.catalog)).toEqual({
      addedStyles: ['modern'],
      removedStyles: ['deals'],
      restoredStyles: ['old'],
      addedColors: ['luxe/emerald', 'modern/white'],
      removedColors: ['luxe/ivory', 'deals/classic'],
      restoredColors: ['old/gray'],
    })
  })

  it('nothing changed = all empty', () => {
    const r = parseStyleCatalog(
      file([style('luxe', { colors: [color('noir'), color('ivory')] }), style('deals', { colors: [color('classic')] })]),
    )
    if (!r.ok) throw new Error('parse')
    const d = catalogDiff(current, r.catalog)
    expect(Object.values(d).every((v) => v.length === 0)).toBe(true)
  })
})
