import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { shopToday } from '@/lib/inventory/receiving-server'
import { loadCharges } from '@/lib/repair/partners-server'
import ReceivablesContent from './content'

/**
 * Accounting → Receivables (patches/0334, D3): what partner stores owe this
 * store for repair work it did for them (RC-######, written when the store
 * received the piece back). Paid outside Sol; recorded here, a mistake voided
 * by a reversal row. 'repair.partner_charges'.
 */
export default async function ReceivablesPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  await requirePermission(ctx.tenantId, 'repair.partner_charges')
  const admin = createAdminClient()
  const [charges, today] = await Promise.all([loadCharges(admin, ctx.tenantId), shopToday(ctx, ctx.tenantId)])
  return <ReceivablesContent charges={charges} today={today} />
}
