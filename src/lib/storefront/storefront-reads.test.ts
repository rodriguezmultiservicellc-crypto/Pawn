import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/** The public views are the gate (contract section 2): the read module may name nothing else. */
const source = readFileSync(resolve(__dirname, 'reads-server.ts'), 'utf8')

describe('reads-server.ts reads only the public views', () => {
  it('every .from() is a public_ view, named as a literal', () => {
    const tables = [...source.matchAll(/\.from\('([a-z_]+)'\)/g)].map((m) => m[1])
    expect(tables.length).toBeGreaterThan(0)
    expect(tables.length).toBe((source.match(/\.from\(/g) ?? []).length)
    for (const t of tables) expect(t.startsWith('public_')).toBe(true)
  })
  it('every .rpc() is the catalog page or the sold stub (both read the public views), named as a literal', () => {
    const fns = [...source.matchAll(/\.rpc\('([a-z_]+)'/g)].map((m) => m[1])
    expect(fns.length).toBe((source.match(/\.rpc\(/g) ?? []).length)
    for (const f of fns) expect(['storefront_items_page', 'storefront_sold_item']).toContain(f)
  })
  it("every catalog read takes the calling site (its Pieces on this website, patches/0259)", () => {
    expect(source).toMatch(/p_site_id: siteId,\s*\n\s*p_tenant_id: tenantId/)
    expect(source).toMatch(/\{ p_site_id: siteId, p_tenant_id: tenantId, p_sku: sku \}/)
  })
  it('never selects the serial number', () => {
    expect(source).not.toMatch(/serial_number/)
  })
})
