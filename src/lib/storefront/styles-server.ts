import 'server-only'

/**
 * The style list a shop sees on Settings → Websites, read from the catalog
 * cache (patches/0257) with Sol's prices. Service role: call only after the
 * owner check (the tables have RLS on and NO policy). A failed read throws —
 * never an empty list (rule 53).
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { buildStyleOptions, siteStyleOf, type StyleOption } from './styles'

export async function loadStyleOptions(tenantId: string): Promise<StyleOption[]> {
  const admin = createAdminClient()
  const [styles, colors, prices, sites] = await Promise.all([
    admin
      .from('storefront_styles')
      .select('slug, name_en, name_es, description_en, description_es, preview_image_url, demo_url, premium_hint, sort, removed_at'),
    admin.from('storefront_style_colors').select('style_slug, slug, name_en, name_es, swatch, sort, removed_at'),
    admin.from('billing_addon_prices').select('code, amount_monthly').like('code', 'style:%'),
    admin
      .from('storefront_sites')
      .select('style, style_variation')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null),
  ])
  const failed = styles.error ?? colors.error ?? prices.error ?? sites.error
  if (failed) throw new Error(`style options: ${failed.message}`)
  return buildStyleOptions({
    styles: styles.data ?? [],
    colors: colors.data ?? [],
    prices: prices.data ?? [],
    inUse: (sites.data ?? []).map((s) => siteStyleOf(s)),
  })
}
