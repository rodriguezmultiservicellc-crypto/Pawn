import 'server-only'

import { createAdminClient } from '@/lib/supabase/admin'
import { sendPlatformEmail } from '@/lib/email/platform'
import { getPlatformContact } from '@/lib/platform/contact-server'
import { appBaseUrl } from '@/lib/store/orders'
import { escapeHtml } from '@/lib/comms/render'
import { isStaffOnlyEmail } from '@/lib/auth/username'
import {
  ATTACH_MAX,
  ATTACH_MAX_BYTES,
  ATTACH_MIMES,
  acceptsReplies,
  ticketRef,
  type TicketCategory,
  type TicketSeverity,
  type TicketStatus,
} from './tickets'

/**
 * "Report a problem" tickets (patches/0229). The three tables have RLS on
 * and NO policy: everything here runs with the service role, and every
 * function is called only AFTER the caller's check (requirePermission
 * 'help.report_problem' for a reporter, requireSuperAdmin for Admin >
 * Tickets). A reporter only ever reaches tickets they filed — every reporter
 * read filters `created_by` = them.
 */

export const SUPPORT_BUCKET = 'support-attachments'
const SIGNED_TTL = 60 * 60

export type TicketRow = {
  id: string
  ref: number
  tenant_id: string
  created_by: string
  category: TicketCategory
  severity: TicketSeverity
  subject: string
  description: string
  status: TicketStatus
  page_url: string | null
  app_version: string | null
  user_agent: string | null
  reporter_role: string | null
  reporter_unread: boolean
  admin_unread: boolean
  last_activity_at: string
  resolved_at: string | null
  created_at: string
  /** 'assistant' = the help assistant filed it for the person (patches/0338). */
  source: 'form' | 'assistant'
  /** What was on the person's screen, when the assistant filed it. */
  screen_text: string | null
}

export type TicketMessage = {
  id: string
  author_kind: 'reporter' | 'admin'
  body: string
  created_at: string
}

export type TicketAttachment = {
  id: string
  message_id: string | null
  url: string | null
}

export type TicketThread = {
  ticket: TicketRow
  messages: TicketMessage[]
  attachments: TicketAttachment[]
}

const TICKET_COLS =
  'id, ref, tenant_id, created_by, category, severity, subject, description, status, page_url, app_version, user_agent, reporter_role, reporter_unread, admin_unread, last_activity_at, resolved_at, created_at, source, screen_text'

// ── Reporter ──────────────────────────────────────────────────────────────

/** The tickets this person filed, newest activity first. */
export async function listMyTickets(userId: string): Promise<TicketRow[]> {
  const { data, error } = await createAdminClient()
    .from('support_tickets')
    .select(TICKET_COLS)
    .eq('created_by', userId)
    .order('last_activity_at', { ascending: false })
    .limit(200)
  if (error) throw new Error(`support tickets: ${error.message}`)
  return (data ?? []) as TicketRow[]
}

/**
 * This person's reports Sol Jewelry Suite answered that they have not opened yet,
 * newest first: the banner on every staff page and the menu dot. Opening the
 * report (loadMyTicket) clears it. A failed read shows nothing (never blocks
 * a page).
 */
export async function unreadAnswers(userId: string): Promise<Array<{ id: string; ref: number; subject: string }>> {
  const { data, error } = await createAdminClient()
    .from('support_tickets')
    .select('id, ref, subject')
    .eq('created_by', userId)
    .eq('reporter_unread', true)
    .order('last_activity_at', { ascending: false })
    .limit(5)
  if (error) {
    console.error('[support] unread answers', error.message)
    return []
  }
  return data ?? []
}

export async function createTicket(args: {
  tenantId: string
  userId: string
  reporterRole: string | null
  category: TicketCategory
  severity: TicketSeverity
  subject: string
  description: string
  pageUrl: string | null
  appVersion: string | null
  userAgent: string | null
  /** Filed by the assistant FOR the person (patches/0338): the chat it came
   *  from (one report per chat) and what was on their screen. */
  assistant?: { conversationId: string; screenText: string | null }
}): Promise<{ id: string; ref: number } | null> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('support_tickets')
    .insert({
      tenant_id: args.tenantId,
      created_by: args.userId,
      reporter_role: args.reporterRole,
      category: args.category,
      severity: args.severity,
      subject: args.subject,
      description: args.description,
      page_url: args.pageUrl,
      app_version: args.appVersion?.slice(0, 64) ?? null,
      user_agent: args.userAgent?.slice(0, 400) ?? null,
      ...(args.assistant
        ? { source: 'assistant', assistant_conversation_id: args.assistant.conversationId, screen_text: args.assistant.screenText?.slice(0, 12000) ?? null }
        : {}),
    })
    .select('id, ref')
    .single()
  if (error || !data) {
    console.error('[support] create', error?.message)
    return null
  }
  await notifyOperator({
    tenantId: args.tenantId,
    ticketId: data.id,
    ref: data.ref,
    heading: 'New support ticket',
    subject: args.subject,
    body: args.description,
    reporterId: args.userId,
  })
  return { id: data.id, ref: data.ref }
}

