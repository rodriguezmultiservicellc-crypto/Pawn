'use server'

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission, requireStaff } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { appBaseUrl } from '@/lib/store/orders'
import { loadStoreWhatsNew } from '@/lib/help/whats-new-server'
import { cleanPageUrl, newTicketSchema, replySchema } from '@/lib/help/tickets'
import { addAttachment, addReply, createTicket, ticketById } from '@/lib/help/tickets-server'

/**
 * Help & updates (patches/0229; Eddy, 2026-12-10).
 * File a ticket / reply / attach: 'help.report_problem' (every staff role by
 * default). Reading your own tickets and What's new: any staff member.
 * Guard first, service role second (rule 10).
 */

export type HelpError = 'validation_failed' | 'not_found' | 'closed' | 'too_large' | 'bad_type' | 'too_many' | 'generic'

const UUID = /^[0-9a-f-]{36}$/i

async function shopCtx() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  return { ctx, tenantId: ctx.tenantId }
}

export async function fileTicketAction(input: {
  category: string
  severity: string
  subject: string
  description: string
  pageUrl?: string | null
}): Promise<{ ok: true; id: string } | { ok: false; error: HelpError }> {
  const { ctx, tenantId } = await shopCtx()
  const { userId, role } = await requirePermission(tenantId, 'help.report_problem')
  const parsed = newTicketSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'validation_failed' }
  const h = await headers()
  const made = await createTicket({
    tenantId,
    userId,
    reporterRole: ctx.tenantRole ?? role,
    category: parsed.data.category,
    severity: parsed.data.severity,
    subject: parsed.data.subject,
    description: parsed.data.description,
    pageUrl: cleanPageUrl(parsed.data.pageUrl, appBaseUrl()),
    appVersion: process.env.NEXT_PUBLIC_APP_VERSION ?? null,
    userAgent: h.get('user-agent'),
  })
  if (!made) return { ok: false, error: 'generic' }
  revalidatePath('/help')
  return { ok: true, id: made.id }
}

/** The reporter's own ticket, or null (never another person's). */
async function myTicket(ticketId: string) {
  if (!UUID.test(ticketId)) return null
  const { tenantId } = await shopCtx()
  const { userId } = await requirePermission(tenantId, 'help.report_problem')
  const ticket = await ticketById(ticketId)
  if (!ticket || ticket.created_by !== userId) return null
  return { ticket, userId }
}

export async function replyMyTicketAction(
  ticketId: string,
  body: string,
): Promise<{ ok: true; messageId: string } | { ok: false; error: HelpError }> {
  const mine = await myTicket(ticketId)
  if (!mine) return { ok: false, error: 'not_found' }
  const text = replySchema.safeParse(body)
  if (!text.success) return { ok: false, error: 'validation_failed' }
  const res = await addReply({ ticket: mine.ticket, authorId: mine.userId, kind: 'reporter', body: text.data })
  if ('error' in res) return { ok: false, error: res.error }
  revalidatePath(`/help/tickets/${ticketId}`)
  return { ok: true, messageId: res.messageId }
}

/** One screenshot on the reporter's ticket (messageId null = on the ticket itself). */
export async function attachMyTicketAction(
  ticketId: string,
  messageId: string | null,
  form: FormData,
): Promise<{ ok: true } | { ok: false; error: HelpError }> {
  const mine = await myTicket(ticketId)
  if (!mine) return { ok: false, error: 'not_found' }
  if (messageId !== null && !UUID.test(messageId)) return { ok: false, error: 'validation_failed' }
  const file = form.get('file')
  if (!(file instanceof File)) return { ok: false, error: 'validation_failed' }
  const res = await addAttachment({ ticket: mine.ticket, messageId, userId: mine.userId, file })
  if ('error' in res) return { ok: false, error: res.error }
  revalidatePath(`/help/tickets/${ticketId}`)
  return { ok: true }
}

/** The person saw What's new up to this entry (the menu dot goes away). */
export async function markWhatsNewSeenAction(entryId: string): Promise<void> {
  if (typeof entryId !== 'string' || !(await loadStoreWhatsNew()).some((e) => e.id === entryId)) return
  const { ctx, tenantId } = await shopCtx()
  await requireStaff(tenantId)
  await createAdminClient().from('profiles').update({ whats_new_seen: entryId }).eq('id', ctx.userId)
  revalidatePath('/', 'layout')
}
