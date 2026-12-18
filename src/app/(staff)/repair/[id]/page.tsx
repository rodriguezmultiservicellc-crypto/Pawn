import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import {
  REPAIR_PHOTOS_BUCKET,
  getSignedUrl,
} from '@/lib/supabase/storage'
import { trackingUrl, type RepairStageLite } from '@/lib/repair/stages'
import { createAdminClient } from '@/lib/supabase/admin'
import { isSecretConfigured } from '@/lib/secrets/vault'
import { parseCutDetails, parseHistory } from '@/lib/orocut/merge'
import type { LaserOrderView, LaserPanelData } from '@/components/repair/LaserOrderPanel'
import { loadTagTemplates } from '@/lib/labels/load'
import { templateChoices } from '@/lib/labels/templates'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import { elapsedHours, timeByTechnician } from '@/lib/repair/billing'
import { loadTechnicianOptions } from '@/lib/repair/technicians'
import { loadPartPickerOptions } from '@/lib/repair/part-options'
import { loadMaterialUses } from '@/lib/repair/bench-materials-server'
import { TransactionMessages } from '@/components/comms/TransactionMessages'
import { RecordNotes } from '@/components/notes/RecordNotes'
import { loadPaymentTypes } from '@/lib/pos/payment-types-server'
import { loadTicketSendouts, loadWorkshops } from '@/lib/repair/sendout-server'
import { WorkshopPanel } from '@/components/repair/WorkshopPanel'
import { loadPartnerJob } from '@/lib/repair/partners-server'
import { PartnerJobCard } from '@/components/repair/PartnerJobCard'
import RepairTicketDetail, {
  type InventoryPartChoice,
  type LaborView,
  type RepairLineItemView,
  type RepairPartView,
  type RepairPhotoView,
  type RepairStoneView,
  type RepairEventView,
  type RepairTicketView,
  type TechTimeView,
} from './content'
import type {
  RepairEventType,
  RepairPhotoKind,
  RepairStatus,
  ServiceType,
} from '@/types/database-aliases'

type Params = Promise<{ id: string }>

