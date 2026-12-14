import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { en } from '@/lib/i18n/en'
import { isPermissionKey } from '@/lib/permissions/catalog'
import {
  GUIDE_MODULES,
  boldLabels,
  canReadGuide,
  citedPages,
  guideForPage,
  isAppRoute,
  parseGuide,
} from './guides'

/**
 * The user guides are what the assistant answers from (docs/user-guides).
 * These checks keep a guide from naming a button or a page the app does not
 * have. One guide while writing it:
 *   GUIDE=pawn-payments npx vitest run src/lib/assistant/guides.test.ts
 */

const GUIDES_DIR = join(process.cwd(), 'docs', 'user-guides')
const APP_DIR = join(process.cwd(), 'src', 'app')

/** Every English string of the app, as shown (and without a trailing … or :). */
function screenStrings(): Set<string> {
  const out = new Set<string>()
  const walk = (v: unknown) => {
    if (typeof v === 'string') {
      const s = v.trim()
      out.add(s)
      out.add(s.replace(/[…:]$|\.\.\.$/, '').trim())
    } else if (Array.isArray(v)) v.forEach(walk)
    else if (v && typeof v === 'object') Object.values(v).forEach(walk)
  }
  walk(en)
  return out
}

/** The app's pages as patterns: "/pawn/[id]". Route groups "(staff)" drop out. */
function appRoutes(): string[] {
  const out: string[] = []
  const walk = (dir: string, segs: string[]) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name)
      if (statSync(full).isDirectory()) {
        if (name === 'api') continue
        walk(full, /^\(.+\)$/.test(name) ? segs : [...segs, name])
      } else if (name === 'page.tsx') {
        out.push(`/${segs.join('/')}`)
      }
    }
  }
  walk(APP_DIR, [])
  return out
}

const only = process.env.GUIDE?.trim()
const files = readdirSync(GUIDES_DIR)
  .filter((f) => f.endsWith('.md') && f.toLowerCase() !== 'readme.md')
  .filter((f) => !only || f === `${only}.md`)
  .sort()

const strings = screenStrings()
const routes = appRoutes()

describe('user guides', () => {
  it('there is at least one guide', () => {
    expect(files.length).toBeGreaterThan(0)
  })

  for (const file of files) {
    const slug = file.replace(/\.md$/, '')
    const guide = parseGuide(slug, readFileSync(join(GUIDES_DIR, file), 'utf8'))

    describe(slug, () => {
      it('has a valid header', () => {
        expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
        expect(guide.title.length).toBeGreaterThan(2)
        expect(guide.summary.length, 'summary').toBeGreaterThan(20)
        expect(guide.summary.length, 'summary ≤ 200').toBeLessThanOrEqual(200)
        expect(guide.keywords.length, 'keywords').toBeGreaterThan(5)
        if (guide.module) expect(GUIDE_MODULES).toContain(guide.module)
        expect(guide.permissions.filter((k) => !isPermissionKey(k)), 'unknown permission keys').toEqual([])
        expect(guide.pages.filter((p) => !isAppRoute(p, routes)), 'pages: not pages of the app').toEqual([])
        expect(guide.body.length, 'body').toBeGreaterThan(300)
      })

      it('bold is only words on the screen', () => {
        const unknown = boldLabels(guide.body).filter((b) => {
          if (b.endsWith('?')) return false // a question in "Common questions"
          return !strings.has(b) && !strings.has(b.replace(/[…:]$/, '').trim())
        })
        expect([...new Set(unknown)], 'not found in src/lib/i18n/en.ts').toEqual([])
      })

      it('backticks are only pages of the app', () => {
        const unknown = citedPages(guide.body).filter((p) => !isAppRoute(p, routes))
        expect([...new Set(unknown)], 'not a page of the app').toEqual([])
      })
    })
  }
})

describe('guide helpers', () => {
  it('reads the header lines', () => {
    const g = parseGuide(
      'x',
      '<!-- summary: What it covers. -->\n<!-- keywords: a, b -->\n<!-- pages: /pawn, /pawn/new -->\n<!-- module: pawn -->\n<!-- permission: pawn.tickets, pawn.forfeit -->\n# Title\n\nBody **Save** `/pawn`',
    )
    expect(g).toMatchObject({
      title: 'Title',
      summary: 'What it covers.',
      pages: ['/pawn', '/pawn/new'],
      module: 'pawn',
      permissions: ['pawn.tickets', 'pawn.forfeit'],
      ownerOnly: false,
    })
    expect(g.body).toBe('Body **Save** `/pawn`')
    expect(boldLabels(g.body)).toEqual(['Save'])
    expect(citedPages(g.body)).toEqual(['/pawn'])
  })

  it('matches pages of the app', () => {
    const r = ['/pawn', '/pawn/[id]', '/pawn/new']
    expect(isAppRoute('/pawn/new', r)).toBe(true)
    expect(isAppRoute('/pawn/123?x=1', r)).toBe(true)
    expect(isAppRoute('/pawn/<id>', r)).toBe(true)
    expect(isAppRoute('/pawn/1/2', r)).toBe(false)
    expect(isAppRoute('pawn', r)).toBe(false)
  })

  it('picks the guide of the page by the longest prefix', () => {
    const gs = [{ pages: ['/pawn'] }, { pages: ['/pawn/new'] }, { pages: ['/pos'] }]
    expect(guideForPage('/pawn/new', gs)).toBe(gs[1])
    expect(guideForPage('/pawn/abc', gs)).toBe(gs[0])
    expect(guideForPage('/pawnshop', gs)).toBeNull()
    expect(guideForPage('/repair', gs)).toBeNull()
  })

  it('gates a guide by module, owner and permission', () => {
    const who = (over: Partial<Parameters<typeof canReadGuide>[1]> = {}) => ({
      modules: { pawn: true, repair: true, retail: true, firearms: false, clienteling: false },
      isOwner: false,
      can: (k: string) => k === 'pawn.tickets',
      ...over,
    })
    expect(canReadGuide({ module: null, permissions: [], ownerOnly: false }, who())).toBe(true)
    expect(canReadGuide({ module: 'firearms', permissions: [], ownerOnly: false }, who({ isOwner: true }))).toBe(false)
    expect(canReadGuide({ module: 'pawn', permissions: ['pawn.tickets', 'pawn.forfeit'], ownerOnly: false }, who())).toBe(true)
    expect(canReadGuide({ module: null, permissions: ['pos.sell'], ownerOnly: false }, who())).toBe(false)
    expect(canReadGuide({ module: null, permissions: [], ownerOnly: true }, who())).toBe(false)
    expect(canReadGuide({ module: null, permissions: ['pos.sell'], ownerOnly: true }, who({ isOwner: true }))).toBe(true)
  })
})
