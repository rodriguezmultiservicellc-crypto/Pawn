import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { loadTagTemplates } from '@/lib/labels/load'
import { templateChoices } from '@/lib/labels/templates'
import {
  CUSTOMER_DOCUMENTS_BUCKET,
  INVENTORY_PHOTOS_BUCKET,
  getSignedUrl,
} from '@/lib/supabase/storage'
import { payoffFromLoan } from '@/lib/pawn/math'
import { loadTenantRules } from '@/lib/jurisdictions/load'
import { planFreeTimeVoid, planPaymentVoid, voidableEvent } from '@/lib/pawn/payment-void'
import { chargeModelOf, loanForfeitEligibility, todayInTimezone } from '@/lib/jurisdictions/rules'
import PawnLoanDetail, {
  type LoanCollateralView,
  type LoanEventView,
  type LoanView,
} from './content'
import type { LoanEventType, LoanStatus } from '@/types/database-aliases'
import { allPhotoPaths } from '@/lib/uploads/intake-photos'
import { createAdminClient } from '@/lib/supabase/admin'
import { pawnTrackingUrl } from '@/lib/pawn/public-link'
import { TransactionMessages } from '@/components/comms/TransactionMessages'
import { RecordNotes } from '@/components/notes/RecordNotes'
import { FirearmReleaseCard } from '@/components/ffl/FirearmPanels'
import { PoliceHoldCard } from '@/components/pawn/PoliceHoldCard'
import { PrincipalChangeCard } from '@/components/pawn/PrincipalChangeCard'
import { loadPrincipalChange } from '@/lib/pawn/principal-change-server'
import { counterReaderView } from '@/lib/pos/reader-server'
import { activePoliceHolds } from '@/lib/pawn/police-hold'
import { isRfidEnabled, loadActiveTags } from '@/lib/rfid/server'

type Params = Promise<{ id: string }>

