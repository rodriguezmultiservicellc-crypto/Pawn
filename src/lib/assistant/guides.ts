/**
 * The assistant's user guides (docs/user-guides/*.md, CLAUDE.md rule 67):
 * how one guide file is read. Pure — used by the build script's twin
 * (scripts/build-assistant-kb.mjs keeps the SAME header rules), the tests and
 * the server.
 */

export const GUIDE_MODULES = ['pawn', 'repair', 'retail', 'firearms', 'clienteling'] as const
export type GuideModule = (typeof GUIDE_MODULES)[number]

export type Guide = {
  slug: string
  title: string
  summary: string
  keywords: string
  /** Page prefixes this guide is THE guide for. */
  pages: string[]
  module: GuideModule | null
  /** Any of these permission keys lets a person read it; empty = every staff member. */
  permissions: string[]
  /** Owners and chain admins only. */
  ownerOnly: boolean
  /** The markdown without the header lines and the title. */
  body: string
}

const HEADER = /<!--\s*(summary|keywords|pages|module|permission|owner)\s*:\s*([^]*?)-->\s*\n?/gi

const list = (v: string | undefined): string[] =>
  (v ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

/** One guide file → its header fields, title and body. */
export function parseGuide(slug: string, md: string): Guide {
  const fields: Record<string, string> = {}
  const stripped = md.replace(/\r\n/g, '\n').replace(HEADER, (_m, key: string, value: string) => {
    fields[key.toLowerCase()] = value.replace(/\s+/g, ' ').trim()
    return ''
  })
  const lines = stripped.split('\n')
  const h1 = lines.findIndex((l) => /^#\s+/.test(l))
  const title = h1 === -1 ? slug : lines[h1].replace(/^#\s+/, '').trim()
  const body = (h1 === -1 ? lines : [...lines.slice(0, h1), ...lines.slice(h1 + 1)]).join('\n').trim()
  const mod = fields.module as GuideModule | undefined
  return {
    slug,
    title,
    summary: fields.summary ?? '',
    keywords: fields.keywords ?? '',
    pages: list(fields.pages),
    module: mod ?? null,
    permissions: list(fields.permission),
    ownerOnly: fields.owner === 'true',
    body,
  }
}

/** Every **bold** phrase of a guide's body (rule: words on the screen only). */
export function boldLabels(body: string): string[] {
  return [...body.matchAll(/\*\*([^*\n]+)\*\*/g)].map((m) => m[1].trim())
}

/** Every `backticked` page address of a guide's body. */
export function citedPages(body: string): string[] {
  return [...body.matchAll(/`([^`\n]+)`/g)].map((m) => m[1].trim())
}

/**
 * Does `path` open a page of the app? `routes` are the app's page patterns
 * ("/pawn/[id]"); a "[x]" segment matches anything, and so does a "<id>"
 * placeholder written in a guide.
 */
export function isAppRoute(path: string, routes: ReadonlyArray<string>): boolean {
  const clean = path.split(/[?#]/)[0].replace(/\/+$/, '') || '/'
  if (!clean.startsWith('/')) return false
  const parts = clean.split('/')
  return routes.some((r) => {
    const rp = r.split('/')
    if (rp.length !== parts.length) return false
    return rp.every((seg, i) => /^\[.+\]$/.test(seg) || /^<.+>$/.test(parts[i]) || seg === parts[i])
  })
}

/** The guide whose `pages` best covers the page a person is on (longest prefix). */
export function guideForPage<G extends Pick<Guide, 'pages'>>(path: string, guides: ReadonlyArray<G>): G | null {
  const clean = path.split(/[?#]/)[0]
  let best: G | null = null
  let bestLen = 0
  for (const g of guides) {
    for (const p of g.pages) {
      const hit = clean === p || clean.startsWith(p.endsWith('/') ? p : `${p}/`)
      if (hit && p.length > bestLen) {
        best = g
        bestLen = p.length
      }
    }
  }
  return best
}

export type GuideReader = {
  modules: Record<GuideModule, boolean>
  isOwner: boolean
  can: (key: string) => boolean
}

/** May this person read the guide? (module on, owner-only, any permission) */
export function canReadGuide(g: Pick<Guide, 'module' | 'permissions' | 'ownerOnly'>, who: GuideReader): boolean {
  if (g.module && !who.modules[g.module]) return false
  if (who.isOwner) return true
  if (g.ownerOnly) return false
  return g.permissions.length === 0 || g.permissions.some((k) => who.can(k))
}

/** One line per guide: what the assistant picks from. */
export function guideIndex(guides: ReadonlyArray<Pick<Guide, 'slug' | 'title' | 'summary' | 'keywords'>>): string {
  return guides.map((g) => `- ${g.slug} — ${g.title}: ${g.summary} [${g.keywords}]`).join('\n')
}
