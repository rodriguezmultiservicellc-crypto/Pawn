import { redirect } from 'next/navigation'
import { headers } from 'next/headers'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  CUSTOMER_DOCUMENTS_BUCKET,
  getSignedUrl,
} from '@/lib/supabase/storage'
import CustomerDetail, { type CustomerDocumentItem } from './content'
import { CustomerCrmTab } from '@/components/clienteling/CustomerCrmTab'
import type { ContactStart } from '@/components/clienteling/CustomerContactCard'
import { layawayIdOf } from '@/lib/pos/sale-href'
import type { OfacScreeningView } from '@/components/customers/OfacPanel'
import type { OfacMatch } from '@/lib/compliance/ofac/match'
import { loadConsentHistory, loadTextConsent } from '@/lib/comms/messages-panel'
import { TEXT_CONSENT_PERMISSION } from '@/lib/comms/message-roles'
import { loadCustomerAlerts } from '@/lib/customers/alerts-server'
import type {
  LayawayStatus,
  Language,
  LoyaltyEventKind,
  RepairStatus,
  SaleKind,
  SaleStatus,
  ServiceType,
  StoreCreditEventKind,
} from '@/types/database-aliases'

type Params = Promise<{ id: string }>
type SearchParams = Promise<{
  merged?: string | string[]
  tab?: string | string[]
  do?: string | string[]
  followup?: string | string[]
  channel?: string | string[]
}>

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async function CustomerDetailPage(props: {
  params: Params
  searchParams: SearchParams
}) {
  const { id } = await props.params
  const search = await props.searchParams
  const justMerged = search.merged === '1'
  const openCrmTab = search.tab === 'crm'
  // `?do=log|message&followup=<id>&channel=sms|email`: a follow-up row's Log /
  // Message button. Only shapes are checked here — anything else is dropped.
  // CustomerCrmTab keeps the follow-up only when it is an OPEN follow-up of
  // THIS customer the person may act on; the actions check everything again.
  const contactStart: ContactStart = {
    form: search.do === 'log' || search.do === 'message' ? search.do : null,
    followupId: typeof search.followup === 'string' && UUID.test(search.followup) ? search.followup : null,
    channel: search.channel === 'sms' || search.channel === 'email' ? search.channel : null,
  }
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')

  const { data: customer } = await ctx.supabase
    .from('customers')
    .select(
      'id, tenant_id, first_name, last_name, middle_name, date_of_birth, photo_url, phone, phone_alt, email, address1, address2, city, state, zip, country, id_type, id_number, id_state, id_country, id_expiry, comm_preference, language, marketing_opt_in, height_inches, weight_lbs, sex, hair_color, eye_color, race, identifying_marks, place_of_employment, notes, tags, is_banned, banned_reason, banned_at, banned_by, auth_user_id, created_at, updated_at',
    )
    .eq('id', id)
    .eq('tenant_id', ctx.tenantId)
    .is('deleted_at', null)
    .maybeSingle()

  if (!customer) {
    // A record merged into another one (patches/0091): old links open the
    // survivor. Follow a short chain in case the survivor was merged later.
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
      if (!row.deleted_at) redirect(`/customers/${target}`)
      target = row.merged_into_id
    }
    redirect('/customers')
  }

  // Portal-invite status: most-recent invite + whether the customer has
  // a live client membership at this tenant. Both queries via admin
  // client because user_tenants/customer_portal_invites RLS would hide
  // the auth.users-linked rows from a non-member context for the
  // portal user.
  const admin = createAdminClient()
  const { data: lastInviteRow } = await admin
    .from('customer_portal_invites')
    .select('created_at, expires_at, consumed_at')
    .eq('customer_id', id)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle<{
      created_at: string
      expires_at: string
      consumed_at: string | null
    }>()

  let hasPortalAccess = false
  if (customer.auth_user_id) {
    const { data: membership } = await admin
      .from('user_tenants')
      .select('role, is_active')
      .eq('user_id', customer.auth_user_id)
      .eq('tenant_id', customer.tenant_id)
      .eq('role', 'client')
      .eq('is_active', true)
      .maybeSingle()
    hasPortalAccess = !!membership
  }

  const canManagePortal = ctx.can('customers.portal')

  // Portal-login URL: prefer NEXT_PUBLIC_APP_URL when it doesn't point at
  // localhost, otherwise derive from the request headers (Vercel auto-
  // injects x-forwarded-*). Same heuristic the portal-invite action uses.
  const envUrl = (process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/$/, '')
  let baseUrl = envUrl && !envUrl.includes('localhost') ? envUrl : ''
  if (!baseUrl) {
    const h = await headers()
    const host = h.get('x-forwarded-host') ?? h.get('host') ?? ''
    const proto =
      h.get('x-forwarded-proto') ??
      (host.includes('localhost') ? 'http' : 'https')
    if (host) baseUrl = `${proto}://${host}`.replace(/\/$/, '')
  }
  if (!baseUrl) baseUrl = envUrl
  const portalLoginUrl = `${baseUrl}/portal/login`

  const photoSignedUrl = customer.photo_url
    ? await getSignedUrl({
        bucket: CUSTOMER_DOCUMENTS_BUCKET,
        path: customer.photo_url,
        ttlSeconds: 3600,
      })
    : null

  const { data: tenant } = await ctx.supabase
    .from('tenants')
    .select('has_pawn, has_repair, has_retail, has_clienteling')
    .eq('id', customer.tenant_id)
    .maybeSingle()
  const hasPawn = tenant?.has_pawn ?? false
  const hasRepair = tenant?.has_repair ?? false
  const hasRetail = tenant?.has_retail ?? false
  // The Sales CRM tab: the store's switch AND the permission. A phone locked
  // to quick intake holds no CRM permission (its permissions are cut in getCtx).
  const showCrm = (tenant?.has_clienteling ?? false) && ctx.can('clienteling.use')

  // Pull the customer's recent pawn loans (Phase 2). Only when has_pawn —
  // jewelry-only / repair-only shops never see this section.
  const { data: loanRows } = hasPawn
    ? await ctx.supabase
        .from('loans')
        .select(
          'id, ticket_number, principal, due_date, status, created_at',
        )
        .eq('customer_id', id)
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(10)
    : { data: null }

  // Pull the customer's recent repair tickets (Phase 3). Only when has_repair.
  const { data: repairRows } = hasRepair
    ? await ctx.supabase
        .from('repair_tickets')
        .select(
          'id, ticket_number, service_type, title, promised_date, status, balance_due, created_at',
        )
        .eq('customer_id', id)
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(10)
    : { data: null }

  // Pull the customer's recent sales (Phase 4). Only when has_retail. Excludes
  // voided sales — completed + open + return states only.
  const { data: saleRows } = hasRetail
    ? await ctx.supabase
        .from('sales')
        .select(
          'id, sale_number, sale_kind, status, total, completed_at, created_at, layaways(id)',
        )
        .eq('customer_id', id)
        .is('deleted_at', null)
        .neq('status', 'voided')
        .order('created_at', { ascending: false })
        .limit(10)
    : { data: null }

  const { data: layawayRows } = hasRetail
    ? await ctx.supabase
        .from('layaways')
        .select(
          'id, layaway_number, status, total_due, paid_total, balance_remaining, first_payment_due, created_at',
        )
        .eq('customer_id', id)
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(10)
    : { data: null }

  // Totals for the Activity card. The lists above stop at 10 rows; a loan
  // book past 1,000 rows needs a COUNT, never a length (rule 22).
  const countOf = async (
    q: PromiseLike<{ count: number | null; error: unknown }>,
  ): Promise<number> => {
    const { count, error } = await q
    if (error) throw error
    return count ?? 0
  }
  const none = Promise.resolve(0)
  const [loansTotal, loansOpen, repairsTotal, salesTotal, layawaysTotal, layawaysOpen] =
    await Promise.all([
      hasPawn
        ? countOf(ctx.supabase.from('loans').select('id', { count: 'exact', head: true })
            .eq('tenant_id', ctx.tenantId).eq('customer_id', id).is('deleted_at', null))
        : none,
      hasPawn
        ? countOf(ctx.supabase.from('loans').select('id', { count: 'exact', head: true })
            .eq('tenant_id', ctx.tenantId).eq('customer_id', id).is('deleted_at', null)
            .in('status', ['active', 'extended', 'partial_paid']))
        : none,
      hasRepair
        ? countOf(ctx.supabase.from('repair_tickets').select('id', { count: 'exact', head: true })
            .eq('tenant_id', ctx.tenantId).eq('customer_id', id).is('deleted_at', null))
        : none,
      hasRetail
        ? countOf(ctx.supabase.from('sales').select('id', { count: 'exact', head: true })
            .eq('tenant_id', ctx.tenantId).eq('customer_id', id).is('deleted_at', null)
            .neq('status', 'voided'))
        : none,
      hasRetail
        ? countOf(ctx.supabase.from('layaways').select('id', { count: 'exact', head: true })
            .eq('tenant_id', ctx.tenantId).eq('customer_id', id).is('deleted_at', null))
        : none,
      hasRetail
        ? countOf(ctx.supabase.from('layaways').select('id', { count: 'exact', head: true })
            .eq('tenant_id', ctx.tenantId).eq('customer_id', id).is('deleted_at', null)
            .eq('status', 'active'))
        : none,
    ])

  const { data: docs } = await ctx.supabase
    .from('customer_documents')
    .select('id, kind, storage_path, mime_type, id_type, id_number, id_state, id_expiry, created_at')
    .eq('customer_id', id)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })

  const documents: CustomerDocumentItem[] = await Promise.all(
    (docs ?? []).map(async (d) => ({
      id: d.id,
      kind: d.kind,
      mime_type: d.mime_type,
      id_type: d.id_type,
      id_number: d.id_number,
      id_state: d.id_state,
      id_expiry: d.id_expiry,
      created_at: d.created_at,
      signed_url: await getSignedUrl({
        bucket: CUSTOMER_DOCUMENTS_BUCKET,
        path: d.storage_path,
        ttlSeconds: 3600,
      }),
    })),
  )

  // The DB column `language` has a CHECK ('en','es') constraint but is
  // typed as plain string by Supabase's generator. Narrow it to Language.
  const customerNarrowed = {
    ...customer,
    language: (customer.language === 'es' ? 'es' : 'en') as Language,
  }

  // Loyalty: settings + recent events + role check.
  const { data: tenantSettings } = await admin
    .from('settings')
    .select('loyalty_enabled, loyalty_redemption_rate')
    .eq('tenant_id', customer.tenant_id)
    .maybeSingle()
  const loyaltyEnabled = !!tenantSettings?.loyalty_enabled
  const redemptionRate = tenantSettings?.loyalty_redemption_rate
    ? Number(tenantSettings.loyalty_redemption_rate)
    : 100

  const { data: loyaltyEvents } = await admin
    .from('loyalty_events')
    .select('id, kind, points_delta, reason, created_at')
    .eq('customer_id', id)
    .order('created_at', { ascending: false })
    .limit(5)

  // Customer balances + referral code (requires re-read since the original
  // SELECT didn't include them).
  const { data: loyaltyExtra } = await admin
    .from('customers')
    .select('loyalty_points_balance, referral_code, store_credit_balance')
    .eq('id', id)
    .maybeSingle()

  // Store credit (patches/0053). The ledger is read regardless of the
  // tenant gate: a shop that switched the module off still owes whatever
  // it already issued, and hiding the balance would hide a liability.
  const [{ data: storeCreditSettings }, { data: storeCreditEvents }] =
    await Promise.all([
      admin
        .from('settings')
        .select('store_credit_enabled')
        .eq('tenant_id', customer.tenant_id)
        .maybeSingle(),
      admin
        .from('store_credit_events')
        .select('id, kind, amount_delta, reason, created_at')
        .eq('customer_id', id)
        .order('created_at', { ascending: false })
        .limit(5),
    ])

  // Lazy-generate referral code if missing AND loyalty is enabled.
  let referralCode = loyaltyExtra?.referral_code ?? null
  if (loyaltyEnabled && !referralCode) {
    const { ensureReferralCode } = await import('@/lib/loyalty/events')
    referralCode = await ensureReferralCode(admin, id)
  }

  // Loyalty points (patches/0191: customers.loyalty).
  const canAdjustLoyalty = ctx.can('customers.loyalty')

  // OFAC screening status (patches/0051) — latest screening + tenant toggle.
  const [{ data: ofacRows }, { data: ofacSettings }] = await Promise.all([
    admin
      .from('ofac_screenings')
      .select(
        'id, result, review_status, review_note, reviewed_at, created_at, list_fetched_at, matches, carried_from',
      )
      .eq('tenant_id', ctx.tenantId)
      .eq('customer_id', id)
      .order('created_at', { ascending: false })
      .limit(1),
    admin
      .from('settings')
      .select('ofac_screening_enabled')
      .eq('tenant_id', ctx.tenantId)
      .maybeSingle(),
  ])
  const ofacRow = ofacRows?.[0]
  const ofacLatest: OfacScreeningView | null = ofacRow
    ? {
        id: ofacRow.id,
        result: ofacRow.result as OfacScreeningView['result'],
        reviewStatus: ofacRow.review_status as OfacScreeningView['reviewStatus'],
        reviewNote: ofacRow.review_note,
        reviewedAt: ofacRow.reviewed_at,
        createdAt: ofacRow.created_at,
        listFetchedAt: ofacRow.list_fetched_at,
        matches: (ofacRow.matches as unknown as OfacMatch[]) ?? [],
        carried: ofacRow.carried_from != null,
      }
    : null

  const [consentView, consentHistory] = await Promise.all([
    loadTextConsent(ctx.tenantId, customer.id),
    loadConsentHistory(ctx.tenantId, customer.id),
  ])

  return (
    <CustomerDetail
      textConsent={{
        consent: consentView,
        history: consentHistory,
        canRecord: ctx.can(TEXT_CONSENT_PERMISSION),
      }}
      customer={customerNarrowed}
      documents={documents}
      canDeleteDocuments={ctx.can('customers.documents_delete')}
      canDelete={ctx.can('customers.delete')}
      canMerge={ctx.can('customers.merge')}
      justMerged={justMerged}
      alerts={await (async () => {
        const s = await loadCustomerAlerts(ctx.tenantId!, customer.id)
        return {
          list: s.alerts.filter((a) => !a.chain),
          canAdd: ctx.can('customers.alerts'),
          canRemove: ctx.can('customers.alerts_remove'),
          chain: s.chain ? { approved: s.chain.approved, filedHere: s.chain.filedHere } : null,
          canFlag: ctx.can('customers.chain_flag'),
        }
      })()}
      hasPawn={hasPawn}
      hasRepair={hasRepair}
      hasRetail={hasRetail}
      openCrmTab={openCrmTab && showCrm}
      crmTab={
        showCrm ? (
          <CustomerCrmTab
            tenantId={ctx.tenantId}
            customerId={customer.id}
            userId={ctx.userId}
            can={ctx.can}
            birthday={customer.date_of_birth}
            start={contactStart}
          />
        ) : null
      }
      counts={{
        loans: loansTotal,
        loansOpen,
        repairs: repairsTotal,
        sales: salesTotal,
        layaways: layawaysTotal,
        layawaysOpen,
      }}
      photoSignedUrl={photoSignedUrl}
      portal={{
        hasPortalAccess,
        lastInvite: lastInviteRow
          ? {
              sentAt: lastInviteRow.created_at,
              expiresAt: lastInviteRow.expires_at,
              consumedAt: lastInviteRow.consumed_at,
            }
          : null,
        canManage: canManagePortal,
        portalLoginUrl,
      }}
      ofac={{
        enabled: ofacSettings?.ofac_screening_enabled !== false,
        latest: ofacLatest,
        canReview: ctx.can('customers.ofac_review'),
      }}
      loyalty={{
        enabled: loyaltyEnabled,
        balance: loyaltyExtra?.loyalty_points_balance ?? 0,
        referralCode,
        recentEvents: (loyaltyEvents ?? []).map((e) => ({
          id: e.id,
          kind: e.kind as LoyaltyEventKind,
          points_delta: e.points_delta,
          reason: e.reason,
          created_at: e.created_at,
        })),
        redemptionRate,
        canAdjust: canAdjustLoyalty,
      }}
      storeCredit={{
        enabled: storeCreditSettings?.store_credit_enabled === true,
        balance: Number(loyaltyExtra?.store_credit_balance ?? 0),
        recentEvents: (storeCreditEvents ?? []).map((e) => ({
          id: e.id,
          kind: e.kind as StoreCreditEventKind,
          amount_delta: Number(e.amount_delta),
          reason: e.reason,
          created_at: e.created_at,
        })),
        canAdjust: ctx.can('customers.store_credit'),
      }}
      loans={(loanRows ?? []).map((l) => ({
        id: l.id,
        ticket_number: l.ticket_number ?? '',
        principal: Number(l.principal),
        due_date: l.due_date,
        status: l.status as
          | 'active'
          | 'extended'
          | 'partial_paid'
          | 'redeemed'
          | 'forfeited'
          | 'voided',
        created_at: l.created_at,
      }))}
      repairs={(repairRows ?? []).map((r) => ({
        id: r.id,
        ticket_number: r.ticket_number ?? '',
        service_type: r.service_type as ServiceType,
        title: r.title,
        promised_date: r.promised_date,
        status: r.status as RepairStatus,
        balance_due: r.balance_due == null ? null : Number(r.balance_due),
        created_at: r.created_at,
      }))}
      sales={(saleRows ?? []).map((s) => ({
        id: s.id,
        layaway_id: layawayIdOf(s.layaways),
        sale_number: s.sale_number ?? '',
        sale_kind: s.sale_kind as SaleKind,
        status: s.status as SaleStatus,
        total: Number(s.total),
        completed_at: s.completed_at,
        created_at: s.created_at,
      }))}
      layaways={(layawayRows ?? []).map((l) => ({
        id: l.id,
        layaway_number: l.layaway_number ?? '',
        status: l.status as LayawayStatus,
        total_due: Number(l.total_due),
        paid_total: Number(l.paid_total),
        balance_remaining: Number(l.balance_remaining),
        first_payment_due: l.first_payment_due,
        created_at: l.created_at,
      }))}
    />
  )
}
