'use server'

import { revalidatePath } from 'next/cache'
import { requireSuperAdmin } from '@/lib/supabase/guards'
import { TICKET_STATUSES, replySchema, type TicketStatus } from '@/lib/help/tickets'
import { addAttachment, addReply, adminSetStatus, ticketById } from '@/lib/help/tickets-server'

/**
 * Admin > Tickets (patches/0229): the platform operator answers problem
 * reports. Superadmin only; the tables have RLS on with no policy, so the
 * service role AFTER requireSuperAdmin().
 */

const UUID = /^[0-9a-f-]{36}$/i

async function ticketFor(ticketId: string) {
  const { userId } = await requireSuperAdmin()
  if (!UUID.test(ticketId)) return null
  const ticket = await ticketById(ticketId)
  return ticket ? { ticket, userId } : null
}

export async function adminReplyAction(
  ticketId: string,
  body: string,
): Promise<{ ok: true; messageId: string } | { ok: false; error: string }> {
  const found = await ticketFor(ticketId)
  if (!found) return { ok: false, error: 'not_found' }
  const text = replySchema.safeParse(body)
  if (!text.success) return { ok: false, error: 'validation_failed' }
  const res = await addReply({ ticket: found.ticket, authorId: found.userId, kind: 'admin', body: text.data })
  if ('error' in res) return { ok: false, error: res.error }
  revalidatePath(`/admin/tickets/${ticketId}`)
  return { ok: true, messageId: res.messageId }
}

export async function adminAttachAction(
  ticketId: string,
  messageId: string | null,
  form: FormData,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const found = await ticketFor(ticketId)
  if (!found) return { ok: false, error: 'not_found' }
  if (messageId !== null && !UUID.test(messageId)) return { ok: false, error: 'validation_failed' }
  const file = form.get('file')
  if (!(file instanceof File)) return { ok: false, error: 'validation_failed' }
  const res = await addAttachment({ ticket: found.ticket, messageId, userId: found.userId, file })
  if ('error' in res) return { ok: false, error: res.error }
  revalidatePath(`/admin/tickets/${ticketId}`)
  return { ok: true }
}

export async function adminSetStatusAction(
  ticketId: string,
  status: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const found = await ticketFor(ticketId)
  if (!found) return { ok: false, error: 'not_found' }
  if (!(TICKET_STATUSES as ReadonlyArray<string>).includes(status)) return { ok: false, error: 'validation_failed' }
  const ok = await adminSetStatus(ticketId, status as TicketStatus)
  if (!ok) return { ok: false, error: 'generic' }
  revalidatePath(`/admin/tickets/${ticketId}`)
  revalidatePath('/admin/tickets')
  return { ok: true }
}
