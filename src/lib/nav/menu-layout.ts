import { MENU_GROUP_KEY, MENU_LINKS, type MenuGroupId, type MenuLink } from './menu-links'

/**
 * A store's side menu LAYOUT: order, grouping, dividers and labels
 * (patches/0179; Eddy, 2026-12-02: "make the menu page a WYSIWYG so when I
 * need something changed I don't have to ask"). Stored in
 * `tenants.menu_layout`; NULL = the program's default. Which links are
 * hidden stays in `tenants.menu_hidden_links` (0178, menu-links.ts).
 *
 * Display only — never a permission (see menu-links.ts).
 *
 * Pure, so it is tested. The Sidebar draws itself from `menuRows()`; the
 * editor on Admin > Tenants > Menu edits a `MenuLayout` with the move
 * helpers below; the server saves only what `cleanMenuLayout()` returns.
 */

/** A divider line in the menu. */
export const MENU_DIVIDER = '---'

/** The longest label a store may give a link. */
export const MENU_LABEL_MAX = 40

/** At most this many dividers (a crafted request cannot store thousands). */
const MAX_DIVIDERS = 12

export type MenuLabelOverride = { en?: string; es?: string }

/** A top-level row: a lone link, a group with its links, or a divider. */
export type MenuBlock = { key: string; children?: string[] }

export type MenuLayout = {
  v: 1
  blocks: MenuBlock[]
  labels: Record<string, MenuLabelOverride>
}

/** A row the Sidebar draws, in order. */
export type MenuRow =
  | { kind: 'divider' }
  | { kind: 'link'; key: string; group?: MenuGroupId; child: boolean; isGroup: boolean }

const LINK_BY_KEY = new Map<string, MenuLink>(MENU_LINKS.map((l) => [l.key, l]))

/** Where the program draws a divider by default: before these top rows. */
const DEFAULT_DIVIDER_BEFORE = new Set(['/sessions', '#system-tools', '/team'])

function isGroupKey(key: string): boolean {
  return LINK_BY_KEY.get(key)?.isGroup === true
}

/** The program's menu, as a layout. */
export function defaultMenuLayout(): MenuLayout {
  const blocks: MenuBlock[] = []
  const byGroup = new Map<MenuGroupId, MenuBlock>()
  for (const link of MENU_LINKS) {
    if (link.group && !link.isGroup) {
      byGroup.get(link.group)?.children?.push(link.key)
      continue
    }
    if (DEFAULT_DIVIDER_BEFORE.has(link.key)) blocks.push({ key: MENU_DIVIDER })
    if (link.isGroup && link.group) {
      const block: MenuBlock = { key: link.key, children: [] }
      byGroup.set(link.group, block)
      blocks.push(block)
    } else {
      blocks.push({ key: link.key })
    }
  }
  return { v: 1, blocks, labels: {} }
}

function cleanLabel(input: unknown): string | undefined {
  if (typeof input !== 'string') return undefined
  const s = input.replace(/\s+/g, ' ').trim().slice(0, MENU_LABEL_MAX)
  return s || undefined
}

function cleanLabels(input: unknown): Record<string, MenuLabelOverride> {
  const out: Record<string, MenuLabelOverride> = {}
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out
  for (const link of MENU_LINKS) {
    const raw = (input as Record<string, unknown>)[link.key]
    if (!raw || typeof raw !== 'object') continue
    const en = cleanLabel((raw as Record<string, unknown>).en)
    const es = cleanLabel((raw as Record<string, unknown>).es)
    if (en || es) out[link.key] = { ...(en ? { en } : {}), ...(es ? { es } : {}) }
  }
  return out
}

/**
 * Any stored value → a complete, valid layout. Unknown keys and repeats are
 * dropped, groups stay at the top, a group never goes inside a group, and
 * every link of the program that the stored layout lacks (a link added
 * since) is put in at its default place. Junk → the default menu.
 */
