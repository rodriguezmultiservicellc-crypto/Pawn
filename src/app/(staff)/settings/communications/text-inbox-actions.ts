'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requireOwner } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { resolveTwilioCreds } from '@/lib/twilio/sms'
import { findInboundTarget, inboundWebhookUrl, setInboundUrl, type InboundError } from '@/lib/twilio/inbound-config'
import { changeTwoWayWithBilling } from '@/lib/saas/two-way-server'
import type { BillingRefusal } from '@/lib/saas/addons-server'

export type TextInboxSwitchResult =
  | { ok: true }
  /** The number's incoming texts go somewhere else today: ask before taking them. */
  | { ok: false; error: 'replaces'; host: string }
  | { ok: false; error: InboundError | 'not_set_up' | 'app_url' | 'failed' | BillingRefusal }

const hostOf = (url: string): string => {
  try {
    return new URL(url).host
  } catch {
    return url.slice(0, 80)
  }
}

/**
 * Settings → Communications → Two-way texting (patches/0296). Owner /
 * chain_admin only (it changes the shop's Twilio account, like the logins on
 * this page — not a permission key).
 *
 * ON: Sol finds where Twilio sends the shop's incoming texts (its number, or
 * its Messaging Service), remembers what was there, and points it at the
 * shop's own webhook. When it already points somewhere else, nothing is
 * changed until the owner confirms (`confirmReplace`) — another program may be
 * reading those texts. Twilio FIRST, then Sol's switch.
 * OFF: the address that was there before is put back, then the switch goes
 * off. If Twilio cannot be changed the switch stays as it was (a switch that
 * is off while Twilio still sends here would lose every text).
 * BILLING (rule 80): the switch is part of the two-way texting add-on —
 * `changeTwoWayWithBilling` bills Stripe first when it starts the add-on
 * (refused = nothing changes), and follows a switch-off.
 */
export async function setTextInboxAction(on: boolean, confirmReplace: boolean): Promise<TextInboxSwitchResult> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const tenantId = ctx.tenantId
  const { userId } = await requireOwner(tenantId)
  if (typeof on !== 'boolean') return { ok: false, error: 'failed' }
  const res = await changeTwoWayWithBilling<TextInboxSwitchResult>({
    tenantId,
    actorId: userId,
    reason: on ? 'text_inbox_on' : 'text_inbox_off',
    change: { textInbox: on },
    write: () => switchTextInbox(tenantId, userId, on, confirmReplace),
  })
  revalidatePath('/settings/communications')
  revalidatePath('/messages')
  return res
}

async function switchTextInbox(tenantId: string, userId: string, on: boolean, confirmReplace: boolean): Promise<TextInboxSwitchResult> {
  const admin = createAdminClient()
  const [creds, { data: row, error }] = await Promise.all([
    resolveTwilioCreds(tenantId),
    admin
      .from('settings')
      .select('text_inbox_enabled, text_inbox_target_kind, text_inbox_target_sid, text_inbox_previous_url')
      .eq('tenant_id', tenantId)
      .maybeSingle(),
  ])
  if (error || !row) return { ok: false, error: 'failed' }
  if (!creds.accountSid || !creds.authToken) return { ok: false, error: 'not_set_up' }
  const login = { accountSid: creds.accountSid, authToken: creds.authToken }
  const ours = inboundWebhookUrl(tenantId)
  if (!ours) return { ok: false, error: 'app_url' }

  if (on) {
    const found = await findInboundTarget(login, { fromNumber: creds.smsFrom, messagingServiceSid: creds.messagingServiceSid })
    if (!found.ok) return { ok: false, error: found.error }
    const target = found.value
    const elsewhere = target.currentUrl && target.currentUrl !== ours ? target.currentUrl : null
    if (elsewhere && !confirmReplace) return { ok: false, error: 'replaces', host: hostOf(elsewhere) }

    if (target.currentUrl !== ours) {
      const set = await setInboundUrl(login, target, ours)
      if (!set.ok) return { ok: false, error: set.error }
    }
    const { error: wErr } = await admin
      .from('settings')
      .update({
        text_inbox_enabled: true,
        text_inbox_target_kind: target.kind,
        text_inbox_target_sid: target.sid,
        // Keep what was there the FIRST time (a second "on" must not forget it).
        text_inbox_previous_url: elsewhere ?? row.text_inbox_previous_url ?? null,
      })
      .eq('tenant_id', tenantId)
    if (wErr) {
      // Twilio points here and Sol's switch is off: put Twilio back.
      if (target.currentUrl !== ours) await setInboundUrl(login, target, target.currentUrl ?? '')
      console.error('[text-inbox] switch on: save failed', wErr.message)
      return { ok: false, error: 'failed' }
    }
    await logAudit({
      tenantId,
      userId,
      action: 'update',
      tableName: 'settings',
      recordId: tenantId,
      changes: { text_inbox_enabled: true, target: target.kind, replaced_host: elsewhere ? hostOf(elsewhere) : null },
    })
  } else {
    if (row.text_inbox_target_kind && row.text_inbox_target_sid) {
      const back = await setInboundUrl(
        login,
        { kind: row.text_inbox_target_kind as 'number' | 'service', sid: row.text_inbox_target_sid },
        row.text_inbox_previous_url ?? '',
      )
      if (!back.ok) return { ok: false, error: back.error }
    }
    const { error: wErr } = await admin
      .from('settings')
      .update({ text_inbox_enabled: false, text_inbox_target_kind: null, text_inbox_target_sid: null, text_inbox_previous_url: null })
      .eq('tenant_id', tenantId)
    if (wErr) return { ok: false, error: 'failed' }
    await logAudit({
      tenantId,
      userId,
      action: 'update',
      tableName: 'settings',
      recordId: tenantId,
      changes: { text_inbox_enabled: false, restored_host: row.text_inbox_previous_url ? hostOf(row.text_inbox_previous_url) : null },
    })
  }
  return { ok: true }
}