export default async function RepairTicketDetailPage(props: {
  params: Params
  searchParams: Promise<{ deposit?: string }>
}) {
  const { id } = await props.params
  const { deposit: depositFlag } = await props.searchParams
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')

  const { data: ticket } = await ctx.supabase
    .from('repair_tickets')
    .select(
      `id, tenant_id, customer_id, ticket_number, tracking_number, service_type, title, description,
       item_description, quote_amount, quote_set_at, quote_approved_at,
       deposit_amount, deposit_collected_at, balance_due, paid_amount,
       promised_date, completed_at, picked_up_at, pickup_by_name,
       pickup_signature_path, pickup_id_check, assigned_to, status,
       source_inventory_item_id, is_locked, notes_internal,
       public_token, public_stage_id,
       created_at, updated_at,
       customer:customers(id, first_name, last_name, phone, email)`,
    )
    .eq('id', id)
    .eq('tenant_id', ctx.tenantId)
    .is('deleted_at', null)
    .maybeSingle()

  if (!ticket) redirect('/repair')

  // Module gate.
  const { data: tenant } = await ctx.supabase
    .from('tenants')
    .select('has_repair, timezone')
    .eq('id', ticket.tenant_id)
    .maybeSingle()
  if (!tenant?.has_repair) redirect('/dashboard')
  // "Due today" / "Overdue" count by the SHOP's calendar (rule 18).
  const shopToday = todayInTimezone(tenant.timezone)

  const [
    { data: stones },
    { data: parts },
    { data: photos },
    { data: events },
    { data: stageRows },
  ] = await Promise.all([
    ctx.supabase
      .from('repair_ticket_stones')
      .select(
        'id, stone_index, stone_type, shape, size_mm, weight_carats, color, clarity, mounting_type, mounting_position, source, shop_inventory_item_id, notes',
      )
      .eq('ticket_id', id)
      .is('deleted_at', null)
      .order('stone_index', { ascending: true }),
    ctx.supabase
      .from('repair_ticket_items')
      .select(
        'id, inventory_item_id, description, quantity, unit_cost, total_cost, notes',
      )
      .eq('ticket_id', id)
      .is('deleted_at', null)
      .order('created_at', { ascending: true }),
    ctx.supabase
      .from('repair_ticket_photos')
      .select('id, storage_path, kind, caption, position, created_at')
      .eq('ticket_id', id)
      .is('deleted_at', null)
      .order('position', { ascending: true }),
    ctx.supabase
      .from('repair_ticket_events')
      .select(
        'id, event_type, notes, amount, new_status, performed_by, occurred_at',
      )
      .eq('ticket_id', id)
      .order('occurred_at', { ascending: false })
      .limit(200),
    // Customer-facing stages for this service type (patches/0061).
    ctx.supabase
      .from('repair_stages')
      .select('id, name_en, name_es, percent, sort_order')
      .eq('tenant_id', ticket.tenant_id)
      .eq('service_type', ticket.service_type)
      .eq('is_active', true)
      .order('sort_order'),
  ])

  // Laser nameplate orders (patches/0070). The token lives in the vault and
  // the style names on `settings` (owner-only RLS) → admin client for both;
  // the orders themselves read under RLS.
  const admin = createAdminClient()
  const [
    laserConfigured,
    { data: laserSettings },
    { data: laserRows },
    { data: allTimeLogs },
  ] = await Promise.all([
    isSecretConfigured(ticket.tenant_id, 'orocut_order_token'),
    admin
      .from('settings')
      .select('orocut_style_names, repair_labor_rate')
      .eq('tenant_id', ticket.tenant_id)
      .maybeSingle(),
    ctx.supabase
      .from('laser_orders')
      .select(
        'id, external_id, orocut_order_id, status, text, text2, style, quantity, metal, thickness_mm, chain_length_in, height_mm, customer_name, due_at, notes, picture_url, reject_reason, cut_details, cut_count, status_history, sent_at, last_synced_at, last_sync_error, finished_at',
      )
      .eq('repair_ticket_id', id)
      .eq('tenant_id', ticket.tenant_id)
      .is('deleted_at', null)
      .order('sent_at', { ascending: false })
      .limit(50),
    // Every timer session: time per technician and the P/L's labor hours.
    ctx.supabase
      .from('repair_time_logs')
      .select('technician_id, started_at, stopped_at')
      .eq('ticket_id', id)
      .eq('tenant_id', ticket.tenant_id),
  ])
  // Profit / loss is the shop's cost of the job: only with 'repair.profit'.
  // Without it the labor rate never leaves the server.
  const canSeeProfit = ctx.can('repair.profit')
  const labor: LaborView = {
    hours: elapsedHours(allTimeLogs ?? []),
    rate:
      !canSeeProfit || laserSettings?.repair_labor_rate == null
        ? null
        : Number(laserSettings.repair_labor_rate),
  }
  // Bench materials marked on the job (patches/0136; no RLS policy — admin).
  const materialUses = await loadMaterialUses(admin, ticket.tenant_id, [id])
  // Owner / manager may correct the parts of a closed ticket (with a reason).
  const canFixClosedParts = ctx.can('repair.closed_parts')
  const laserOrders: LaserOrderView[] = (laserRows ?? []).map((o) => ({
    id: o.id,
    external_id: o.external_id,
    orocut_order_id: o.orocut_order_id,
    status: o.status,
    text: o.text,
    text2: o.text2,
    style: o.style,
    quantity: o.quantity,
    metal: o.metal,
    thickness_mm: o.thickness_mm == null ? null : Number(o.thickness_mm),
    chain_length_in: o.chain_length_in == null ? null : Number(o.chain_length_in),
    height_mm: o.height_mm == null ? null : Number(o.height_mm),
    customer_name: o.customer_name,
    due_at: o.due_at,
    notes: o.notes,
    picture_url: o.picture_url,
    reject_reason: o.reject_reason,
    cut_details: parseCutDetails(o.cut_details),
    cut_count: o.cut_count,
    status_history: parseHistory(o.status_history),
    sent_at: o.sent_at,
    last_synced_at: o.last_synced_at,
    last_sync_error: o.last_sync_error,
    finished_at: o.finished_at,
  }))
  const laser: LaserPanelData = {
    configured: laserConfigured,
    canConfigure: ctx.tenantRole === 'owner' || ctx.tenantRole === 'chain_admin',
    styleNames: laserSettings?.orocut_style_names ?? [],
    orders: laserOrders,
  }

  // Line items (one row per customer item).
  const { data: lineItemRows } = await ctx.supabase
    .from('repair_ticket_line_items')
    .select(
      'id, line_index, title, service_type, work_needed, price, karat, weight_grams, received_weight_grams, received_karat, received_at, final_weight_grams',
    )
    .eq('ticket_id', id)
    .is('deleted_at', null)
    .order('line_index', { ascending: true })
  const lineItemViews: RepairLineItemView[] = (lineItemRows ?? []).map((li) => ({
    id: li.id,
    line_index: li.line_index,
    title: li.title,
    service_type: li.service_type as ServiceType,
    work_needed: li.work_needed,
    price: li.price == null ? null : Number(li.price),
    karat: li.karat,
    weight_grams: li.weight_grams == null ? null : Number(li.weight_grams),
    received_weight_grams: li.received_weight_grams == null ? null : Number(li.received_weight_grams),
    received_karat: li.received_karat,
    received_at: li.received_at,
    final_weight_grams: li.final_weight_grams == null ? null : Number(li.final_weight_grams),
  }))

  // Resolve user names for assigned_to + technicians + event performers.
  const userIds = new Set<string>()
  if (ticket.assigned_to) userIds.add(ticket.assigned_to)
  for (const e of events ?? []) if (e.performed_by) userIds.add(e.performed_by)
  for (const l of allTimeLogs ?? []) if (l.technician_id) userIds.add(l.technician_id)

  let userNames: Record<string, string> = {}
  if (userIds.size > 0) {
    const { data: profiles } = await ctx.supabase
      .from('profiles')
      .select('id, full_name, email')
      .in('id', Array.from(userIds))
    userNames = Object.fromEntries(
      (profiles ?? []).map((p) => [
        p.id,
        p.full_name?.trim() || p.email || p.id.slice(0, 8),
      ]),
    )
  }

  // Who the ticket can be assigned to.
  const technicianOptions = await loadTechnicianOptions(ctx.supabase, ticket.tenant_id)

  // Inventory items for the part picker.
  const inventoryOptions: InventoryPartChoice[] = await loadPartPickerOptions(ctx.supabase, ticket.tenant_id)

  // Sign photo URLs in parallel.
  const photoViews: RepairPhotoView[] = await Promise.all(
    (photos ?? []).map(async (p) => ({
      id: p.id,
      storage_path: p.storage_path,
      signed_url: await getSignedUrl({
        bucket: REPAIR_PHOTOS_BUCKET,
        path: p.storage_path,
        ttlSeconds: 3600,
      }),
      kind: p.kind as RepairPhotoKind,
      caption: p.caption,
      position: p.position,
    })),
  )

  const signatureSignedUrl = ticket.pickup_signature_path
    ? await getSignedUrl({
        bucket: REPAIR_PHOTOS_BUCKET,
        path: ticket.pickup_signature_path,
        ttlSeconds: 3600,
      })
    : null

  const c = (ticket as unknown as {
    customer: {
      id: string
      first_name: string
      last_name: string
      phone: string | null
      email: string | null
    } | null
  }).customer

  const view: RepairTicketView = {
    id: ticket.id,
    tenant_id: ticket.tenant_id,
    customer_id: ticket.customer_id,
    customer_name: c ? `${c.last_name}, ${c.first_name}` : '—',
    customer_phone: c?.phone ?? null,
    customer_email: c?.email ?? null,
    ticket_number: ticket.ticket_number ?? '',
    tracking_number: ticket.tracking_number ?? null,
    service_type: ticket.service_type as ServiceType,
    title: ticket.title,
    description: ticket.description,
    item_description: ticket.item_description,
    quote_amount: ticket.quote_amount == null ? null : Number(ticket.quote_amount),
    quote_set_at: ticket.quote_set_at,
    quote_approved_at: ticket.quote_approved_at,
    deposit_amount: Number(ticket.deposit_amount ?? 0),
    deposit_collected_at: ticket.deposit_collected_at,
    balance_due: ticket.balance_due == null ? null : Number(ticket.balance_due),
    paid_amount: Number(ticket.paid_amount ?? 0),
    promised_date: ticket.promised_date,
    completed_at: ticket.completed_at,
    picked_up_at: ticket.picked_up_at,
    pickup_by_name: ticket.pickup_by_name,
    pickup_id_check: ticket.pickup_id_check,
    pickup_signature_signed_url: signatureSignedUrl,
    // A photographed signature shows in the photo viewer; a PDF opens in a tab.
    pickup_signature_is_image: /\.(jpe?g|png|webp|gif)$/i.test(ticket.pickup_signature_path ?? ''),
    assigned_to: ticket.assigned_to,
    assigned_to_name: ticket.assigned_to
      ? userNames[ticket.assigned_to] ?? null
      : null,
    status: ticket.status as RepairStatus,
    is_locked: ticket.is_locked,
    notes_internal: ticket.notes_internal,
    source_inventory_item_id: ticket.source_inventory_item_id,
    public_stage_id: ticket.public_stage_id,
    created_at: ticket.created_at,
  }

  const stoneViews: RepairStoneView[] = (stones ?? []).map((s) => ({
    id: s.id,
    stone_index: s.stone_index,
    stone_type: s.stone_type,
    shape: s.shape,
    size_mm: s.size_mm == null ? null : Number(s.size_mm),
    weight_carats: s.weight_carats == null ? null : Number(s.weight_carats),
    color: s.color,
    clarity: s.clarity,
    mounting_type: s.mounting_type,
    mounting_position: s.mounting_position,
    source: s.source as 'customer_supplied' | 'shop_supplied',
    notes: s.notes,
  }))

  const partViews: RepairPartView[] = (parts ?? []).map((p) => ({
    id: p.id,
    inventory_item_id: p.inventory_item_id,
    description: p.description,
    quantity: Number(p.quantity ?? 0),
    unit_cost: Number(p.unit_cost ?? 0),
    total_cost: Number(p.total_cost ?? 0),
    notes: p.notes,
  }))

  const eventViews: RepairEventView[] = (events ?? []).map((e) => ({
    id: e.id,
    event_type: e.event_type as RepairEventType,
    notes: e.notes,
    amount: e.amount == null ? null : Number(e.amount),
    new_status: e.new_status as RepairStatus | null,
    performed_by_name: e.performed_by ? userNames[e.performed_by] ?? null : null,
    occurred_at: e.occurred_at,
  }))

  // Time per technician, figured here (a running timer counts up to now) so
  // the server and the browser show the same numbers.
  // Outside workshops (patches/0331): only with 'repair.send_out' (no RLS
  // policy on the send-out tables — admin client after the check).
  const canSendOut = ctx.can('repair.send_out')
  // The P/L counts the workshops' charges, so 'repair.profit' reads them too.
  // A job from a partner store (patches/0334): the ticket was read through
  // RLS above, so this store's staff may see whose job it is.
  const [sendouts, workshops, partnerJob] = await Promise.all([
    canSendOut || canSeeProfit ? loadTicketSendouts(admin, ticket.tenant_id, id) : Promise.resolve([]),
    canSendOut ? loadWorkshops(admin, ticket.tenant_id) : Promise.resolve([]),
    loadPartnerJob(admin, ticket.tenant_id, id),
  ])

  const techTime: TechTimeView[] = timeByTechnician(allTimeLogs ?? []).map((r) => ({
    technician_id: r.technician_id,
    name: userNames[r.technician_id] ?? null,
    ms: r.ms,
    running: r.running,
  }))

  return (
    <div className="space-y-6">
    {partnerJob ? <PartnerJobCard ticketId={ticket.id} status={ticket.status} job={partnerJob} /> : null}
    <RepairTicketDetail
      fromPartnerStore={partnerJob != null}
      ticket={view}
      lineItems={lineItemViews}
      stones={stoneViews}
      parts={partViews}
      photos={photoViews}
      events={eventViews}
      techTime={techTime}
      labor={labor}
      materialUses={materialUses}
      workshopCost={sendouts.reduce((c, s) => c + (s.status === 'returned' ? Math.round((s.finalCost ?? 0) * 100) : 0), 0) / 100}
      canFixClosedParts={canFixClosedParts}
      canSeeProfit={canSeeProfit}
      depositNotRecorded={depositFlag === 'failed' && Number(ticket.deposit_amount ?? 0) === 0}
      technicians={technicianOptions}
      inventoryOptions={inventoryOptions}
      shopToday={shopToday}
      trackingLink={trackingUrl(ticket.public_token)}
      stages={(stageRows ?? []) as RepairStageLite[]}
      laser={laser}
      tagChoices={templateChoices(
        await loadTagTemplates(ctx.supabase, ctx.tenantId),
        'repair',
      )}
      paymentTypes={await loadPaymentTypes(ctx.tenantId, { activeOnly: true })}
      notes={<RecordNotes tenantId={ctx.tenantId} kind="repair" recordId={ticket.id} userId={ctx.userId} can={ctx.can} />}
    />
    {canSendOut ? (
      <WorkshopPanel
        ticketId={ticket.id}
        tenantId={ticket.tenant_id}
        ticketStatus={ticket.status}
        lineItems={lineItemViews.map((li) => ({
          id: li.id,
          line_index: li.line_index,
          title: li.title,
          work_needed: li.work_needed,
          weight_grams: li.weight_grams,
          received_weight_grams: li.received_weight_grams,
        }))}
        sendouts={sendouts}
        workshops={workshops}
        today={shopToday}
        canManage={ctx.can('repair.manage')}
      />
    ) : null}
    <TransactionMessages
      tenantId={ctx.tenantId}
      target={{ kind: 'repair', id: ticket.id }}
      customerId={ticket.customer_id}
      can={ctx.can}
    />
    </div>
  )
}
