import { MENU_LINKS, isMenuLinkHidden, menuLinkModuleOn, type MenuLink } from './menu-links'
import { MENU_DIVIDER, type MenuLayout } from './menu-layout'

/**
 * The side menu as Settings > Roles offers it (patches/0203): the store's
 * menu — its order, its groups, only links the store shows and whose module
 * is on — so the owner ticks what a ROLE sees out of what the store has.
 * Pure; the browser imports it.
 */

export type RoleMenuBlock = {
  link: MenuLink
  /** The group's links; undefined for a lone link. */
  children?: MenuLink[]
}

type Modules = { has_pawn: boolean; has_repair: boolean; has_retail: boolean; has_firearms: boolean; has_clienteling?: boolean }

const LINK_BY_KEY = new Map(MENU_LINKS.map((l) => [l.key, l]))

export function roleMenuBlocks(layout: MenuLayout, storeHidden: ReadonlyArray<string>, modules: Modules): RoleMenuBlock[] {
  const hidden = new Set(storeHidden)
  const shows = (l: MenuLink) => menuLinkModuleOn(l, modules) && !isMenuLinkHidden(hidden, { href: l.key, group: l.group })
  const out: RoleMenuBlock[] = []
  for (const b of layout.blocks) {
    if (b.key === MENU_DIVIDER) continue
    const link = LINK_BY_KEY.get(b.key)
    if (!link || !shows(link)) continue
    if (!b.children) {
      out.push({ link })
      continue
    }
    const children = b.children.map((k) => LINK_BY_KEY.get(k)).filter((l): l is MenuLink => !!l && shows(l))
    // Inventory's own row is a page too ("View inventory"); every other
    // group is only a heading and is gone with nothing under it.
    if (children.length === 0 && link.key !== '/inventory') continue
    out.push({ link, children })
  }
  return out
}
