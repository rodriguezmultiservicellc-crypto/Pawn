/**
 * "Report a problem" tickets (patches/0229; Eddy, 2026-12-10). Pure — the
 * browser may import it. The lists are ALSO CHECKs in 0229: change both.
 */
import { z } from 'zod'

export const TICKET_CATEGORIES = ['bug', 'question', 'billing', 'feature', 'other'] as const
export type TicketCategory = (typeof TICKET_CATEGORIES)[number]

export const TICKET_SEVERITIES = ['low', 'normal', 'high'] as const
export type TicketSeverity = (typeof TICKET_SEVERITIES)[number]

export const TICKET_STATUSES = ['open', 'in_progress', 'resolved', 'closed'] as const
export type TicketStatus = (typeof TICKET_STATUSES)[number]

export const SUBJECT_MAX = 200
export const BODY_MAX = 5000
/** Screenshots per message. */
export const ATTACH_MAX = 5
/** Bytes per screenshot after the browser shrinks it (the bucket's limit). */
export const ATTACH_MAX_BYTES = 4 * 1024 * 1024
export const ATTACH_MIMES = ['image/jpeg', 'image/png', 'image/webp'] as const

export const newTicketSchema = z.object({
  category: z.enum(TICKET_CATEGORIES),
  severity: z.enum(TICKET_SEVERITIES),
  subject: z.string().trim().min(1).max(SUBJECT_MAX),
  description: z.string().trim().min(1).max(BODY_MAX),
  pageUrl: z.string().trim().max(500).optional().nullable(),
})

export const replySchema = z.string().trim().min(1).max(BODY_MAX)

/** A ticket's number as people say it: "#12". */
export function ticketRef(ref: number): string {
  return `#${ref}`
}

/** Tailwind classes for the status chip (semantic colors only). */
export const STATUS_CHIP: Record<TicketStatus, string> = {
  open: 'bg-info/10 text-info',
  in_progress: 'bg-warning/10 text-warning',
  resolved: 'bg-success/10 text-success',
  closed: 'bg-border text-muted',
}

/** A closed ticket takes no more replies; resolved still does (it reopens). */
export function acceptsReplies(status: TicketStatus): boolean {
  return status !== 'closed'
}

/**
 * Where the reporter was: only a path on this site, never a full outside
 * link (the browser sends document.referrer).
 */
export function cleanPageUrl(raw: string | null | undefined, origin: string): string | null {
  if (!raw) return null
  try {
    const u = new URL(raw, origin)
    if (u.origin !== origin) return null
    return (u.pathname + u.search).slice(0, 500)
  } catch {
    return null
  }
}
