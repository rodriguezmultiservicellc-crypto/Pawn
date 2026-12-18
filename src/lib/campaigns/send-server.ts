import 'server-only'

/**
 * The campaign sender (patches/0310, rule 83), run every minute by
 * /api/cron/text-campaigns. text_campaign_claim hands out texts — quiet hours,
 * registration and credit already checked, each text claimed by ONE run — and
 * every text then goes:
 *   sendVerdict (messageBlock, the customer as they are NOW, same phone)
 *   → dispatchCampaignText (the store's MARKETING Messaging Service)
 *   → text_campaign_recipient_done (the result + the charge, one transaction).
 * Charged: a text Twilio took ('sent'), or one whose answer was lost
 * ('unknown' — it may have gone). Never charged: skipped, refused (failed),
 * a STOP'd number Twilio refused (skipped 'opted_out').
 *
 * Before any claim the TWILIO BALANCE GUARD (twilio-guard.ts) reads RMS's
 * Twilio balance and claims only what fits above the reserve; nothing fits or
 * the balance is unreadable = nothing is claimed (the texts wait, uncharged).
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { dispatchCampaignText } from '@/lib/comms/dispatch'
import { campaignText, campaignWords, sendVerdict, type SkipReason } from './model'
import { smsParts } from './sms-parts'
import { maybeNotifyLowBalance } from './credit-server'
import { guardSpent, guardVerdict, type HoldReason } from './twilio-guard'
import { clearHold, loadReserveUnits, readTwilioBalanceUnits, setHold, waitingMaxParts } from './twilio-guard-server'

/** One run stops claiming after this (the cron's maxDuration is 60 s). */
const RUN_BUDGET_MS = 40_000
/** A gap between two texts of one store (a 10DLC number's throughput is a few a second). */
const GAP_MS = 300

type Claimed = {
  recipient_id: string
  tenant_id: string
  campaign_id: string
  customer_id: string
  phone: string
  language: 'en' | 'es'
  body: string
  parts: number
}

