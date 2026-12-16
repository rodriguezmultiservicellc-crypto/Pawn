import { describe, expect, it } from 'vitest'
import { storefrontWishSchema } from './validation'

describe('storefrontWishSchema (POST / DELETE /wishlist)', () => {
  it('takes a SKU with an email, a phone, or both', () => {
    expect(storefrontWishSchema.safeParse({ sku: 'RNG-1', email: 'ana@example.com' }).success).toBe(true)
    expect(storefrontWishSchema.safeParse({ sku: 'RNG-1', phone: '(813) 555-0199' }).success).toBe(true)
    expect(storefrontWishSchema.safeParse({ sku: 'RNG-1', email: 'a@b.co', phone: '+1 813 555 0199', name: 'Ana', language: 'es' }).success).toBe(true)
  })

  it('refuses a heart with no way to reach the shopper', () => {
    expect(storefrontWishSchema.safeParse({ sku: 'RNG-1' }).success).toBe(false)
    expect(storefrontWishSchema.safeParse({ sku: 'RNG-1', phone: '555-0199' }).success).toBe(false)
    expect(storefrontWishSchema.safeParse({ sku: 'RNG-1', email: 'not-an-email' }).success).toBe(false)
  })

  it('refuses unknown keys, letters in a phone, and other languages', () => {
    expect(storefrontWishSchema.safeParse({ sku: 'RNG-1', email: 'a@b.co', customer_id: 'x' }).success).toBe(false)
    expect(storefrontWishSchema.safeParse({ sku: 'RNG-1', phone: '813-CALL-NOW' }).success).toBe(false)
    expect(storefrontWishSchema.safeParse({ sku: 'RNG-1', email: 'a@b.co', language: 'fr' }).success).toBe(false)
    expect(storefrontWishSchema.safeParse({ sku: '', email: 'a@b.co' }).success).toBe(false)
  })
})
