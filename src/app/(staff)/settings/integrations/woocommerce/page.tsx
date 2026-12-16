import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { loadWooChannel } from '@/lib/channels/woocommerce/connect-server'
import WooSettingsContent, { type WooView } from './content'

/** Import products copies pictures for up to 200 pieces in one press. */
export const maxDuration = 300

/**
 * Settings → Integrations → WooCommerce (patches/0283, rule 73). Everyone who
 * sees Settings sees the state; the buttons follow the person: connect / test
 * / disconnect = owner or chain_admin, link by SKU =
 * 'integrations.channels'. Nothing here calls the site while rendering.
 */
export default async function WooSettingsPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.can('settings.view')) redirect('/dashboard')

  const row = await loadWooChannel(ctx.tenantId)
  const report = (row?.reconcileReport ?? null) as { checked?: number; drift_count?: number; queued?: number } | null

  const view: WooView = {
    isOwner: ctx.tenantRole === 'owner' || ctx.tenantRole === 'chain_admin',
    canLink: ctx.can('integrations.channels'),
    status: row?.status ?? 'disconnected',
    siteUrl: row?.siteUrl ?? null,
    hasKeys: !!row?.hasKeys,
    connectedAt: row?.connectedAt ?? null,
    lastOkAt: row?.lastOkAt ?? null,
    lastError: row?.lastError ?? null,
    ordersPolledAt: row?.ordersPolledAt ?? null,
    reconciledAt: row?.reconciledAt ?? null,
    report: report
      ? { checked: Number(report.checked ?? 0), drift: Number(report.drift_count ?? 0), queued: Number(report.queued ?? 0) }
      : null,
  }
  return <WooSettingsContent view={view} />
}
