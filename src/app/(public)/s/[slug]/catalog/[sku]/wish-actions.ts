'use server'

/**
 * The heart on Sol's own online store (patches/0279): a public page, so the
 * database checks everything again (the shop by its slug, its Sales CRM, a
 * piece of its public catalog, the visitor's hourly limit). The answer never
 * says whether the shopper is a customer.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { storefrontWishSchema } from '@/lib/storefront/validation'
import { visitorHash } from '@/lib/store/wishlist-server'

export type HeartResult = { ok: true } | { ok: false; error: 'invalid' | 'off' | 'not_found' | 'rate_limited' | 'failed' }

export async function heartPieceAction(input: {
  slug: string
  sku: string
  email?: string
  phone?: string
  name?: string
  language?: 'en' | 'es'
  on: boolean
}): Promise<HeartResult> {
  if (typeof input?.slug !== 'string' || input.slug.length > 80) return { ok: false, error: 'invalid' }
  const parsed = storefrontWishSchema.safeParse({
    sku: input.sku,
    ...(input.email ? { email: input.email } : {}),
    ...(input.phone ? { phone: input.phone } : {}),
    ...(input.name ? { name: input.name } : {}),
    ...(input.language ? { language: input.language } : {}),
  })
  if (!parsed.success) return { ok: false, error: 'invalid' }
  const b = parsed.data
  const admin = createAdminClient()
  const nul = null as unknown as string
  const { data, error } = input.on
    ? await admin.rpc('public_store_wish_add', {
        p_slug: input.slug,
        p_sku: b.sku,
        p_email: b.email ?? nul,
        p_phone: b.phone ?? nul,
        p_name: b.name ?? nul,
        p_language: b.language ?? nul,
        p_ip_hash: await visitorHash(),
      })
    : await admin.rpc('public_store_wish_remove', {
        p_slug: input.slug,
        p_sku: b.sku,
        p_email: b.email ?? nul,
        p_phone: b.phone ?? nul,
      })
  if (error) {
    console.error('[store.heart]', error.message)
    return { ok: false, error: 'failed' }
  }
  if (['wish', 'lead', 'exists', 'removed', 'none'].includes(String(data))) return { ok: true }
  const code = String(data)
  return { ok: false, error: code === 'off' || code === 'not_found' || code === 'rate_limited' ? code : 'invalid' }
}
