import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { clientelingOn } from '@/lib/clienteling/server'
import { CustomerCrmTab } from '@/components/clienteling/CustomerCrmTab'
import type { ContactStart } from '@/components/clienteling/CustomerContactCard'
import SalesCrmFrame from './content'

type Params = Promise<{ id: string }>
type SearchParams = Promise<{
  do?: string | string[]
  followup?: string | string[]
  channel?: string | string[]
}>

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The address's own query string, to carry it through a redirect. */
function queryOf(search: Record<string, string | string[] | undefined>): string {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(search)) {
    if (typeof v === 'string') q.set(k, v)
  }
  const s = q.toString()
  return s ? `?${s}` : ''
}

/**
 * /customers/<id>/sales-crm — the customer's Sales CRM (rule 68; it was a tab
 * of the customer page until 2026-12-15). The store's switch AND
 * 'clienteling.use'; a phone locked to quick intake holds no CRM permission
 * (its permissions are cut in getCtx, rule 64) and never gets past the proxy.
 * Without them the customer page opens instead, as it did without the tab.
 */
export default async function CustomerSalesCrmPage(props: { params: Params; searchParams: SearchParams }) {
  const { id } = await props.params
  const search = await props.searchParams
  // `?do=log|message&followup=<id>&channel=sms|email`: a follow-up row's Log /
  // Message button. Only shapes are checked here — anything else is dropped.
  // CustomerCrmTab keeps the follow-up only when it is an OPEN follow-up of
  // THIS customer the person may act on; the actions check everything again.
  const start: ContactStart = {
    form: search.do === 'log' || search.do === 'message' ? search.do : null,
    followupId: typeof search.followup === 'string' && UUID.test(search.followup) ? search.followup : null,
    channel: search.channel === 'sms' || search.channel === 'email' ? search.channel : null,
  }
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')

  // The same read as the customer page: this store, not deleted.
  const { data: customer } = await ctx.supabase
    .from('customers')
    .select('id, first_name, last_name, middle_name, date_of_birth')
    .eq('id', id)
    .eq('tenant_id', ctx.tenantId)
    .is('deleted_at', null)
    .maybeSingle()

  if (!customer) {
    // A record merged into another one (patches/0091): old links open the
    // survivor's Sales CRM. Follow a short chain, like the customer page.
    let target: string | null = id
    for (let hop = 0; hop < 5 && target; hop++) {
      const { data: row }: { data: { merged_into_id: string | null; deleted_at: string | null } | null } =
        await ctx.supabase
          .from('customers')
          .select('merged_into_id, deleted_at')
          .eq('id', target)
          .eq('tenant_id', ctx.tenantId)
          .maybeSingle()
      if (!row) break
      if (!row.deleted_at) redirect(`/customers/${target}/sales-crm${queryOf(search)}`)
      target = row.merged_into_id
    }
    redirect('/customers')
  }

  if (!ctx.can('clienteling.use') || !(await clientelingOn(ctx.tenantId))) redirect(`/customers/${customer.id}`)

  const name = `${customer.last_name}, ${customer.first_name}${customer.middle_name ? ` ${customer.middle_name}` : ''}`
  return (
    <SalesCrmFrame customerId={customer.id} customerName={name}>
      <CustomerCrmTab
        tenantId={ctx.tenantId}
        customerId={customer.id}
        userId={ctx.userId}
        can={ctx.can}
        birthday={customer.date_of_birth}
        start={start}
      />
    </SalesCrmFrame>
  )
}