export default async function PawnLoanDetailPage(props: {
  params: Params
}) {
  const { id } = await props.params
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')

  const { data: loan } = await ctx.supabase
    .from('loans')
    .select(
      `id, tenant_id, customer_id, ticket_number, principal, interest_rate_monthly,
       min_monthly_charge,
       term_days, issue_date, due_date, status, is_printed, printed_at,
       signature_path, notes, created_at, updated_at,
       customer:customers(id, first_name, last_name, phone, email)`,
    )
    .eq('id', id)
    .eq('tenant_id', ctx.tenantId)
    .is('deleted_at', null)
    .maybeSingle()

  if (!loan) redirect('/pawn')

  // Module gate.
  const { data: tenant } = await ctx.supabase
    .from('tenants')
    .select('has_pawn')
    .eq('id', loan.tenant_id)
    .maybeSingle()
  if (!tenant?.has_pawn) redirect('/dashboard')

  const [
    { data: collateralRows },
    { data: eventRows },
    signatureSignedUrl,
  ] = await Promise.all([
    ctx.supabase
      .from('loan_collateral_items')
      .select(
        `id, description, category, metal_type, karat, weight_grams, est_value,
         photo_path, extra_photo_paths, position, jewelry_size, color, gemstone_description,
         unique_marks, firearm_make, firearm_model, firearm_caliber, firearm_importer,
         firearm_serial_number, firearm_type, firearm_barrel_length_inches,
         firearm_action_type, firearm_capacity, firearm_finish,
         firearm_number_of_barrels, electronic_brand, electronic_model,
         electronic_serial, tool_brand, tool_model,
         jewelry_gender, jewelry_style, jewelry_brand, jewelry_model, jewelry_serial,
         tool_serial, general_brand, general_model, general_serial, item_size`,
      )
      .eq('loan_id', id)
      .is('deleted_at', null)
      .order('position', { ascending: true }),
    ctx.supabase
      .from('loan_events')
      .select(
        'id, reverses_event_id, event_type, amount, principal_paid, interest_paid, fees_paid, interest_waived, payment_method, new_due_date, previous_due_date, notes, occurred_at, legacy_ref, stripe_session_id',
      )
      .eq('loan_id', id)
      .order('occurred_at', { ascending: false }),
    loan.signature_path
      ? getSignedUrl({
          bucket: CUSTOMER_DOCUMENTS_BUCKET,
          path: loan.signature_path,
          ttlSeconds: 3600,
        })
      : Promise.resolve(null),
  ])

  // RFID (patches/0261): each pledged item's tag (vault audit by reader).
  // Link / Replace / Remove while the store has RFID on and the ticket is open.
  const [rfidOn, rfidTags] = await Promise.all([
    isRfidEnabled(ctx.tenantId),
    loadActiveTags(ctx.tenantId, { collateralItemIds: (collateralRows ?? []).map((c) => c.id) }),
  ])
  const rfidCanEdit =
    rfidOn &&
    ctx.can('inventory.rfid_tags') &&
    ['active', 'extended', 'partial_paid'].includes(String(loan.status))

  const collateral: LoanCollateralView[] = await Promise.all(
    (collateralRows ?? []).map(async (c) => ({
      id: c.id,
      description: c.description,
      category: c.category,
      metal_type: c.metal_type,
      karat: c.karat == null ? null : Number(c.karat),
      weight_grams: c.weight_grams == null ? null : Number(c.weight_grams),
      est_value: c.est_value == null ? 0 : Number(c.est_value),
      photo_path: c.photo_path,
      // Every photo of the item, main first (patches/0114).
      photo_signed_urls: await Promise.all(
        allPhotoPaths(c).map((path) =>
          getSignedUrl({ bucket: INVENTORY_PHOTOS_BUCKET, path, ttlSeconds: 3600 }),
        ),
      ).then((urls) => urls.filter((u): u is string => u != null)),
      position: c.position,
      jewelry_size: c.jewelry_size,
      color: c.color,
      gemstone_description: c.gemstone_description,
      jewelry_gender: c.jewelry_gender,
      jewelry_style: c.jewelry_style,
      jewelry_brand: c.jewelry_brand,
      jewelry_model: c.jewelry_model,
      jewelry_serial: c.jewelry_serial,
      unique_marks: c.unique_marks,
      firearm_make: c.firearm_make,
      firearm_model: c.firearm_model,
      firearm_caliber: c.firearm_caliber,
      firearm_importer: c.firearm_importer,
      firearm_serial_number: c.firearm_serial_number,
      firearm_type: c.firearm_type,
      firearm_barrel_length_inches:
        c.firearm_barrel_length_inches == null
          ? null
          : Number(c.firearm_barrel_length_inches),
      firearm_action_type: c.firearm_action_type,
      firearm_capacity:
        c.firearm_capacity == null ? null : Number(c.firearm_capacity),
      firearm_finish: c.firearm_finish,
      firearm_number_of_barrels:
        c.firearm_number_of_barrels == null
          ? null
          : Number(c.firearm_number_of_barrels),
      electronic_brand: c.electronic_brand,
      electronic_model: c.electronic_model,
      electronic_serial: c.electronic_serial,
      tool_brand: c.tool_brand,
      tool_model: c.tool_model,
      tool_serial: c.tool_serial,
      general_brand: c.general_brand,
      general_model: c.general_model,
      general_serial: c.general_serial,
      item_size: c.item_size,
      rfid: {
        tag: rfidTags.get(c.id) ?? null,
        canEdit: rfidCanEdit,
      },
    })),
  )

  const events: LoanEventView[] = (eventRows ?? []).map((e) => ({
    id: e.id,
    reverses_event_id: e.reverses_event_id,
    event_type: e.event_type as LoanEventType,
    amount: e.amount == null ? null : Number(e.amount),
    principal_paid: Number(e.principal_paid ?? 0),
    interest_paid: Number(e.interest_paid ?? 0),
    fees_paid: Number(e.fees_paid ?? 0),
    interest_waived: Number(e.interest_waived ?? 0),
    payment_method: e.payment_method,
    new_due_date: e.new_due_date,
    previous_due_date: e.previous_due_date,
    legacy: e.legacy_ref != null,
    notes: e.notes,
    occurred_at: e.occurred_at,
  }))

  // The shop's day, not UTC's — the same day the payment action uses, so
  // what the dialog previews is what the server books.
  const rules = await loadTenantRules(ctx.supabase, loan.tenant_id)
  const today = todayInTimezone(rules.timezone)
  const forfeit = loanForfeitEligibility(rules, loan.due_date)
  // A closed loan stopped accruing the day it closed: figure it as of that
  // day (the shop's), not today — a ticket redeemed years ago must not show
  // years of interest.
  const closing = events
    .filter((e) => e.event_type === 'redemption' || e.event_type === 'forfeiture' || e.event_type === 'void')
    .reduce<string | null>((last, e) => (last == null || e.occurred_at > last ? e.occurred_at : last), null)
  const isClosed = loan.status === 'redeemed' || loan.status === 'forfeited' || loan.status === 'voided'
  const payoffAsOf = isClosed && closing ? todayInTimezone(rules.timezone, new Date(closing)) : today
  const payoff = payoffFromLoan(
    {
      principal: loan.principal,
      interest_rate_monthly: loan.interest_rate_monthly,
      issue_date: loan.issue_date,
      min_monthly_charge: loan.min_monthly_charge,
    },
    events,
    payoffAsOf,
    chargeModelOf(rules),
  )

  const c = (loan as unknown as { customer: { id: string; first_name: string; last_name: string; phone: string | null; email: string | null } | null }).customer

  const view: LoanView = {
    id: loan.id,
    tenant_id: loan.tenant_id,
    customer_id: loan.customer_id,
    customer_name: c ? `${c.last_name}, ${c.first_name}` : '—',
    customer_phone: c?.phone ?? null,
    customer_email: c?.email ?? null,
    ticket_number: loan.ticket_number ?? '',
    principal: Number(loan.principal),
    interest_rate_monthly: Number(loan.interest_rate_monthly),
    min_monthly_charge:
      loan.min_monthly_charge == null ? null : Number(loan.min_monthly_charge),
    term_days: loan.term_days,
    issue_date: loan.issue_date,
    due_date: loan.due_date,
    status: loan.status as LoanStatus,
    is_printed: loan.is_printed,
    printed_at: loan.printed_at,
    signature_signed_url: signatureSignedUrl,
    notes: loan.notes,
    created_at: loan.created_at,
  }

  // Free time, and voiding the last payment / free time (patches/0191).
  const canGiveFreeTime = ctx.can('pawn.free_time')
  const canVoidPayment = ctx.can('pawn.void_payment')
  const voidLoan = {
    status: loan.status as LoanStatus,
    due_date: loan.due_date,
    issue_date: loan.issue_date,
    term_days: loan.term_days,
  }
  // The last payment or free time this person may void (patches/0104 / 0187).
  const lastVoidable =
    canGiveFreeTime || canVoidPayment ? voidableEvent({ loan: voidLoan, events: eventRows ?? [] }) : null
  const voidable =
    lastVoidable &&
    ((lastVoidable.kind === 'payment' && canVoidPayment) || (lastVoidable.kind === 'free_time' && canGiveFreeTime))
      ? lastVoidable
      : null
  const voidPlan =
    voidable?.kind === 'payment'
      ? planPaymentVoid({ loan: voidLoan, events: eventRows ?? [], eventId: voidable.id })
      : null
  const freeTimePlan =
    voidable?.kind === 'free_time'
      ? planFreeTimeVoid({ loan: voidLoan, events: eventRows ?? [], eventId: voidable.id })
      : null

  // Same-day principal change (patches/0278): the database decides if it is allowed.
  const principalChange = await loadPrincipalChange({
    tenantId: ctx.tenantId,
    loanId: loan.id,
    canChange: ctx.can('pawn.change_principal'),
    printedAt: loan.printed_at,
    isPrinted: loan.is_printed,
  })

  // The customer page link (patches/0127). Its table has no staff policy:
  // read with the service role for this shop's own loan only.
  const { data: liveLink } = await createAdminClient()
    .from('loan_public_links')
    .select('token')
    .eq('tenant_id', ctx.tenantId)
    .eq('loan_id', loan.id)
    .is('revoked_at', null)
    .maybeSingle()

  const tagTemplates = await loadTagTemplates(ctx.supabase, ctx.tenantId)

  return (
    <PawnLoanDetail
      customerLink={pawnTrackingUrl(liveLink?.token)}
      messages={
        <TransactionMessages
          tenantId={ctx.tenantId}
          target={{ kind: 'loan', id: loan.id }}
          customerId={loan.customer_id}
          can={ctx.can}
        />
      }
      notes={<RecordNotes tenantId={ctx.tenantId} kind="loan" recordId={loan.id} userId={ctx.userId} can={ctx.can} />}
      firearms={<FirearmReleaseCard tenantId={ctx.tenantId} loanId={loan.id} loanStatus={loan.status} />}
      policeHold={<PoliceHoldCard tenantId={ctx.tenantId} loanId={loan.id} loanStatus={loan.status} canHold={ctx.can('pawn.police_hold')} canRelease={ctx.can('pawn.police_release')} />}
      principalChange={<PrincipalChangeCard loanId={loan.id} principal={Number(loan.principal)} view={principalChange} />}
      reprintNeeded={principalChange.reprintNeeded}
      policeHoldActive={(await activePoliceHolds(ctx.tenantId, loan.id)).length > 0}
      loan={view}
      collateral={collateral}
      events={events}
      payoff={payoff}
      today={today}
      charge={chargeModelOf(rules)}
      canGiveFreeTime={canGiveFreeTime}
      voidablePayment={
        voidable && voidPlan?.ok
          ? { eventId: voidable.id, kind: 'payment', restoreDueDate: voidPlan.restoreDueDate, reopens: voidPlan.reopens }
          : voidable && freeTimePlan?.ok
            ? { eventId: voidable.id, kind: 'free_time', restoreDueDate: freeTimePlan.restoreDueDate, reopens: false }
            : null
      }
      forfeit={forfeit}
      tagChoices={templateChoices(tagTemplates, 'collateral')}
      envelopeChoices={templateChoices(tagTemplates, 'pawn')}
      counterReader={await counterReaderView(ctx.tenantId)}
      canPrincipalFirst={ctx.can('pawn.principal_first')}
    />
  )
}