/** The report the assistant already filed from this chat, if any (one per chat). */
export async function assistantTicketOf(conversationId: string): Promise<{ id: string; ref: number } | null> {
  const { data } = await createAdminClient().from('support_tickets').select('id, ref').eq('assistant_conversation_id', conversationId).maybeSingle()
  return data ?? null
}

/** How many reports the assistant filed for this person in the last 24 hours; null = could not be counted. */
export async function assistantTicketsToday(userId: string): Promise<number | null> {
  const since = new Date(Date.now() - 24 * 3600_000).toISOString()
  const { count, error } = await createAdminClient()
    .from('support_tickets')
    .select('id', { count: 'exact', head: true })
    .eq('created_by', userId)
    .eq('source', 'assistant')
    .gt('created_at', since)
  return error ? null : (count ?? 0)
}

/** The person's own ticket with its thread; null when it is not theirs. */
/** `justRead`: it had an unopened answer until now (the page refreshes the
 *  staff frame once, so the banner and the menu dot go away). */
export async function loadMyTicket(
  ticketId: string,
  userId: string,
): Promise<(TicketThread & { justRead: boolean }) | null> {
  const ticket = await ticketById(ticketId)
  if (!ticket || ticket.created_by !== userId) return null
  const justRead = ticket.reporter_unread
  if (justRead) {
    await createAdminClient().from('support_tickets').update({ reporter_unread: false }).eq('id', ticketId)
    ticket.reporter_unread = false
  }
  return { ...(await threadOf(ticket)), justRead }
}

// ── Both sides ────────────────────────────────────────────────────────────

/**
 * A reply on a ticket. `kind` says who writes: the reporter (their own
 * ticket only — the caller has checked) or the operator. The other side's
 * unread flag goes on; a reporter replying to a resolved ticket reopens it.
 */
export async function addReply(args: {
  ticket: TicketRow
  authorId: string
  kind: 'reporter' | 'admin'
  body: string
}): Promise<{ messageId: string } | { error: 'closed' | 'generic' }> {
  if (!acceptsReplies(args.ticket.status)) return { error: 'closed' }
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('support_ticket_messages')
    .insert({ ticket_id: args.ticket.id, author_id: args.authorId, author_kind: args.kind, body: args.body })
    .select('id')
    .single()
  if (error || !data) {
    console.error('[support] reply', error?.message)
    return { error: 'generic' }
  }
  const now = new Date().toISOString()
  const patch =
    args.kind === 'admin'
      ? { reporter_unread: true, admin_unread: false, last_activity_at: now }
      : {
          admin_unread: true,
          last_activity_at: now,
          ...(args.ticket.status === 'resolved' ? { status: 'open' as const } : {}),
        }
  await admin.from('support_tickets').update(patch).eq('id', args.ticket.id)

  if (args.kind === 'admin') {
    await notifyReporter({ ticket: args.ticket, body: args.body })
  } else {
    await notifyOperator({
      tenantId: args.ticket.tenant_id,
      ticketId: args.ticket.id,
      ref: args.ticket.ref,
      heading: 'New reply on a support ticket',
      subject: args.ticket.subject,
      body: args.body,
      reporterId: args.authorId,
    })
  }
  return { messageId: data.id }
}

/**
 * One screenshot, already shrunk by the browser, onto the ticket (or one of
 * its messages). Bytes and type are checked again here.
 */
