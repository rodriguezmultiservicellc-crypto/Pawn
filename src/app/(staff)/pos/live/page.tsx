import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadLiveHolds, loadLiveShareShop } from '@/lib/store/live-orders'
import { loadLayawayTerms } from '@/lib/pos/layaway-terms-server'
import { loadTaxRates } from '@/lib/pos/sales-tax-server'
import LiveSaleContent from './content'
import { loadPaymentTypes } from '@/lib/pos/payment-types-server'

export const dynamic = 'force-dynamic'

/**
 * /pos/live — Live Sale (TikTok live, patches/0152). Scan the piece, type the
 * buyer's TikTok username, Hold: the piece leaves stock and the buyer gets a
 * pay link. Paid holds become online orders (Online orders queue). The
 * winner may pay by Zelle (the clerk records it) or the hold may become a
 * layaway (patches/0170).
 */
export default async function LiveSalePage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.can('pos.sell')) redirect('/dashboard')

  const [{ data: tenant }, { data: settings }, { data: store }, share, layawayTerms, taxRates] = await Promise.all([
    ctx.supabase
      .from('tenants')
      .select('has_retail, timezone')
      .eq('id', ctx.tenantId)
      .maybeSingle(),
    // settings is owner-only under RLS (rule 53): service role after the role check above.
    createAdminClient().from('settings').select('live_hold_hours').eq('tenant_id', ctx.tenantId).maybeSingle(),
    ctx.supabase.from('public_store_settings').select('checkout_enabled').eq('tenant_id', ctx.tenantId).maybeSingle(),
    loadLiveShareShop(ctx.tenantId),
    loadLayawayTerms(ctx.supabase, ctx.tenantId, { activeOnly: true }),
    loadTaxRates(ctx.supabase, ctx.tenantId, { activeOnly: true }),
  ])
  if (!tenant?.has_retail) redirect('/dashboard')

  const holds = await loadLiveHolds(ctx.tenantId)
  return (
    <LiveSaleContent
      holds={holds}
      holdHours={settings?.live_hold_hours ?? 48}
      checkoutReady={store?.checkout_enabled === true}
      share={share}
      layawayTerms={layawayTerms}
      canEditLayawayTerms={ctx.can('settings.layaway_terms')}
      paymentTypes={await loadPaymentTypes(ctx.tenantId, { activeOnly: true })}
      timezone={tenant.timezone}
      taxRates={taxRates}
    />
  )
}
