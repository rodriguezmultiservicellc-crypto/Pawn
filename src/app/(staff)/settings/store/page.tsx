import { redirect } from 'next/navigation'
import { fractionToPercent } from '@/lib/format/money'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { onlineStripeReady } from '@/lib/stripe/online'
import { storeBaseUrl } from '@/lib/tenant-resolver'
import { feedEligible } from '@/lib/store/feed'
import { loadFeedItems } from '@/lib/store/feed-data'
import { flyerHref } from '@/lib/store/flyer'
import StoreSettingsContent from './content'
import type { StoreSettingsInput } from '@/lib/store/settings'

export const dynamic = 'force-dynamic'

const EDIT = new Set(['owner', 'chain_admin'])

/**
 * /settings/store — online checkout, delivery, tax, card limit, policies, branding.
 * View: 'settings.view' (managers by default, read-only). Edit: owner / chain_admin.
 */
export default async function StoreSettingsPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.can('settings.view')) redirect('/dashboard')
  const canEdit = !!ctx.tenantRole && EDIT.has(ctx.tenantRole)

  const [{ data: s }, { data: t }, stripe] = await Promise.all([
    // settings is owner-only under RLS (rule 53): service role after the role check above.
    createAdminClient()
      .from('settings')
      .select(
        'online_checkout_enabled, default_tax_rate, online_pickup_enabled, online_ship_enabled, ship_flat_rate, ship_free_over, ship_signature_over, online_order_max, online_reservation_minutes, live_hold_hours, zelle_recipient, zelle_name, zelle_hold_hours, store_return_policy_en, store_return_policy_es, store_shipping_policy_en, store_shipping_policy_es, store_tagline_en, store_tagline_es, store_accent_color, product_feed_enabled',
      )
      .eq('tenant_id', ctx.tenantId)
      .maybeSingle(),
    ctx.supabase
      .from('tenants')
      .select('public_landing_enabled, public_catalog_enabled, public_slug, has_retail, custom_domain, custom_domain_token, custom_domain_verified_at, name, dba')
      .eq('id', ctx.tenantId)
      .maybeSingle(),
    onlineStripeReady(ctx.tenantId),
  ])

  const initial: StoreSettingsInput = {
    online_checkout_enabled: s?.online_checkout_enabled ?? false,
    online_pickup_enabled: s?.online_pickup_enabled ?? true,
    online_ship_enabled: s?.online_ship_enabled ?? false,
    ship_flat_rate: Number(s?.ship_flat_rate ?? 0),
    ship_free_over: s?.ship_free_over == null ? '' : Number(s.ship_free_over),
    ship_signature_over: s?.ship_signature_over == null ? '' : Number(s.ship_signature_over),
    online_order_max: Number(s?.online_order_max ?? 2500),
    online_reservation_minutes: s?.online_reservation_minutes ?? 30,
    live_hold_hours: s?.live_hold_hours ?? 48,
    zelle_recipient: s?.zelle_recipient ?? '',
    zelle_name: s?.zelle_name ?? '',
    zelle_hold_hours: s?.zelle_hold_hours ?? 24,
    store_return_policy_en: s?.store_return_policy_en ?? '',
    store_return_policy_es: s?.store_return_policy_es ?? '',
    store_shipping_policy_en: s?.store_shipping_policy_en ?? '',
    store_shipping_policy_es: s?.store_shipping_policy_es ?? '',
    store_tagline_en: s?.store_tagline_en ?? '',
    store_tagline_es: s?.store_tagline_es ?? '',
    store_accent_color: s?.store_accent_color ?? '',
    product_feed_enabled: s?.product_feed_enabled ?? false,
  }

  const catalogLive = !!(t?.public_landing_enabled && t.public_catalog_enabled && t.public_slug && t.has_retail)
  // Counts come from the same public views the feed reads.
  const [feedBase, feedItems] = catalogLive && t?.public_slug
    ? await Promise.all([storeBaseUrl(t.public_slug), loadFeedItems(ctx.tenantId)])
    : [null, []]

  return (
    <StoreSettingsContent
      initial={initial}
      taxPercent={fractionToPercent(Number(s?.default_tax_rate ?? 0))}
      canEdit={canEdit}
      catalogLive={catalogLive}
      stripeConnected={stripe}
      storeUrl={catalogLive && t?.public_slug ? `/s/${t.public_slug}/catalog` : null}
      // The QR flyer of the online store: catalog live + 'pos.sell' (the page checks both again).
      flyerHref={catalogLive && ctx.can('pos.sell') ? flyerHref('portrait') : null}
      domain={{
        domain: t?.custom_domain ?? null,
        // The token is only for the owner to paste into DNS.
        token: canEdit ?(t?.custom_domain_token ?? null) : null,
        verified: !!t?.custom_domain_verified_at,
        shopName: t?.dba?.trim() || t?.name || '',
      }}
      // Websites and their API tokens: owner / chain_admin only, retail stores (patches/0253).
      websitesHref={canEdit && t?.has_retail ? '/settings/store/websites' : null}
      feed={{
        url: feedBase ? `${feedBase}/feeds/products.xml` : null,
        published: initial.product_feed_enabled === true,
        total: feedItems.length,
        inFeed: feedItems.filter(feedEligible).length,
      }}
    />
  )
}
