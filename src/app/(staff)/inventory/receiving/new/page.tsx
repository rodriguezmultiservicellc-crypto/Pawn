import { loadVendors, receivingContext } from '@/lib/inventory/receiving-server'
import { loadTenantRules } from '@/lib/jurisdictions/load'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import ReceiveWizard from './wizard'

/** /inventory/receiving/new — the Receive inventory wizard (patches/0140). */
export default async function ReceiveInventoryPage() {
  const { ctx, tenantId } = await receivingContext()
  const [vendors, rules] = await Promise.all([loadVendors(tenantId), loadTenantRules(ctx.supabase, tenantId)])
  // The shop's day, not UTC's (rule 18).
  return <ReceiveWizard vendors={vendors} today={todayInTimezone(rules.timezone)} canMemo={ctx.can('inventory.memo')} />
}
