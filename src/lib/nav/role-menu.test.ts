import { describe, expect, it } from 'vitest'
import { roleMenuBlocks } from './role-menu'
import { defaultMenuLayout } from './menu-layout'

const ALL_ON = { has_pawn: true, has_repair: true, has_retail: true, has_firearms: true }

describe('roleMenuBlocks', () => {
  it('offers the store menu with System tools as a group', () => {
    const blocks = roleMenuBlocks(defaultMenuLayout(), [], ALL_ON)
    const tools = blocks.find((b) => b.link.key === '#system-tools')
    expect(tools?.children?.map((l) => l.key)).toContain('/tools')
    expect(blocks.some((b) => b.link.key === '/dashboard' && !b.children)).toBe(true)
  })

  it('leaves out what the store hides and modules that are off', () => {
    const blocks = roleMenuBlocks(defaultMenuLayout(), ['/tools/game', '#repair'], { ...ALL_ON, has_firearms: false })
    const keys = blocks.flatMap((b) => [b.link.key, ...(b.children ?? []).map((c) => c.key)])
    expect(keys).not.toContain('/tools/game')
    expect(keys).not.toContain('#repair')
    expect(keys).not.toContain('/repair/new')
    expect(keys).not.toContain('#ffl')
  })

  it('drops a heading group with nothing left under it, keeps Inventory', () => {
    const toolKeys = defaultMenuLayout().blocks.find((b) => b.key === '#system-tools')!.children!
    const invKeys = defaultMenuLayout().blocks.find((b) => b.key === '/inventory')!.children!
    const blocks = roleMenuBlocks(defaultMenuLayout(), [...toolKeys, ...invKeys], ALL_ON)
    expect(blocks.some((b) => b.link.key === '#system-tools')).toBe(false)
    expect(blocks.find((b) => b.link.key === '/inventory')?.children).toEqual([])
  })
})
