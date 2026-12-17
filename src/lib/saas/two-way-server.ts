import 'server-only'

/**
 * Two-way texting billing — the one guarded write (rule 80; Eddy, 2026-12-17:
 * "$29 a month two-way, WhatsApp included in it"). The add-on
 * `two_way_texting` is ONE item while the store has the Text inbox on OR its
 * WhatsApp connected (`twoWayOn`). Turning either on or off goes through
 * here: when it starts the item, Stripe first (refused = nothing written);
 * when it ends it, the switch first and Stripe follows (never refused). The
 * other switch keeps the item on: turning the inbox off while WhatsApp is
 * connected bills the same.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { changeSitesWithBilling, type BillingRefusal } from './addons-server'
import { twoWayOn } from './addons'

export async function changeTwoWayWithBilling<R extends { ok: boolean }>(args: {
  tenantId: string
  actorId: string | null
  reason: string
  /** What changes: the Text inbox switch and / or WhatsApp being connected. */
  change: { textInbox?: boolean; whatsappConnected?: boolean }
  write: () => Promise<R>
}): Promise<R | { ok: false; error: BillingRefusal }> {
  const admin = createAdminClient()
  const turnsOff = args.change.textInbox === false || args.change.whatsappConnected === false
  const turnsOn = args.change.textInbox === true || args.change.whatsappConnected === true
  const [inbox, wa] = await Promise.all([
    admin.from('settings').select('text_inbox_enabled').eq('tenant_id', args.tenantId).maybeSingle(),
    admin.from('whatsapp_connections').select('status').eq('tenant_id', args.tenantId).maybeSingle(),
  ])
  if (inbox.error || wa.error) {
    console.error('[two-way] read', args.tenantId, inbox.error?.message ?? wa.error?.message)
    // Only switching OFF may go ahead unread (it never bills more; the nightly reconcile follows).
    return turnsOff && !turnsOn ? args.write() : { ok: false, error: 'billing_unavailable' }
  }
  const inboxNext = args.change.textInbox ?? inbox.data?.text_inbox_enabled === true
  const waNext = args.change.whatsappConnected ?? wa.data?.status === 'connected'
  const next = twoWayOn(inboxNext, waNext ? 'connected' : null)
  return changeSitesWithBilling({
    tenantId: args.tenantId,
    actorId: args.actorId,
    reason: args.reason,
    next: (sites) => [...sites],
    nextTwoWay: () => next,
    write: args.write,
    onlyRemoves: !next,
  })
}