export function resolveMenuLayout(stored: unknown): MenuLayout {
  const def = defaultMenuLayout()
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return def
  const rawBlocks = (stored as { blocks?: unknown }).blocks
  if (!Array.isArray(rawBlocks)) return def

  const seen = new Set<string>()
  const blocks: MenuBlock[] = []
  let dividers = 0
  for (const raw of rawBlocks) {
    if (!raw || typeof raw !== 'object') continue
    const key = (raw as { key?: unknown }).key
    if (typeof key !== 'string') continue
    if (key === MENU_DIVIDER) {
      // Never two in a row, never more than MAX_DIVIDERS.
      if (blocks.at(-1)?.key === MENU_DIVIDER || dividers >= MAX_DIVIDERS) continue
      dividers++
      blocks.push({ key: MENU_DIVIDER })
      continue
    }
    if (!LINK_BY_KEY.has(key) || seen.has(key)) continue
    seen.add(key)
    if (!isGroupKey(key)) {
      blocks.push({ key })
      continue
    }
    const children: string[] = []
    const rawChildren = (raw as { children?: unknown }).children
    for (const c of Array.isArray(rawChildren) ? rawChildren : []) {
      if (typeof c !== 'string' || !LINK_BY_KEY.has(c) || isGroupKey(c) || seen.has(c)) continue
      seen.add(c)
      children.push(c)
    }
    blocks.push({ key, children })
  }

  // Top rows the stored layout lacks: after the nearest default row before
  // them that is there, else first.
  const defTop = def.blocks.filter((b) => b.key !== MENU_DIVIDER)
  defTop.forEach((b, i) => {
    if (seen.has(b.key)) return
    seen.add(b.key)
    let at = 0
    for (let j = i - 1; j >= 0; j--) {
      const idx = blocks.findIndex((x) => x.key === defTop[j].key)
      if (idx >= 0) {
        at = idx + 1
        break
      }
    }
    blocks.splice(at, 0, isGroupKey(b.key) ? { key: b.key, children: [] } : { key: b.key })
  })

  // Links of a group the stored layout lacks: in their default group, after
  // the nearest default sibling there, else first.
  for (const db of def.blocks) {
    const defChildren = db.children ?? []
    defChildren.forEach((key, i) => {
      if (seen.has(key)) return
      seen.add(key)
      const block = blocks.find((b) => b.key === db.key)!
      const children = (block.children ??= [])
      let at = 0
      for (let j = i - 1; j >= 0; j--) {
        const idx = children.indexOf(defChildren[j])
        if (idx >= 0) {
          at = idx + 1
          break
        }
      }
      children.splice(at, 0, key)
    })
  }

  return { v: 1, blocks, labels: cleanLabels((stored as { labels?: unknown }).labels) }
}

function sameBlocks(a: MenuBlock[], b: MenuBlock[]): boolean {
  return JSON.stringify(a.map((x) => [x.key, x.children ?? null])) === JSON.stringify(b.map((x) => [x.key, x.children ?? null]))
}

/**
 * What may be saved: the resolved layout, or NULL when it is the program's
 * default with no labels changed (so later changes to the default reach the
 * store).
 */
export function cleanMenuLayout(input: unknown): MenuLayout | null {
  const layout = resolveMenuLayout(input)
  if (!Object.keys(layout.labels).length && sameBlocks(layout.blocks, defaultMenuLayout().blocks)) return null
  return layout
}

/** The store's own label for a link in this language, if it gave one. */
export function menuLabel(layout: MenuLayout, key: string, lang: 'en' | 'es'): string | undefined {
  return layout.labels[key]?.[lang]
}

const GROUP_OF_KEY = new Map<string, MenuGroupId>(
  (Object.entries(MENU_GROUP_KEY) as Array<[MenuGroupId, string]>).map(([g, k]) => [k, g]),
)

/** The menu as the rows the Sidebar draws, in order. */
export function menuRows(layout: MenuLayout): MenuRow[] {
  const rows: MenuRow[] = []
  for (const b of layout.blocks) {
    if (b.key === MENU_DIVIDER) {
      rows.push({ kind: 'divider' })
      continue
    }
    const group = GROUP_OF_KEY.get(b.key)
    if (group) {
      rows.push({ kind: 'link', key: b.key, group, child: false, isGroup: true })
      for (const c of b.children ?? []) rows.push({ kind: 'link', key: c, group, child: true, isGroup: false })
    } else {
      rows.push({ kind: 'link', key: b.key, child: false, isGroup: false })
    }
  }
  return rows
}