export async function addAttachment(args: {
  ticket: TicketRow
  messageId: string | null
  userId: string
  file: File
}): Promise<{ ok: true } | { error: 'too_large' | 'bad_type' | 'too_many' | 'generic' }> {
  const mime = args.file.type as (typeof ATTACH_MIMES)[number]
  if (!ATTACH_MIMES.includes(mime)) return { error: 'bad_type' }
  if (args.file.size <= 0 || args.file.size > ATTACH_MAX_BYTES) return { error: 'too_large' }
  const bytes = new Uint8Array(await args.file.arrayBuffer())
  if (!looksLikeImage(bytes, mime)) return { error: 'bad_type' }

  const admin = createAdminClient()
  let countQuery = admin
    .from('support_ticket_attachments')
    .select('id', { count: 'exact', head: true })
    .eq('ticket_id', args.ticket.id)
  countQuery = args.messageId ? countQuery.eq('message_id', args.messageId) : countQuery.is('message_id', null)
  const { count } = await countQuery
  if ((count ?? 0) >= ATTACH_MAX) return { error: 'too_many' }

  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg'
  const path = `${args.ticket.tenant_id}/${args.ticket.id}/${crypto.randomUUID()}.${ext}`
  const up = await admin.storage.from(SUPPORT_BUCKET).upload(path, bytes, { contentType: mime, upsert: false })
  if (up.error) {
    console.error('[support] upload', up.error.message)
    return { error: 'generic' }
  }
  const { error } = await admin.from('support_ticket_attachments').insert({
    ticket_id: args.ticket.id,
    message_id: args.messageId,
    path,
    mime,
    size_bytes: bytes.byteLength,
    created_by: args.userId,
  })
  if (error) {
    console.error('[support] attachment row', error.message)
    return { error: 'generic' }
  }
  return { ok: true }
}

/** The ticket row by id (no access check: callers check). */
export async function ticketById(ticketId: string): Promise<TicketRow | null> {
  const { data } = await createAdminClient()
    .from('support_tickets')
    .select(TICKET_COLS)
    .eq('id', ticketId)
    .maybeSingle()
  return (data as TicketRow | null) ?? null
}

// ── Operator (superadmin) ─────────────────────────────────────────────────

export type AdminTicketRow = TicketRow & { shop: string; reporter: string }

export async function adminListTickets(status: TicketStatus | 'active' | 'all'): Promise<AdminTicketRow[]> {
  const admin = createAdminClient()
  let q = admin.from('support_tickets').select(TICKET_COLS).order('last_activity_at', { ascending: false }).limit(500)
  if (status === 'active') q = q.in('status', ['open', 'in_progress'])
  else if (status !== 'all') q = q.eq('status', status)
  const { data, error } = await q
  if (error) throw new Error(`support tickets: ${error.message}`)
  const rows = (data ?? []) as TicketRow[]
  const [shops, people] = await Promise.all([shopNames(rows), reporterNames(rows)])
  return rows.map((r) => ({ ...r, shop: shops.get(r.tenant_id) ?? '—', reporter: people.get(r.created_by) ?? '—' }))
}

export async function adminOpenTicketCount(): Promise<number> {
  const { count } = await createAdminClient()
    .from('support_tickets')
    .select('id', { count: 'exact', head: true })
    .in('status', ['open', 'in_progress'])
  return count ?? 0
}

export async function adminLoadTicket(
  ticketId: string,
): Promise<(TicketThread & { shop: string; reporter: string; reporterEmail: string | null }) | null> {
  const ticket = await ticketById(ticketId)
  if (!ticket) return null
  if (ticket.admin_unread) {
    await createAdminClient().from('support_tickets').update({ admin_unread: false }).eq('id', ticketId)
    ticket.admin_unread = false
  }
  const [thread, shops, people, email] = await Promise.all([
    threadOf(ticket),
    shopNames([ticket]),
    reporterNames([ticket]),
    reporterEmail(ticket.created_by),
  ])
  return {
    ...thread,
    shop: shops.get(ticket.tenant_id) ?? '—',
    reporter: people.get(ticket.created_by) ?? '—',
    reporterEmail: email,
  }
}

export async function adminSetStatus(ticketId: string, status: TicketStatus): Promise<boolean> {
  const { error } = await createAdminClient().from('support_tickets').update({ status }).eq('id', ticketId)
  if (error) console.error('[support] status', error.message)
  return !error
}

// ── Internals ─────────────────────────────────────────────────────────────

async function threadOf(ticket: TicketRow): Promise<TicketThread> {
  const admin = createAdminClient()
  const [{ data: msgs }, { data: atts }] = await Promise.all([
    admin
      .from('support_ticket_messages')
      .select('id, author_kind, body, created_at')
      .eq('ticket_id', ticket.id)
      .order('created_at', { ascending: true }),
    admin
      .from('support_ticket_attachments')
      .select('id, message_id, path')
      .eq('ticket_id', ticket.id)
      .order('created_at', { ascending: true }),
  ])
  const paths = (atts ?? []).map((a) => a.path)
  const signed = new Map<string, string>()
  if (paths.length > 0) {
    const { data } = await admin.storage.from(SUPPORT_BUCKET).createSignedUrls(paths, SIGNED_TTL)
    for (const d of data ?? []) if (d.path && d.signedUrl) signed.set(d.path, d.signedUrl)
  }
  return {
    ticket,
    messages: (msgs ?? []) as TicketMessage[],
    attachments: (atts ?? []).map((a) => ({ id: a.id, message_id: a.message_id, url: signed.get(a.path) ?? null })),
  }
}

