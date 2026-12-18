/**
 * Twilio Programmable Messaging — SMS.
 *
 * Per-tenant credentials live in `settings` (account SID, From number,
 * optional Messaging Service SID); the auth token lives in the Vault
 * (`getTenantSecret`). The Twilio POST + double-state logging to
 * message_log live in ./core — this file is the SMS-flavored credential
 * resolver + form builder on top.
 *
 * SMS bodies get the TCPA opt-out footer ("Reply STOP to unsubscribe…")
 * appended via withComplianceFooter before send AND before logging, so the
 * stored body matches what the customer received.
 *
 * resolveTwilioCreds() is shared with whatsapp.ts (re-imported there).
 */

import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { readTenantSecret } from '@/lib/secrets/vault'
import { NOT_SET_UP_LOG_TEXT, credsFailure, setUpVerdict, smsCredsProblem } from '@/lib/comms/set-up'
import { runTwilioSend } from './core'
import { withComplianceFooter } from './compliance'
import type { MessageKind, SettingsCommsColumns } from '@/types/database-aliases'
import type { RunTwilioSendResult } from './core'

export type SendSmsResult = RunTwilioSendResult

export type SendSmsArgs = {
  tenantId: string
  to: string
  body: string
  kind: MessageKind
  customerId?: string | null
  relatedLoanId?: string | null
  relatedRepairTicketId?: string | null
  relatedLayawayId?: string | null
  /** The online / live order the message is about (patches/0199). */
  relatedOnlineOrderId?: string | null
  /** Customer language — picks the opt-out footer language. */
  language?: 'en' | 'es'
  /**
   * Words a PERSON typed (Sales CRM): the opt-out footer is added whatever
   * the words say. Default: a body that already carries a STOP instruction
   * (the shop's templates) is left alone.
   */
  alwaysFooter?: boolean
  /**
   * No opt-out footer at all: ONLY a typed reply in the text inbox to a
   * customer who already said yes to texts (dispatchInboxReply decides).
   */
  noFooter?: boolean
  /**
   * Send through THIS Messaging Service instead of the store's own: ONLY a
   * campaign text, through the store's MARKETING registration (patches/0310;
   * dispatchCampaignText checks it is verified and in the store's account).
   */
  messagingServiceSid?: string
  /** The text campaign the message belongs to (patches/0310). */
  relatedCampaignId?: string | null
}

export async function sendSms(args: SendSmsArgs): Promise<SendSmsResult> {
  const body = args.noFooter
    ? args.body
    : withComplianceFooter(args.body, args.language ?? 'en', { always: args.alwaysFooter === true })

  return runTwilioSend({
    channel: 'sms',
    log: {
      tenant_id: args.tenantId,
      customer_id: args.customerId ?? null,
      related_loan_id: args.relatedLoanId ?? null,
      related_repair_ticket_id: args.relatedRepairTicketId ?? null,
      related_layaway_id: args.relatedLayawayId ?? null,
      related_online_order_id: args.relatedOnlineOrderId ?? null,
      related_campaign_id: args.relatedCampaignId ?? null,
      kind: args.kind,
      to_address: args.to,
      body_rendered: body,
    },
    prepare: async () => {
      const { creds, readFailed } = await readTwilioCreds(args.tenantId)
      // The same test `textSetUp` answers screens with (src/lib/comms/set-up.ts).
      const problem = smsCredsProblem(creds)
      // A failed read is not "not set up" (rule 53): logged as a read failure.
      const failure = credsFailure(problem, readFailed, {
        missing_creds: NOT_SET_UP_LOG_TEXT.twilioCreds,
        missing_from: NOT_SET_UP_LOG_TEXT.twilioFrom,
      })
      if (failure?.reason === 'provider_error') {
        return { ok: false, reason: 'provider_error', error: failure.logText }
      }
      if (problem === 'missing_creds' || !creds.accountSid || !creds.authToken) {
        return {
          ok: false,
          reason: 'missing_creds',
          error: NOT_SET_UP_LOG_TEXT.twilioCreds,
        }
      }
      const from = creds.smsFrom
      const messagingServiceSid = args.messagingServiceSid ?? creds.messagingServiceSid
      if (problem === 'missing_from' || (!from && !messagingServiceSid)) {
        return {
          ok: false,
          reason: 'missing_from',
          error: NOT_SET_UP_LOG_TEXT.twilioFrom,
        }
      }

      const form = new URLSearchParams()
      form.set('To', args.to)
      form.set('Body', body)
      if (messagingServiceSid) {
        form.set('MessagingServiceSid', messagingServiceSid)
      } else if (from) {
        form.set('From', from)
      }

      return { ok: true, accountSid: creds.accountSid, authToken: creds.authToken, form }
    },
  })
}

/** Resolve per-tenant Twilio creds. Auth token comes from the Vault. */
type TwilioCreds = {
  accountSid: string | null
  authToken: string | null
  smsFrom: string | null
  messagingServiceSid: string | null
}

export async function resolveTwilioCreds(tenantId: string): Promise<TwilioCreds> {
  return (await readTwilioCreds(tenantId)).creds
}

/** The store's Twilio login, and whether any part of it could not be read. */
async function readTwilioCreds(tenantId: string): Promise<{ creds: TwilioCreds; readFailed: boolean }> {
  const admin = createAdminClient()
  const [{ data, error }, secret] = await Promise.all([
    admin
      .from('settings')
      .select(
        'twilio_account_sid, twilio_phone_number, twilio_messaging_service_sid, twilio_sms_from',
      )
      .eq('tenant_id', tenantId)
      .maybeSingle<SettingsCommsColumns>(),
    readTenantSecret(tenantId, 'twilio_auth_token'),
  ])
  if (error) console.error('[twilio.sms] settings not read', error.message)

  const row = data ?? null
  return {
    creds: {
      accountSid: row?.twilio_account_sid ?? null,
      authToken: secret.ok ? secret.value : null,
      smsFrom: row?.twilio_sms_from ?? row?.twilio_phone_number ?? null,
      messagingServiceSid: row?.twilio_messaging_service_sid ?? null,
    },
    readFailed: !!error || !secret.ok,
  }
}

/**
 * Is texting set up for this store? true / false, or null when it could not
 * be read (a screen then leaves Text usable; the send says whether it is set
 * up). The SAME test as sendSms's.
 */
export async function textSetUp(tenantId: string): Promise<boolean | null> {
  const { creds, readFailed } = await readTwilioCreds(tenantId)
  return setUpVerdict(smsCredsProblem(creds), readFailed)
}
