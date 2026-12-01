/**
 * Loads the combined receipt of layaways paid together
 * (layaway_payments.payment_group_id, patches/0163). Server-only.
 *
 * Tenant-scoped: every query filters by `tenantId` on top of RLS. The caller
 * MUST gate with requireRoleInTenant() first. Null when no payment of this
 * shop carries the group id — the route answers 404.
 */

import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { loadShopLogo } from '@/lib/branding/logo-server'
import { en } from '@/lib/i18n/en'
import { es } from '@/lib/i18n/es'
import { loadTenantRules } from '@/lib/jurisdictions/load'
import type { LayawayGroupReceiptDoc } from './layaway-group-receipt'

const r2 = (x: number): number => Math.round(x * 100) / 100

export async function loadLayawayGroupReceipt(args: {
  supabase: SupabaseClient<Database>
  tenantId: string
  groupId: string
}): Promise<{ doc: LayawayGroupReceiptDoc; layawayIds: string[] } | null> {
  const { supabase, tenantId, groupId } = args

  const { data: group, error } = await supabase
    .from('layaway_payments')
    .select('id, layaway_id, amount, payment_method, occurred_at')
    .eq('tenant_id', tenantId)
    .eq('payment_group_id', groupId)
    .is('deleted_at', null)
  if (error) throw new Error(`layaway_group_failed: ${error.message}`)
  if (!group || group.length === 0) return null
  const layawayIds = [...new Set(group.map((p) => p.layaway_id))]

  const [laysRes, paysRes, tenantRes, rules, logo] = await Promise.all([
    supabase
      .from('layaways')
      .select('id, layaway_number, total_due, sale_id, customer:customers(first_name, last_name)')
      .eq('tenant_id', tenantId)
      .in('id', layawayIds),
    // Every payment of these layaways: "paid to date" needs the ones before.
    supabase
      .from('layaway_payments')
      .select('id, layaway_id, amount, occurred_at, reverses_payment_id')
      .eq('tenant_id', tenantId)
      .in('layaway_id', layawayIds)
      .is('deleted_at', null)
      .limit(1000),
    supabase.from('tenants').select('name, dba, address, city, state, zip, phone').eq('id', tenantId).maybeSingle(),
    loadTenantRules(supabase, tenantId),
    loadShopLogo(tenantId),
  ])
  if (laysRes.error) throw new Error(`layaways_failed: ${laysRes.error.message}`)
  if (paysRes.error) throw new Error(`layaway_payments_failed: ${paysRes.error.message}`)
  if (tenantRes.error) throw new Error(`tenant_lookup_failed: ${tenantRes.error.message}`)
  const lays = laysRes.data ?? []
  const pays = paysRes.data ?? []
  if (pays.length >= 1000) throw new Error('layaway_payments_too_many')
  const tenant = tenantRes.data
  if (!tenant || lays.length === 0) return null

  const { data: items, error: itemsErr } = await supabase
    .from('sale_items')
    .select('sale_id, description, quantity, position')
    .eq('tenant_id', tenantId)
    .in('sale_id', lays.map((l) => l.sale_id))
    .is('deleted_at', null)
    .order('position', { ascending: true })
  if (itemsErr) throw new Error(`sale_items_failed: ${itemsErr.message}`)

  const lines = group
    .map((p) => {
      const lay = lays.find((l) => l.id === p.layaway_id)
      if (!lay) return null
      // Everything paid on this layaway up to and including this payment.
      const paidToDate = pays
        .filter((x) => x.layaway_id === p.layaway_id && (x.occurred_at < p.occurred_at || x.id === p.id))
        .reduce((s, x) => s + Number(x.amount), 0)
      return {
        layaway_number: lay.layaway_number ?? '',
        items: (items ?? [])
          .filter((it) => it.sale_id === lay.sale_id)
          .map((it) => (Number(it.quantity) > 1 ? `${Number(it.quantity)} × ${it.description}` : it.description)),
        amount: r2(Number(p.amount)),
        total_due: r2(Number(lay.total_due)),
        paid_to_date: r2(paidToDate),
        voided: pays.some((x) => x.reverses_payment_id === p.id),
      }
    })
    .filter((l): l is NonNullable<typeof l> => l != null)
    .sort((a, b) => a.layaway_number.localeCompare(b.layaway_number, 'en', { numeric: true }))
  if (lines.length === 0) return null

  const c = (lays[0] as unknown as { customer: { first_name: string; last_name: string } | null }).customer
  const first = group.slice().sort((a, b) => a.occurred_at.localeCompare(b.occurred_at))[0]
  return {
    doc: {
      logo,
      tenant,
      timezone: rules.timezone,
      i18n: { en, es },
      customer_name: c ? `${c.first_name} ${c.last_name}`.trim() : '—',
      paid_at: first.occurred_at,
      payment_method: first.payment_method,
      layaways: lines,
    },
    layawayIds,
  }
}