export type SendRunResult = {
  claimed: number
  sent: number
  skipped: number
  failed: number
  unknown: number
  errors: number
  /** Set when the Twilio balance guard held every text this run. */
  held: HoldReason | null
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function runCampaignSends(): Promise<SendRunResult> {
  const out: SendRunResult = { claimed: 0, sent: 0, skipped: 0, failed: 0, unknown: 0, errors: 0, held: null }
  const started = Date.now()
  const admin = createAdminClient()
  const touched = new Set<string>()

  // The Twilio balance guard (twilio-guard.ts): nothing waiting = no Twilio call.
  const maxParts = await waitingMaxParts()
  if (maxParts === 0) {
    await clearHold()
    return out
  }
  const [balance, reserve] = await Promise.all([readTwilioBalanceUnits(), loadReserveUnits()])
  let spent = 0

  while (Date.now() - started < RUN_BUDGET_MS) {
    const verdict = guardVerdict(balance, reserve, spent, maxParts)
    if (!verdict.ok) {
      // Nothing is claimed: the texts wait, uncharged. Sol's contact is told once.
      if (out.claimed === 0) {
        await setHold(verdict.reason, balance, reserve)
        out.held = verdict.reason
      }
      break
    }
    const limit = Math.min(40, verdict.maxTexts)
    const { data, error } = await admin.rpc('text_campaign_claim', { p_limit: limit, p_per_tenant: Math.min(20, limit) })
    if (error) throw new Error(`text_campaign_claim: ${error.message}`)
    const batch = (data ?? []) as Claimed[]
    if (batch.length === 0) break
    if (out.claimed === 0) await clearHold()
    out.claimed += batch.length
    spent += guardSpent(batch.reduce((n, c) => n + (c.parts || maxParts), 0))

    const byTenant = new Map<string, Claimed[]>()
    for (const c of batch) byTenant.set(c.tenant_id, [...(byTenant.get(c.tenant_id) ?? []), c])
    await Promise.all(
      [...byTenant.entries()].map(async ([tenantId, list]) => {
        touched.add(tenantId)
        const r = await sendForTenant(tenantId, list)
        out.sent += r.sent
        out.skipped += r.skipped
        out.failed += r.failed
        out.unknown += r.unknown
        out.errors += r.errors
      }),
    )
  }

  for (const t of touched) await maybeNotifyLowBalance(t)
  return out
}

type TenantOut = Omit<SendRunResult, 'claimed' | 'held'>

async function sendForTenant(tenantId: string, list: Claimed[]): Promise<TenantOut> {
  const out: TenantOut = { sent: 0, skipped: 0, failed: 0, unknown: 0, errors: 0 }
  const admin = createAdminClient()

  const done = async (c: Claimed, status: 'sent' | 'failed' | 'skipped' | 'unknown', extra: { parts?: number; logId?: string | null; skip?: SkipReason; error?: string | null }) => {
    const { error } = await admin.rpc('text_campaign_recipient_done', {
      p_recipient: c.recipient_id,
      p_status: status,
      p_parts: (extra.parts ?? null) as unknown as number,
      p_message_log_id: (extra.logId ?? null) as unknown as string,
      p_skip_reason: (extra.skip ?? null) as unknown as string,
      p_error: (extra.error ? extra.error.slice(0, 300) : null) as unknown as string,
    })
    if (error) {
      // The row stays 'sending'; the next claim marks it 'unknown' (never sent again, not charged).
      console.error('[campaigns] done', c.recipient_id, error.message)
      out.errors++
      return
    }
    out[status]++
  }

  const [{ data: tenant }, { data: setup }, ok] = await Promise.all([
    admin.from('tenants').select('name, dba').eq('id', tenantId).maybeSingle(),
    admin.from('texting_setups').select('marketing_service_sid').eq('tenant_id', tenantId).maybeSingle(),
    admin.rpc('text_campaign_registration_ok', { p_tenant: tenantId }),
  ])
  const storeName = tenant?.dba?.trim() || tenant?.name || ''
  const service = setup?.marketing_service_sid ?? null
  if (!tenant || !service || ok.error || ok.data !== true) {
    // Claimed, but the store can no longer send: nothing goes, nothing is charged.
    for (const c of list) await done(c, 'failed', { error: 'The store\'s marketing texting registration is not ready.' })
    return out
  }

  const ids = [...new Set(list.map((c) => c.customer_id))]
  const [{ data: customers, error: cErr }, { data: prefs, error: pErr }] = await Promise.all([
    admin
      .from('customers')
      .select('id, phone, email, language, text_consent, marketing_opt_in, is_banned, comm_preference, deleted_at, merged_into_id')
      .eq('tenant_id', tenantId)
      .in('id', ids),
    admin.from('customer_preferences').select('customer_id, no_followups').eq('tenant_id', tenantId).in('customer_id', ids),
  ])
  if (cErr || pErr) {
    // A failed read is never "may send" (rule 53): hand the texts back as failed, not charged.
    for (const c of list) await done(c, 'failed', { error: 'Customer records could not be read.' })
    return out
  }
  const byId = new Map((customers ?? []).map((c) => [c.id, c]))
  const noFollow = new Set((prefs ?? []).filter((p) => p.no_followups).map((p) => p.customer_id))

  for (let i = 0; i < list.length; i++) {
    const c = list[i]
    const row = byId.get(c.customer_id)
    const verdict = sendVerdict(
      { phone: c.phone },
      row
        ? {
            id: row.id,
            phone: row.phone,
            language: row.language,
            noFollowups: noFollow.has(row.id),
            isBanned: row.is_banned,
            commPreference: row.comm_preference,
            marketingOptIn: row.marketing_opt_in,
            textConsent: row.text_consent,
            hasPhone: !!row.phone,
            hasEmail: !!row.email,
            deleted: !!row.deleted_at || !!row.merged_into_id,
          }
        : null,
    )
    if (!verdict.ok) {
      await done(c, 'skipped', { skip: verdict.reason })
      continue
    }

    const parts = smsParts(campaignText(c.body, c.language, storeName)).parts
    const res = await dispatchCampaignText({
      tenantId,
      campaignId: c.campaign_id,
      customerId: c.customer_id,
      to: c.phone,
      words: campaignWords(c.body, storeName),
      language: c.language,
      messagingServiceSid: service,
    })
    if (res.ok) await done(c, 'sent', { parts, logId: res.messageLogId })
    else if (res.reason === 'opted_out') await done(c, 'skipped', { skip: 'opted_out', logId: res.messageLogId })
    else if (res.reason === 'unknown') await done(c, 'unknown', { parts, logId: res.messageLogId, error: 'No answer from Twilio: it may have gone out.' })
    else await done(c, 'failed', { logId: res.messageLogId, error: res.error })

    if (i < list.length - 1) await sleep(GAP_MS)
  }
  return out
}
