/**
 * What the daily repair job sends about a ticket waiting for pickup (Eddy,
 * 2026-11-30: "stop after 3 reminders"). The "ready" notice first, then at
 * most PICKUP_REMINDER_MAX reminders that actually went out (sent /
 * delivered / still sending); failed or blocked tries do not count. After
 * that, nothing more — the clerk can still send one by hand. Pure.
 */

export const PICKUP_REMINDER_MAX = 3

/** message_log statuses that mean the reminder reached Twilio / Resend. */
export const COUNTED_STATUSES = ['queued', 'sent', 'delivered'] as const

export function nextPickupMessage(args: {
  readyNoticeLogged: boolean
  remindersSent: number
}): 'repair_ready' | 'repair_pickup_reminder' | null {
  if (!args.readyNoticeLogged) return 'repair_ready'
  if (args.remindersSent >= PICKUP_REMINDER_MAX) return null
  return 'repair_pickup_reminder'
}
