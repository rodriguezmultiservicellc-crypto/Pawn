/**
 * A website suspended for billing (rule 70) is not live for customer links:
 * order messages and the feed / canonical links fall back to Sol's own pages.
 * Database faked (filters applied to rows in memory).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

type Row = Record<string, unknown>
let sites: Row[] = []

function query() {
  const filters: Array<(r: Row) => boolean> = []
  const q = {
    select: () => q,
    eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), q),
    is: (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), q),
    not: (c: string, op: string, v: unknown) => {
      if (op !== 'is' || v !== null) throw new Error('unsupported not()')
      filters.push((r) => (r[c] ?? null) !== null)
      return q
    },
    order: () => q,
    limit: () => q,
    maybeSingle: async () => {
      const hit = sites
        .filter((r) => filters.every((f) => f(r)))
        .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
      return { data: hit[0] ?? null, error: null }
    },
  }
  return q
}
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ from: query }) }))

const { siteOrderTemplate, siteLinks } = await import('./links-server')

const site = (id: string, over: Row = {}): Row => ({
  id,
  tenant_id: 't1',
  deleted_at: null,
  billing_suspended_at: null,
  approval: 'approved',
  created_at: `2026-12-0${id.slice(-1)}T00:00:00Z`,
  hosts: [`${id}.example.com`],
  order_page_template: `https://${id}.example.com/o/{token}`,
  product_page_template: `https://${id}.example.com/p/{sku}`,
  pieces: 'all',
  ...over,
})

beforeEach(() => {
  sites = []
})

describe('siteOrderTemplate', () => {
  it("a live site: its order page", async () => {
    sites = [site('s1')]
    expect(await siteOrderTemplate('t1', 's1')).toBe('https://s1.example.com/o/{token}')
  })

  it("a suspended site: null (Sol's own order page)", async () => {
    sites = [site('s1', { billing_suspended_at: '2026-12-10T00:00:00Z' })]
    expect(await siteOrderTemplate('t1', 's1')).toBeNull()
  })
})

describe('siteLinks', () => {
  it('skips a suspended site and takes the oldest live one', async () => {
    sites = [site('s1', { billing_suspended_at: '2026-12-10T00:00:00Z' }), site('s2')]
    expect(await siteLinks('t1')).toEqual({ productTemplate: 'https://s2.example.com/p/{sku}', home: 'https://s2.example.com/', pieces: 'all' })
  })

  it('skips a website Sol has not approved (patches/0265): pending or declined', async () => {
    sites = [site('s1', { approval: 'pending' }), site('s2', { approval: 'declined' }), site('s3')]
    expect(await siteLinks('t1')).toEqual({ productTemplate: 'https://s3.example.com/p/{sku}', home: 'https://s3.example.com/', pieces: 'all' })
    expect(await siteOrderTemplate('t1', 's1')).toBeNull()
  })

  it("every site suspended: null (Sol's own catalog)", async () => {
    sites = [site('s1', { billing_suspended_at: '2026-12-10T00:00:00Z' })]
    expect(await siteLinks('t1')).toBeNull()
  })
})
