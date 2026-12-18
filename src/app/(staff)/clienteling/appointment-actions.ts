'use server'

/**
 * Sales CRM appointments (patches/0327). Every action: 'clienteling.use',
 * the store's switch (clientelingScope), then the rules of
 * src/lib/clienteling/appointments.ts, then the write with the service role
 * (the table has no policy). The database checks again: a customer of this
 * store, a person who may hold Sales CRM work, closed = frozen.
 *
 * Change and close take `expectedAssignedTo` — whom the page showed it with —
 * and write CONDITIONALLY (still scheduled, still that person's): a stale page
 * answers 'closed' or 'taken', never overwrites someone else's change.
 */

import { revalidatePath } from 'next/cache'
import { logAudit } from '@/lib/audit'
import { clientelingScope as scope, isUuid as uuid, staffIds, type ClientelingScope } from '@/lib/clienteling/followup-writes'
import { storeTimezone } from '@/lib/clienteling/appointments-server'
import {
  APPOINTMENT_CLOSE_STATUSES,
  cleanAppointment,
  mayActOnAppointment,
  mayBookFor,
  type AppointmentError,
  type AppointmentInput,
} from '@/lib/clienteling/appointments'

export type AppointmentActionError = 'off' | 'not_found' | 'not_allowed' | 'not_staff' | 'taken' | 'closed' | 'outcome_too_long' | 'failed' | AppointmentError
type Result = { ok: true } | { ok: false; error: AppointmentActionError }

function refresh(customerId: string) {
  revalidatePath('/clienteling/calendar')
  revalidatePath(`/customers/${customerId}/sales-crm`)
}

async function canHold(tenantId: string, userId: string, to: string): Promise<'ok' | 'not_staff' | 'failed'> {
  if (to === userId) return 'ok'
  try {
    return (await staffIds(tenantId)).has(to) ? 'ok' : 'not_staff'
  } catch {
    return 'failed'
  }
}

export async function bookAppointmentAction(input: AppointmentInput & { customerId: string; assignTo: string }): Promise<Result> {
  const s = await scope()
  if (!s.ok) return s
  if (!uuid(input.customerId)) return { ok: false, error: 'not_found' }
  if (!uuid(input.assignTo)) return { ok: false, error: 'not_staff' }
  if (!mayBookFor({ to: input.assignTo, userId: s.userId, canManage: s.canManage })) return { ok: false, error: 'not_allowed' }
  let timezone: string
  try {
    timezone = await storeTimezone(s.tenantId)
  } catch {
    return { ok: false, error: 'failed' }
  }
  const clean = cleanAppointment(input, timezone)
  if (!clean.ok) return clean
  const hold = await canHold(s.tenantId, s.userId, input.assignTo)
  if (hold !== 'ok') return { ok: false, error: hold }

  const { data: customer, error: cErr } = await s.admin
    .from('customers')
    .select('id')
    .eq('id', input.customerId)
    .eq('tenant_id', s.tenantId)
    .is('deleted_at', null)
    .is('merged_into_id', null)
    .maybeSingle()
  if (cErr) return { ok: false, error: 'failed' }
  if (!customer) return { ok: false, error: 'not_found' }

  const { data, error } = await s.admin
    .from('customer_appointments')
    .insert({
      tenant_id: s.tenantId,
      customer_id: customer.id,
      assigned_to: input.assignTo,
      ...clean.value,
      created_by: s.userId,
      updated_by: s.userId,
    })
    .select('id')
    .single()
  if (error || !data) {
    if (error?.message.includes('appointment_not_staff')) return { ok: false, error: 'not_staff' }
    console.error('[calendar] book', error?.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'create',
    tableName: 'customer_appointments',
    recordId: data.id,
    changes: { customer_id: customer.id, assigned_to: input.assignTo, ...clean.value },
  })
  refresh(customer.id)
  return { ok: true }
}

/** The appointment, still scheduled and still whose the page showed, that this person may act on. */
type Who = Pick<ClientelingScope, 'tenantId' | 'userId' | 'canManage' | 'admin'>

