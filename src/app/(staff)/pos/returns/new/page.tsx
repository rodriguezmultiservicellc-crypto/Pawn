import { redirect } from 'next/navigation'
import { isLightspeedOwned } from '@/lib/imports/lightspeed-owned'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import NewReturnForm, { type NewReturnSale } from './form'
import { toMoney } from '@/lib/pos/cart'
import type { ReturnPickerSaleItem } from '@/components/pos/ReturnPicker'

type SearchParams = Promise<{ sale?: string }>

export default async function NewReturnPage(props: {
  searchParams: SearchParams
}) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')

  const { data: tenant } = await ctx.supabase
    .from('tenants')
    .select('has_retail')
    .eq('id', ctx.tenantId)
    .maybeSingle()
  if (!tenant?.has_retail) redirect('/dashboard')

  const params = await props.searchParams
  const saleId = params.sale ?? null
  if (!saleId) redirect('/sessions')

  const { data: sale } = await ctx.supabase
    .from('sales')
    .select(
      'id, tenant_id, sale_number, status, subtotal, discount_amount, tax_amount, total, paid_total, returned_total, customer_id, legacy_ref',
    )
    .eq('id', saleId)
    .is('deleted_at', null)
    .maybeSingle()
  if (!sale) redirect('/sessions')
  // An imported (Lightspeed) sale is returned in Lightspeed (patches/0145),
  // unless it is a layaway that moved here (patches/0148).
  if (await isLightspeedOwned(ctx.supabase, sale)) redirect(`/pos/sales/${sale.id}`)

  const { data: itemsRows } = await ctx.supabase
    .from('sale_items')
    .select(
      'id, inventory_item_id, description, quantity, unit_price, line_total, returned_qty, tax_amount',
    )
    .eq('sale_id', sale.id)
    .is('deleted_at', null)
    .order('position', { ascending: true })

  const items: ReturnPickerSaleItem[] = (itemsRows ?? []).map((it) => ({
    id: it.id,
    description: it.description,
    quantity: Number(it.quantity),
    unit_price: Number(it.unit_price),
    line_total: Number(it.line_total),
    line_tax: it.tax_amount == null ? null : Number(it.tax_amount),
    returned_qty: Number(it.returned_qty ?? 0),
    has_inventory: !!it.inventory_item_id,
  }))

  // Refunding to store credit is only offered when the module is on AND
  // the sale has a customer to credit (patches/0053).
  const { data: scSettings } = await createAdminClient()
    .from('settings')
    .select('store_credit_enabled')
    .eq('tenant_id', sale.tenant_id)
    .maybeSingle()

  const view: NewReturnSale = {
    id: sale.id,
    sale_number: sale.sale_number ?? '',
    status: sale.status as NewReturnSale['status'],
    subtotal: toMoney(sale.subtotal),
    discount_amount: toMoney(sale.discount_amount),
    tax_amount: toMoney(sale.tax_amount),
    total: toMoney(sale.total),
    paid_total: toMoney(sale.paid_total),
    returned_total: toMoney(sale.returned_total ?? 0),
  }

  return (
    <NewReturnForm
      sale={view}
      items={items}
      storeCreditEnabled={scSettings?.store_credit_enabled === true}
      hasCustomer={!!sale.customer_id}
    />
  )
}
