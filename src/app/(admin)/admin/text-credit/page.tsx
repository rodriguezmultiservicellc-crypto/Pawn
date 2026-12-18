import { requireSuperAdmin } from '@/lib/supabase/guards'
import { loadCreditSettings } from '@/lib/campaigns/credit-server'
import { loadCampaignCosts } from '@/lib/campaigns/cost-server'
import { loadHold, readTwilioBalanceUnits } from '@/lib/campaigns/twilio-guard-server'
import { toCents } from '@/lib/campaigns/model'
import AdminTextCreditContent, { type StoreBalance } from './content'

export const dynamic = 'force-dynamic'

/** /admin/text-credit — Sol's rate per SMS part, every store's balance (patches/0310) and the campaigns' cost check (patches/0314). Superadmin only. */
export default async function AdminTextCreditPage() {
  const { admin } = await requireSuperAdmin()
  const [settings, balances, tenants, costs, twilioBalance, hold] = await Promise.all([
    loadCreditSettings(),
    admin.rpc('text_credit_balances'),
    admin.from('tenants').select('id, name, dba').eq('is_active', true).is('deleted_at', null).neq('tenant_type', 'chain_hq').order('name').limit(1000),
    loadCampaignCosts(),
    readTwilioBalanceUnits(),
    loadHold(),
  ])
  const twilio = { balanceUnits: twilioBalance, held: hold?.reason ?? null }
  if (balances.error || tenants.error) {
    console.error('[admin.text-credit] load', balances.error?.message ?? tenants.error?.message)
    return <AdminTextCreditContent settings={settings} stores={null} costs={costs} twilio={twilio} />
  }
  const byTenant = new Map((balances.data ?? []).map((b) => [b.tenant_id, b]))
  const stores: StoreBalance[] = (tenants.data ?? []).map((t) => {
    const b = byTenant.get(t.id)
    return {
      id: t.id,
      name: t.dba?.trim() || t.name,
      balanceCents: b ? (toCents(b.balance as unknown as string) ?? 0) : 0,
      lastAt: b?.last_entry_at ?? null,
    }
  })
  stores.sort((a, b) => b.balanceCents - a.balanceCents || a.name.localeCompare(b.name))
  return <AdminTextCreditContent settings={settings} stores={stores} costs={costs} twilio={twilio} />
}
