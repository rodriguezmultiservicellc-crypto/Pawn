import 'server-only'

/**
 * The Twilio balance guard's reads and writes (rules: twilio-guard.ts).
 * The balance is RMS's main account, read with Sol's own main key
 * (checkPlatformTwilio — a store's subaccount cannot read it: Twilio answers
 * 404 there, read 2026-12-18). The hold lives in platform_settings
 * 'text_campaign_hold' ({} = no hold), written only here; Sol's contact is
 * emailed ONCE per hold.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { checkPlatformTwilio } from '@/lib/twilio/platform'
import { getPlatformContact } from '@/lib/platform/contact-server'
import { sendOperatorEmail } from '@/lib/email/platform'
import { appBaseUrl } from '@/lib/store/orders'
import { escapeHtml } from '@/lib/html/escape'
import { loadCreditSettings } from './credit-server'
import { UNITS_PER_DOLLAR, unitsText } from './costs'
import { DEFAULT_RESERVE_UNITS, parseHold, type HoldReason, type HoldState } from './twilio-guard'

const HOLD_KEY = 'text_campaign_hold'

/** RMS's Twilio balance in units (sign kept), or null when it cannot be read or is not in dollars. */
export async function readTwilioBalanceUnits(): Promise<number | null> {
  const r = await checkPlatformTwilio()
  if (r.status !== 'ok' || r.balance == null) return null
  if ((r.currency ?? '').toUpperCase() !== 'USD') return null
  return Math.round(r.balance * UNITS_PER_DOLLAR)
}

/** The reserve Admin set (Admin > Text credit), units. Not readable = the default. */
export async function loadReserveUnits(): Promise<number> {
  const s = await loadCreditSettings()
  const n = Number(s?.twilioReserve)
  return s && Number.isFinite(n) ? Math.round(n * UNITS_PER_DOLLAR) : DEFAULT_RESERVE_UNITS
}

/**
 * The most parts any text waiting to go may take (campaigns queued / sending),
 * or 0 when no campaign is waiting. Throws on a failed read (rule 53).
 */
export async function waitingMaxParts(): Promise<number> {
  const { data, error } = await createAdminClient().from('text_campaigns').select('parts_en, parts_es').in('status', ['queued', 'sending']).limit(1000)
  if (error) throw new Error(`text_campaigns: ${error.message}`)
  return (data ?? []).reduce((m, c) => Math.max(m, c.parts_en ?? 0, c.parts_es ?? 0), 0)
}

/** The hold now (null = none). A failed read is "no hold" for screens only. */
export async function loadHold(): Promise<HoldState | null> {
  const { data, error } = await createAdminClient().from('platform_settings').select('value').eq('key', HOLD_KEY).maybeSingle()
  if (error) {
    console.error('[campaigns.guard] hold read', error.message)
    return null
  }
  return parseHold(data?.value)
}

/** Texts are held: keep when it started, email Sol's contact once. */
export async function setHold(reason: HoldReason, balanceUnits: number | null, reserveUnits: number): Promise<void> {
  const admin = createAdminClient()
  const now = new Date().toISOString()
  const before = await loadHold()
  const state = {
    since: before?.since ?? now,
    reason,
    balance_units: balanceUnits,
    notified_at: before?.notifiedAt ?? null,
  }
  if (!state.notified_at) {
    const sent = await emailHold(reason, balanceUnits, reserveUnits)
    if (sent) state.notified_at = now
  }
  const { error } = await admin.from('platform_settings').upsert({ key: HOLD_KEY, value: state })
  if (error) console.error('[campaigns.guard] hold write', error.message)
}

/** Texts go again: the hold ends (a later hold emails again). */
export async function clearHold(): Promise<void> {
  const before = await loadHold()
  if (!before) return
  const { error } = await createAdminClient().from('platform_settings').upsert({ key: HOLD_KEY, value: {} })
  if (error) console.error('[campaigns.guard] hold clear', error.message)
}

async function emailHold(reason: HoldReason, balanceUnits: number | null, reserveUnits: number): Promise<boolean> {
  try {
    const contact = await getPlatformContact()
    if (!contact.email) return false
    const link = `${appBaseUrl()}/admin/text-credit`
    const subject = reason === 'balance_low' ? 'Text campaigns are waiting: RMS’s Twilio balance is low' : 'Text campaigns are waiting: Twilio’s balance could not be read'
    const line =
      reason === 'balance_low'
        ? `RMS’s Twilio balance is ${balanceUnits == null ? '?' : unitsText(balanceUnits)}, and ${unitsText(reserveUnits)} is kept for everything else (Luna Azul, reminders, receipts). Campaign texts are waiting — nothing is lost or charged. Add funds in Twilio (Console > Billing); they go out again by themselves within a minute.`
        : 'Sol could not read RMS’s Twilio balance with its main key, so campaign texts are waiting — nothing is lost or charged. Check System health and the Twilio key on Vercel.'
    const r = await sendOperatorEmail({
      to: contact.email,
      subject,
      text: `${line}\n\n${link}`,
      html: `<p>${escapeHtml(line)}</p><p><a href="${escapeHtml(link)}">Open Admin &gt; Text credit</a></p>`,
    })
    return r.ok
  } catch (e) {
    console.error('[campaigns.guard] email', e instanceof Error ? e.message : e)
    return false
  }
}