async function shopNames(rows: ReadonlyArray<{ tenant_id: string }>): Promise<Map<string, string>> {
  const ids = [...new Set(rows.map((r) => r.tenant_id))]
  if (ids.length === 0) return new Map()
  const { data } = await createAdminClient().from('tenants').select('id, name').in('id', ids)
  return new Map((data ?? []).map((t) => [t.id, t.name]))
}

async function reporterNames(rows: ReadonlyArray<{ created_by: string }>): Promise<Map<string, string>> {
  const ids = [...new Set(rows.map((r) => r.created_by))]
  if (ids.length === 0) return new Map()
  const { data } = await createAdminClient().from('profiles').select('id, full_name').in('id', ids)
  return new Map((data ?? []).map((p) => [p.id, p.full_name ?? '—']))
}

async function reporterEmail(userId: string): Promise<string | null> {
  const { data } = await createAdminClient().auth.admin.getUserById(userId)
  const email = data.user?.email ?? null
  return email && !isStaffOnlyEmail(email) ? email : null
}

/** PNG / JPEG / WebP by their first bytes, matching the type claimed. */
function looksLikeImage(b: Uint8Array, mime: string): boolean {
  if (mime === 'image/png') return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47
  if (mime === 'image/jpeg') return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
  if (mime === 'image/webp')
    return b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45
  return false
}

/** Sol Jewelry Suite's contact email hears about a new ticket or reply. Never throws. */
async function notifyOperator(args: {
  tenantId: string
  ticketId: string
  ref: number
  heading: string
  subject: string
  body: string
  reporterId: string
}): Promise<void> {
  try {
    const contact = await getPlatformContact()
    if (!contact.email) return
    const [shops, people] = await Promise.all([
      shopNames([{ tenant_id: args.tenantId }]),
      reporterNames([{ created_by: args.reporterId }]),
    ])
    const url = `${appBaseUrl()}/admin/tickets/${args.ticketId}`
    const who = `${people.get(args.reporterId) ?? '—'} · ${shops.get(args.tenantId) ?? '—'}`
    const preview = args.body.slice(0, 600)
    await sendPlatformEmail({
      tenantId: args.tenantId,
      to: contact.email,
      kind: 'support_ticket',
      subject: `[Sol Jewelry Suite support ${ticketRef(args.ref)}] ${args.subject}`.slice(0, 200),
      html: `<p><strong>${escapeHtml(args.heading)}</strong> — ${escapeHtml(who)}</p><p><strong>${escapeHtml(args.subject)}</strong></p><p style="white-space:pre-wrap">${escapeHtml(preview)}</p><p><a href="${url}">${url}</a></p>`,
      text: `${args.heading} — ${who}\n\n${args.subject}\n\n${preview}\n\n${url}`,
    })
  } catch (err) {
    console.error('[support] notify operator', err)
  }
}

/** The reporter hears about an answer by email (both languages), when they have a real email. */
async function notifyReporter(args: { ticket: TicketRow; body: string }): Promise<void> {
  try {
    const email = await reporterEmail(args.ticket.created_by)
    if (!email) return
    const url = `${appBaseUrl()}/help/tickets/${args.ticket.id}`
    const ref = ticketRef(args.ticket.ref)
    const preview = escapeHtml(args.body.slice(0, 600))
    const subject = escapeHtml(args.ticket.subject)
    await sendPlatformEmail({
      tenantId: args.ticket.tenant_id,
      to: email,
      kind: 'support_ticket',
      subject: `Sol Jewelry Suite answered your problem ${ref} / Sol Jewelry Suite respondió su problema ${ref}`,
      html:
        `<p>Sol Jewelry Suite answered your problem report <strong>${ref} — ${subject}</strong>:</p>` +
        `<p style="white-space:pre-wrap">${preview}</p>` +
        `<p><a href="${url}">Open it in Help &amp; updates</a></p><hr>` +
        `<p>Sol Jewelry Suite respondió su reporte <strong>${ref} — ${subject}</strong>. ` +
        `<a href="${url}">Ábralo en Ayuda y novedades</a>.</p>`,
      text: `Sol Jewelry Suite answered your problem report ${ref} — ${args.ticket.subject}:\n\n${args.body.slice(0, 600)}\n\n${url}\n\n---\nSol Jewelry Suite respondió su reporte ${ref}. Ábralo en Ayuda y novedades: ${url}`,
    })
  } catch (err) {
    console.error('[support] notify reporter', err)
  }
}