async function actable(s: Who, id: string, expectedAssignedTo: string) {
  if (!uuid(id)) return { ok: false as const, error: 'not_found' as const }
  const { data, error } = await s.admin
    .from('customer_appointments')
    .select('id, customer_id, assigned_to, status, starts_at, ends_at, kind, title, notes')
    .eq('id', id)
    .eq('tenant_id', s.tenantId)
    .maybeSingle()
  if (error) return { ok: false as const, error: 'failed' as const }
  if (!data) return { ok: false as const, error: 'not_found' as const }
  if (data.status !== 'scheduled') return { ok: false as const, error: 'closed' as const }
  if (data.assigned_to !== expectedAssignedTo) return { ok: false as const, error: 'taken' as const }
  if (!mayActOnAppointment({ assignedTo: data.assigned_to, userId: s.userId, canManage: s.canManage })) {
    return { ok: false as const, error: 'not_allowed' as const }
  }
  return { ok: true as const, row: data }
}

/** A write that landed on no row: someone closed it or took it in between. */
async function lostRace(s: Pick<Who, 'tenantId' | 'admin'>, id: string): Promise<'closed' | 'taken' | 'failed'> {
  const { data, error } = await s.admin.from('customer_appointments').select('status').eq('id', id).eq('tenant_id', s.tenantId).maybeSingle()
  if (error || !data) return 'failed'
  return data.status !== 'scheduled' ? 'closed' : 'taken'
}

export async function updateAppointmentAction(
  input: AppointmentInput & { appointmentId: string; expectedAssignedTo: string; assignTo: string },
): Promise<Result> {
  const s = await scope()
  if (!s.ok) return s
  const a = await actable(s, input.appointmentId, input.expectedAssignedTo)
  if (!a.ok) return a
  if (!uuid(input.assignTo)) return { ok: false, error: 'not_staff' }
  if (input.assignTo !== a.row.assigned_to && !mayBookFor({ to: input.assignTo, userId: s.userId, canManage: s.canManage })) {
    return { ok: false, error: 'not_allowed' }
  }
  let timezone: string
  try {
    timezone = await storeTimezone(s.tenantId)
  } catch {
    return { ok: false, error: 'failed' }
  }
  const clean = cleanAppointment(input, timezone)
  if (!clean.ok) return clean
  if (input.assignTo !== a.row.assigned_to) {
    const hold = await canHold(s.tenantId, s.userId, input.assignTo)
    if (hold !== 'ok') return { ok: false, error: hold }
  }
  const { data, error } = await s.admin
    .from('customer_appointments')
    .update({ ...clean.value, assigned_to: input.assignTo, updated_by: s.userId })
    .eq('id', a.row.id)
    .eq('tenant_id', s.tenantId)
    .eq('status', 'scheduled')
    .eq('assigned_to', input.expectedAssignedTo)
    .select('id')
  if (error) {
    if (error.message.includes('appointment_not_staff')) return { ok: false, error: 'not_staff' }
    console.error('[calendar] update', error.message)
    return { ok: false, error: 'failed' }
  }
  if (!data || data.length === 0) return { ok: false, error: await lostRace(s, a.row.id) }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'update',
    tableName: 'customer_appointments',
    recordId: a.row.id,
    changes: {
      old: { assigned_to: a.row.assigned_to, starts_at: a.row.starts_at, ends_at: a.row.ends_at, kind: a.row.kind, title: a.row.title, notes: a.row.notes },
      new: { assigned_to: input.assignTo, ...clean.value },
    },
  })
  refresh(a.row.customer_id)
  return { ok: true }
}

export async function closeAppointmentAction(input: {
  appointmentId: string
  expectedAssignedTo: string
  status: string
  outcome: string
}): Promise<Result> {
  const s = await scope()
  if (!s.ok) return s
  if (!(APPOINTMENT_CLOSE_STATUSES as ReadonlyArray<string>).includes(input.status)) return { ok: false, error: 'failed' }
  const outcome = (input.outcome ?? '').trim()
  if (outcome.length > 500) return { ok: false, error: 'outcome_too_long' }
  const a = await actable(s, input.appointmentId, input.expectedAssignedTo)
  if (!a.ok) return a
  const { data, error } = await s.admin
    .from('customer_appointments')
    .update({ status: input.status, outcome: outcome || null, closed_by: s.userId, updated_by: s.userId })
    .eq('id', a.row.id)
    .eq('tenant_id', s.tenantId)
    .eq('status', 'scheduled')
    .eq('assigned_to', input.expectedAssignedTo)
    .select('id')
  if (error) {
    console.error('[calendar] close', error.message)
    return { ok: false, error: 'failed' }
  }
  if (!data || data.length === 0) return { ok: false, error: await lostRace(s, a.row.id) }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'update',
    tableName: 'customer_appointments',
    recordId: a.row.id,
    changes: { status: input.status, outcome: outcome || null },
  })
  refresh(a.row.customer_id)
  return { ok: true }
}