// ── Editing (Admin > Tenants > Menu) ─────────────────────────────────────

/** A place in the layout: a top row, or a link inside a group. */
export type MenuPos = { block: number; child?: number }

function cloneBlocks(blocks: MenuBlock[]): MenuBlock[] {
  return blocks.map((b) => (b.children ? { key: b.key, children: [...b.children] } : { key: b.key }))
}

function keyAt(blocks: MenuBlock[], pos: MenuPos): string | undefined {
  const b = blocks[pos.block]
  if (!b) return undefined
  return pos.child === undefined ? b.key : b.children?.[pos.child]
}

/**
 * Move the row at `from` so it lands just BEFORE `to` (positions in the
 * layout as it is now; `to.child` / `to.block` may be one past the end).
 * A group or a divider only moves among the top rows; a link may go into a
 * group or out to the top. Anything else leaves the layout as it was.
 */
export function moveMenuItem(blocks: MenuBlock[], from: MenuPos, to: MenuPos): MenuBlock[] {
  const key = keyAt(blocks, from)
  if (key === undefined) return blocks
  const movable = key !== MENU_DIVIDER && !isGroupKey(key)
  if (to.child !== undefined && !movable) return blocks
  const target = blocks[to.block]
  if (to.child !== undefined && (!target || !target.children)) return blocks
  if (to.child === undefined && to.block > blocks.length) return blocks

  const next = cloneBlocks(blocks)
  // Remove, then aim at the same place in the shortened list.
  let toBlock = to.block
  let toChild = to.child
  if (from.child === undefined) {
    next.splice(from.block, 1)
    if (from.block < toBlock) toBlock--
  } else {
    next[from.block].children!.splice(from.child, 1)
    if (toChild !== undefined && from.block === to.block && from.child < toChild) toChild--
  }
  if (toChild === undefined) next.splice(toBlock, 0, { key })
  else next[toBlock].children!.splice(toChild, 0, key)
  return next
}

/** One step up or down among its neighbours (same group, or the top rows). */
export function nudgeMenuItem(blocks: MenuBlock[], pos: MenuPos, dir: -1 | 1): MenuBlock[] {
  if (pos.child === undefined) {
    const to = pos.block + dir
    if (to < 0 || to >= blocks.length) return blocks
    return moveMenuItem(blocks, pos, { block: dir < 0 ? to : to + 1 })
  }
  const n = blocks[pos.block]?.children?.length ?? 0
  const to = pos.child + dir
  if (to < 0 || to >= n) return blocks
  return moveMenuItem(blocks, pos, { block: pos.block, child: dir < 0 ? to : to + 1 })
}

/**
 * Put a link in a group (at its end), or at the top (`null`: just under the
 * group it was in, or where it is when already on top).
 */
export function moveMenuItemToGroup(blocks: MenuBlock[], pos: MenuPos, groupKey: string | null): MenuBlock[] {
  const key = keyAt(blocks, pos)
  if (key === undefined || key === MENU_DIVIDER || isGroupKey(key)) return blocks
  if (groupKey === null) {
    if (pos.child === undefined) return blocks
    return moveMenuItem(blocks, pos, { block: pos.block + 1 })
  }
  const g = blocks.findIndex((b) => b.key === groupKey && !!b.children)
  if (g < 0 || (pos.child !== undefined && pos.block === g)) return blocks
  return moveMenuItem(blocks, pos, { block: g, child: blocks[g].children!.length })
}

/** Add a divider at the end of the menu. */
export function addMenuDivider(blocks: MenuBlock[]): MenuBlock[] {
  if (blocks.at(-1)?.key === MENU_DIVIDER) return blocks
  return [...cloneBlocks(blocks), { key: MENU_DIVIDER }]
}

/** Take out a divider. */
export function removeMenuDivider(blocks: MenuBlock[], block: number): MenuBlock[] {
  if (blocks[block]?.key !== MENU_DIVIDER) return blocks
  const next = cloneBlocks(blocks)
  next.splice(block, 1)
  return next
}
