import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { loadShopifyChannel } from '@/lib/channels/shopify/connect-server'
import { normalizeShopDomain, shopifyAppConfig, SHOPIFY_SCOPES } from '@/lib/channels/shopify/config'
import ShopifySettingsContent, { type ShopifyView } from './content'

type SearchParams = Promise<{ shop?: string; error?: string; connected?: string }>

/** Import products copies pictures for up to 200 pieces in one press. */
export const maxDuration = 300

/**
 * Settings → Integrations → Shopify (patches/0276, rule 73). Everyone who
 * sees Settings sees the state; the buttons follow the person: connect /
 * location / test / disconnect = owner or chain_admin, link by SKU =
 * 'integrations.channels'. Nothing here calls Shopify while rendering.
 */
export default async function ShopifySettingsPage(props: { searchParams: SearchParams }) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.can('settings.view')) redirect('/dashboard')

  const params = await props.searchParams
  const row = await loadShopifyChannel(ctx.tenantId)
  const report = (row?.reconcileReport ?? null) as { checked?: number; drift_count?: number; queued?: number } | null

  const view: ShopifyView = {
    tenantId: ctx.tenantId,
    configured: !!shopifyAppConfig(),
    isOwner: ctx.tenantRole === 'owner' || ctx.tenantRole === 'chain_admin',
    canLink: ctx.can('integrations.channels'),
    status: row?.status ?? 'disconnected',
    shopDomain: row?.shopDomain ?? null,
    hasToken: !!row?.hasToken,
    locationRef: row?.locationRef ?? null,
    onlineStore: !!row?.publicationRef,
    connectedAt: row?.connectedAt ?? null,
    lastOkAt: row?.lastOkAt ?? null,
    lastError: row?.lastError ?? null,
    reconciledAt: row?.reconciledAt ?? null,
    report: report
      ? { checked: Number(report.checked ?? 0), drift: Number(report.drift_count ?? 0), queued: Number(report.queued ?? 0) }
      : null,
    scopes: [...SHOPIFY_SCOPES],
    prefillShop: params.shop ? normalizeShopDomain(params.shop) : null,
    errorParam: params.error ? params.error.slice(0, 60) : null,
    connectedParam: params.connected === 'authorized' || params.connected === 'reauthorized' ? params.connected : null,
  }
  return <ShopifySettingsContent view={view} />
}
