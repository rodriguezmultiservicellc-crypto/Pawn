import { describe, expect, it } from 'vitest'
import { inventoryItemCreateSchema } from '@/lib/validations/inventory'
import { inventoryCategoryOf, inventoryFieldsFromCatalog, inventoryMetalOf } from './to-inventory'

describe('inventoryMetalOf', () => {
  it('maps the supplier words to our metals', () => {
    expect(inventoryMetalOf('14k White Gold')).toBe('white_gold')
    expect(inventoryMetalOf('14K Yellow Gold')).toBe('gold')
    expect(inventoryMetalOf('10k Rose Gold')).toBe('rose_gold')
    expect(inventoryMetalOf('14k Two-tone Gold')).toBe('mixed')
    expect(inventoryMetalOf('Sterling Silver')).toBe('silver')
    expect(inventoryMetalOf('Platinum')).toBe('platinum')
    expect(inventoryMetalOf('Stainless Steel')).toBe('stainless_steel')
    expect(inventoryMetalOf('Leather')).toBe('other')
    expect(inventoryMetalOf(null)).toBeNull()
  })
})

describe('inventoryCategoryOf', () => {
  it('maps the supplier category, else the description', () => {
    expect(inventoryCategoryOf('Rings', null)).toBe('ring')
    expect(inventoryCategoryOf('Chains', null)).toBe('chain')
    expect(inventoryCategoryOf(null, 'Sterling Silver Cross Pendant')).toBe('pendant')
    expect(inventoryCategoryOf('Earrings', null)).toBe('earrings')
    expect(inventoryCategoryOf(null, 'Mystery')).toBe('other')
  })
})

describe('inventoryFieldsFromCatalog', () => {
  const item = {
    style_number: 'Y4479CAM',
    description: '14k White Gold Cameo Ring',
    category: 'Rings',
    metal: '14k White Gold',
    karat: '14K',
    weight_grams: 4.27,
    cost: 600,
    image_urls: ['https://images.jewelers.services/qgrepo/Y4479CAM.jpg'],
  }
  const fields = inventoryFieldsFromCatalog(item, { supplierName: 'Quality Gold', vendorName: 'QualityGold', price: 1200, today: '2026-12-09' })

  it('fills a new piece the New item checks accept', () => {
    const parsed = inventoryItemCreateSchema.safeParse(fields)
    expect(parsed.success).toBe(true)
    if (!parsed.success) return
    expect(parsed.data).toMatchObject({
      description: '14k White Gold Cameo Ring',
      category: 'ring',
      brand: 'Quality Gold',
      model: 'Y4479CAM',
      metal: 'white_gold',
      karat: '14K',
      source: 'new_stock',
      source_vendor: 'QualityGold',
      status: 'available',
    })
    expect(Number(parsed.data.cost_basis)).toBe(600)
    expect(Number(parsed.data.list_price)).toBe(1200)
  })

  it('notes the supplier, style and first picture link for staff', () => {
    expect(fields.staff_memo).toBe('Quality Gold Y4479CAM · https://images.jewelers.services/qgrepo/Y4479CAM.jpg')
  })
})

describe('receivingDraftFromCatalog', () => {
  it('fills one per-piece group from the catalog item', async () => {
    const { receivingDraftFromCatalog } = await import('./to-inventory')
    const { purityFromWords } = await import('@/lib/spot-prices/purity')
    const d = receivingDraftFromCatalog(
      { style_number: 'Y4479CAM', description: '14k White Gold Cameo Ring', category: 'Rings', metal: '14k White Gold', karat: '14K', weight_grams: 4.27, cost: 600 },
      { supplierName: 'Quality Gold', price: 1200, purityOf: (m, k) => purityFromWords(m, k) },
    )
    expect(d).toEqual({
      metal: 'white_gold',
      karat: '14',
      rate: '600',
      label: 'Quality Gold Y4479CAM',
      description: '14k White Gold Cameo Ring (Y4479CAM)',
      category: 'ring',
      weight: '4.27',
      listPrice: '1200',
      imageUrls: [],
    })
  })

  it('leaves the cost empty when the catalog has none', async () => {
    const { receivingDraftFromCatalog } = await import('./to-inventory')
    const d = receivingDraftFromCatalog(
      { style_number: 'X1', description: null, category: null, metal: null, karat: null, weight_grams: null, cost: null },
      { supplierName: 'Quality Gold', price: null, purityOf: () => '' },
    )
    expect(d.rate).toBe('')
    expect(d.metal).toBe('other')
    expect(d.description).toBe('X1 (X1)')
  })
})
