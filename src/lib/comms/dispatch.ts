/**
 * High-level message dispatcher.
 *
 * Resolves customer language + comm preference, looks up the correct
 * tenant-editable template (kind, language, channel), renders it, and
 * routes to the right provider helper. Inserts to message_log are
 * performed by the provider helpers themselves — dispatch.ts is the
 * thin business-logic layer above them.
 *
 * Channel selection: `chooseChannel()` (./channel) — comm_preference, the
 * destination on file, and TEXT CONSENT (patches/0142): no SMS / WhatsApp
 * to a customer whose text_consent is not 'yes' (email instead when on
 * file). Then WhatsApp (rule 80, `tryWhatsapp`): only through the store's
 * connected Kapso number with a template Meta approved; otherwise — or when
 * WhatsApp refuses — the same message goes as a text. A refusal writes NO
 * message_log row.
 *
 * `automatic` is REQUIRED: an automatic message (cron, status change) is
 * not sent while the transaction it is about has an open hold
 * (auto_message_holds, ./holds) — reason 'held', no log row. A clerk's
 * send (automatic: false) ignores the hold.
 *
 * `typed` is a message a person wrote (Sales CRM, kind 'clienteling_message'
 * only): no template is looked up and the words go out as written — after
 * the same customer, channel and consent checks as every other message. A
 * typed TEXT always gets the STOP footer, whatever its words say.
 *
 * `uncertain: true` on a 'provider_failed' answer = the request went to the
 * text / email service and no answer was read (a timeout): the message may
 * be with the customer. Never tell a person "not sent" for it.
 *
 * 'not_configured' (+ the channel) = the store has not set that channel up
 * (Settings → Communications; the senders' missing_creds / missing_from):
 * nothing went to any service. Screens say "not set up" — `dispatchErrorCode`
 * (./set-up) — never "the service refused it".
 *
 * A send Twilio refuses because the number replied STOP (21610) records the
 * customer's 'no' (source stop_reply).
 *
 * Always-bilingual rule: customer.language picks template language; if
 * the matching language template doesn't exist, fall back to English.
 */

import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { sendSms } from '@/lib/twilio/sms'
import { withBilingualComplianceFooter } from '@/lib/twilio/compliance'
import { sendEmail } from '@/lib/email/send'
import { phoneKey } from '@/lib/inbox/text-inbox'
import { usableTemplate, whatsappConnected } from '@/lib/whatsapp/connection-server'
import { sendWhatsappNotice, whatsappUnreachable } from '@/lib/whatsapp/send-server'
import { goesOnWhatsapp, whatsappAddress } from '@/lib/whatsapp/rules'
import { WHATSAPP_NOTICES, noticeParams, renderNotice, type NoticeLang } from '@/lib/whatsapp/templates'
import type { EmailAttachment } from '@/lib/email/resend-payload'
import { escapeHtml, renderTemplate, renderEmailTemplate, textToSimpleHtml, type RenderVars } from './render'
import { chooseChannel } from './channel'
import { isNotConfigured } from './set-up'
import { holdTargetOf, importedLoanHeld, loadOpenHold } from './holds'
import type {
  CommPreference,
  Language,
  MessageChannel,
  MessageKind,
  MessageTemplateRow,
  TextConsent,
} from '@/types/database-aliases'

export type DispatchResult =
  | {
      ok: true
      messageLogId: string
      providerId: string
      channel: MessageChannel
    }
  | {
      ok: false
      reason:
        | 'customer_not_found'
        | 'no_destination'
        | 'opted_out_preference'
        | 'no_text_consent'
        | 'held'
        | 'template_missing'
        | 'template_disabled'
        | 'provider_failed'
        | 'tenant_not_found'
      error: string | null
      messageLogId: string | null
      /** With 'provider_failed' only: the request went and no answer was read — it may have been delivered. */
      uncertain?: boolean
    }
  | {
      ok: false
      /**
       * The store has not set this channel up (Settings → Communications):
       * nothing went to any service. message_log keeps the row, 'failed'.
       * Never `uncertain`. Screens say "not set up", never "refused".
       */
      reason: 'not_configured'
      channel: MessageChannel
      error: string | null
      messageLogId: string | null
    }

export type DispatchArgs = {
  tenantId: string
  customerId: string
  kind: MessageKind
  /** true = a cron / status change sent it (an open hold on the related
   *  transaction stops it); false = a person pressed Send. */
  automatic: boolean
  vars?: RenderVars
  /** Values worded per language ("1 month" / "1 mes"), merged over `vars`
   *  once the template's language is known. */
  varsByLanguage?: Partial<Record<Language, RenderVars>>
  /** Override the customer's preferred channel for this send (test, manual). */
  channelOverride?: MessageChannel
  /** Override destination address (test sends from the Settings UI). */
  toOverride?: string
  related?: {
    loanId?: string | null
    repairTicketId?: string | null
    layawayId?: string | null
  }
  /**
   * A message a PERSON typed (Sales CRM), for kind 'clienteling_message'
   * ONLY: sent as written — no template, no variables. Every check above the
   * template (the customer, the channel, text consent) still applies.
   */
  typed?: { subject: string | null; body: string }
  /**
   * EMAIL ONLY: a block the program adds under the template's words, in the
   * template's language, and files sent with it (an inline image's
   * `<img src="cid:…">` lives in the block). Never on SMS / WhatsApp. The
   * pickup QR of a ready online order (src/lib/store/pickup-code.ts) — the
   * block is code, so a shop that edited its template still gets it.
   */
  emailExtra?: {
    byLanguage: Record<Language, { html: string; text: string }>
    attachments?: readonly EmailAttachment[]
  }
  /**
   * Never on WhatsApp — the fallback of a WhatsApp message WhatsApp reported
   * failed (`sendWhatsappFallback`): it goes as a text on the same number.
   */
  noWhatsapp?: boolean
}

/**
 * What a WhatsApp message keeps to be sent another way if WhatsApp later
 * reports it failed (whatsapp_sends.fallback): dispatchMessage's own
 * arguments, minus the email block (its files are not kept).
 */
export type WhatsappFallback = Pick<
  DispatchArgs,
  'customerId' | 'kind' | 'automatic' | 'vars' | 'varsByLanguage' | 'related'
>

/**
 * Step 5 of dispatchMessage: send on WhatsApp when the store's number is
 * connected and this kind has a template Meta approved (rule 80). Answers the
 * dispatch result, or null = send it as a text instead (not connected, not
 * this customer's channel, no approved template, a number WhatsApp could not
 * reach lately, or a send WhatsApp refused).
 */
async function tryWhatsapp(
  args: DispatchArgs,
  channel: MessageChannel,
  to: string,
  language: Language,
  baseVars: RenderVars,
): Promise<DispatchResult | null> {
  const spec = WHATSAPP_NOTICES[args.kind]
  if (!spec) return null
  const conn = await whatsappConnected(args.tenantId)
  if (!conn || !goesOnWhatsapp({ channel, connected: true, whatsappFirst: conn.whatsappFirst })) return null
  const address = whatsappAddress(to)
  const key = phoneKey(to)
  if (!address || !key || (await whatsappUnreachable(args.tenantId, key))) return null

  const wanted: NoticeLang = language === 'es' ? 'es' : 'en'
  let lang: NoticeLang = wanted
  let template = await usableTemplate(conn, spec, wanted)
  if (!template && wanted !== 'en') {
    lang = 'en'
    template = await usableTemplate(conn, spec, 'en')
  }
  if (!template) return null

  const params = noticeParams(spec, { ...baseVars, ...(args.varsByLanguage?.[lang] ?? {}) })
  const fallback: WhatsappFallback = {
    customerId: args.customerId,
    kind: args.kind,
    automatic: args.automatic,
    vars: args.vars,
    varsByLanguage: args.varsByLanguage,
    related: args.related,
  }
  const res = await sendWhatsappNotice({
    conn,
    to: address,
    template,
    params,
    body: renderNotice(spec, lang, params),
    kind: args.kind,
    customerId: args.customerId,
    related: args.related,
    fallback: args.toOverride ? null : (fallback as Record<string, unknown>),
  })
  if (res.ok) return { ok: true, messageLogId: res.messageLogId, providerId: res.providerId, channel: 'whatsapp' }
  // It may have gone out: never send it a second time as a text.
  if (res.uncertain) {
    return { ok: false, reason: 'provider_failed', error: res.error, messageLogId: res.messageLogId, uncertain: true }
  }
  console.warn('[dispatch] WhatsApp refused, sending a text instead', args.kind, res.error)
  return null
}

/** The kinds sent as written (no template): see the check at the top of dispatchMessage. */
const WRITTEN_KINDS: ReadonlySet<MessageKind> = new Set<MessageKind>(['clienteling_message', 'ffl_buyer_link'])

export async function dispatchMessage(
  args: DispatchArgs,
): Promise<DispatchResult> {
  const admin = createAdminClient()

  // Words with no template belong to TWO kinds, and those kinds need them:
  // 'clienteling_message' (a person typed it, Sales CRM) and 'ffl_buyer_link'
  // (the SERVER wrote it: the firearm buyer check-in link, patches/0298 —
  // email only, the caller passes channelOverride 'email').
  if (WRITTEN_KINDS.has(args.kind) !== (args.typed !== undefined)) {
    return {
      ok: false,
      reason: 'template_missing',
      error: 'Written words are for clienteling_message / ffl_buyer_link, and those kinds need them',
      messageLogId: null,
    }
  }
  if (args.kind === 'ffl_buyer_link' && args.channelOverride !== 'email') {
    return { ok: false, reason: 'template_missing', error: 'ffl_buyer_link is an email', messageLogId: null }
  }

  // 0. Automatic messages stop while the transaction is on hold.
  if (args.automatic) {
    const target = holdTargetOf(args.related)
    if (target && (await loadOpenHold(args.tenantId, target))) {
      return { ok: false, reason: 'held', error: null, messageLogId: null }
    }
    // An imported pawn ticket while the old system is still the live book
    // (settings.hold_imported_loan_messages, patches/0182).
    if (target?.kind === 'loan' && (await importedLoanHeld(args.tenantId, target.id))) {
      return { ok: false, reason: 'held', error: null, messageLogId: null }
    }
  }

  // 1. Resolve customer (lang, comm preference, text consent, contact info).
  const { data: customer } = await admin
    .from('customers')
    .select('id, first_name, last_name, phone, email, language, comm_preference, text_consent')
    .eq('id', args.customerId)
    .eq('tenant_id', args.tenantId)
    .maybeSingle<{
      id: string
      first_name: string
      last_name: string
      phone: string | null
      email: string | null
      language: 'en' | 'es' | null
      comm_preference: CommPreference | null
      text_consent: TextConsent
    }>()

  if (!customer) {
    return { ok: false, reason: 'customer_not_found', error: null, messageLogId: null }
  }

  // 2. Resolve tenant (shop name for {{shop_name}} variable).
  const { data: tenant } = await admin
    .from('tenants')
    .select('name, dba')
    .eq('id', args.tenantId)
    .maybeSingle<{ name: string; dba: string | null }>()
  if (!tenant) {
    return { ok: false, reason: 'tenant_not_found', error: null, messageLogId: null }
  }

  // 3. Pick channel (preference, destination on file, text consent).
  const choice = chooseChannel({
    preference: customer.comm_preference,
    consent: customer.text_consent,
    hasPhone: !!customer.phone,
    hasEmail: !!customer.email,
    channelOverride: args.channelOverride,
    toOverride: !!args.toOverride,
  })
  if (!choice.ok) {
    return {
      ok: false,
      reason: choice.reason,
      error:
        choice.reason === 'no_text_consent'
          ? 'Customer has not agreed to receive texts'
          : 'Customer comm_preference is none',
      messageLogId: null,
    }
  }
  let channel: MessageChannel = choice.channel

  // 4. Pick destination address.
  const to =
    args.toOverride ??
    (channel === 'email' ? customer.email : customer.phone) ??
    null
  if (!to) {
    return {
      ok: false,
      reason: 'no_destination',
      error: `Customer has no ${channel === 'email' ? 'email' : 'phone'} on file`,
      messageLogId: null,
    }
  }

  const language: Language = (customer.language ?? 'en') as Language

  // 5a. A message a person typed: sent as written. Never on WhatsApp (Twilio
  // delivers only approved templates there) — it goes as a text to the same
  // number, which the consent check above already allowed.
  if (args.typed) {
    const typedBody = args.typed.body.trim()
    if (typedBody === '') {
      return { ok: false, reason: 'template_missing', error: 'A typed message needs its words', messageLogId: null }
    }
    if (channel === 'email') {
      const res = await sendEmail({
        tenantId: args.tenantId,
        to,
        subject: (args.typed.subject ?? '').trim(),
        html: textToSimpleHtml(escapeHtml(typedBody)),
        text: typedBody,
        kind: args.kind,
        customerId: args.customerId,
      })
      return res.ok
        ? { ok: true, messageLogId: res.messageLogId, providerId: res.providerId, channel: 'email' }
        : providerFailed(res, 'email')
    }
    const res = await sendSms({
      tenantId: args.tenantId,
      to,
      body: typedBody,
      kind: args.kind,
      customerId: args.customerId,
      language: language === 'es' ? 'es' : 'en',
      // "reply stop" in a salesperson's own sentence is not the opt-out line.
      alwaysFooter: true,
    })
    if (!res.ok && res.reason === 'opted_out' && !args.toOverride) {
      await recordStopReply(args.tenantId, args.customerId)
    }
    return res.ok
      ? { ok: true, messageLogId: res.messageLogId, providerId: res.providerId, channel: 'sms' }
      : providerFailed(res, 'sms')
  }

  const baseVars: RenderVars = {
    shop_name: tenant.dba ?? tenant.name,
    customer_first_name: customer.first_name,
    customer_last_name: customer.last_name,
    ...(args.vars ?? {}),
  }

  // 5. WhatsApp (rule 80): the store's connected number, an APPROVED template
  // of this kind, a number WhatsApp can reach. Anything short of that — or a
  // send WhatsApp refused — goes as a text on the same number (below).
  // A Settings test to a typed number tests the channel it names: WhatsApp only when it names WhatsApp.
  const skipWhatsapp = args.noWhatsapp === true || (!!args.toOverride && args.channelOverride !== 'whatsapp')
  if (channel !== 'email' && !skipWhatsapp) {
    const wa = await tryWhatsapp(args, channel, to, language, baseVars)
    if (wa) return wa
    channel = 'sms'
  }

  // 6. Pick template (preferred lang then fallback to en).
  const template = await loadTemplate(args.tenantId, args.kind, language, channel)
  if (!template) {
    return {
      ok: false,
      reason: 'template_missing',
      error: `No ${channel} template for ${args.kind} in ${language} (and no en fallback)`,
      messageLogId: null,
    }
  }
  if (!template.is_enabled) {
    return {
      ok: false,
      reason: 'template_disabled',
      error: null,
      messageLogId: null,
    }
  }

  // 7. Build vars (template-supplied + system-supplied).
  const vars: RenderVars = {
    ...baseVars,
    ...(args.varsByLanguage?.[template.language === 'es' ? 'es' : 'en'] ?? {}),
  }

  // 8. Render + dispatch.
  if (channel === 'sms') {
    const body = renderTemplate(template.body, vars)
    const res = await sendSms({
      tenantId: args.tenantId,
      to,
      body,
      kind: args.kind,
      customerId: args.customerId,
      relatedLoanId: args.related?.loanId ?? null,
      relatedRepairTicketId: args.related?.repairTicketId ?? null,
      relatedLayawayId: args.related?.layawayId ?? null,
      // The template actually used (may be the en fallback) sets the footer.
      language: template.language === 'es' ? 'es' : 'en',
    })
    if (!res.ok && res.reason === 'opted_out' && !args.toOverride) {
      await recordStopReply(args.tenantId, args.customerId)
    }
    return res.ok
      ? { ok: true, messageLogId: res.messageLogId, providerId: res.providerId, channel: 'sms' }
      : providerFailed(res, 'sms')
  }

  // email
  const rendered = renderEmailTemplate({
    subject: template.subject,
    body: template.body,
    vars,
  })
  const extra = args.emailExtra?.byLanguage[template.language === 'es' ? 'es' : 'en'] ?? null
  const res = await sendEmail({
    tenantId: args.tenantId,
    to,
    subject: rendered.subject,
    html: extra ? `${rendered.html}${extra.html}` : rendered.html,
    text: extra ? `${rendered.text.trimEnd()}\n\n${extra.text}` : rendered.text,
    ...(args.emailExtra?.attachments?.length ? { attachments: args.emailExtra.attachments } : {}),
    language: template.language === 'es' ? 'es' : 'en',
    kind: args.kind,
    customerId: args.customerId,
    relatedLoanId: args.related?.loanId ?? null,
    relatedRepairTicketId: args.related?.repairTicketId ?? null,
    relatedLayawayId: args.related?.layawayId ?? null,
  })
  return res.ok
    ? { ok: true, messageLogId: res.messageLogId, providerId: res.providerId, channel: 'email' }
    : providerFailed(res, 'email')
}

/**
 * A sender's failure as dispatch answers it. A store without that channel set
 * up (`missing_creds` / `missing_from`) is 'not_configured' with the channel:
 * nothing was sent. Otherwise 'provider_failed'; `uncertain` is carried
 * through: the request went and no answer was read, so the message may be
 * with the customer.
 */
function providerFailed(
  res: { reason: string; error: string | null; messageLogId: string | null; uncertain?: boolean },
  channel: MessageChannel,
): DispatchResult {
  if (isNotConfigured(res.reason)) {
    return { ok: false, reason: 'not_configured', channel, error: res.error, messageLogId: res.messageLogId }
  }
  return {
    ok: false,
    reason: 'provider_failed',
    error: res.error,
    messageLogId: res.messageLogId,
    ...(res.uncertain ? { uncertain: true } : {}),
  }
}

export type LiveTextResult =
  | { ok: true; messageLogId: string }
  | { ok: false; reason: 'no_consent' | 'opted_out' | 'not_configured' | 'provider_failed'; error: string | null }

/**
 * Text a live hold's pay link (patches/0199) — the ONLY way Sol Jewelry Suite texts
 * someone who is not a customer. A live buyer has no customer record (and
 * so no text_consent, rule 39) until they pay; this sends only to the number
 * a `live_text_consents` row of THIS order recorded the buyer asked for.
 * The body is the pay-link message built by the server
 * (livePayLinkMessage), in English and Spanish, with both STOP footers.
 * SMS only: WhatsApp through Twilio needs an approved template — WhatsApp
 * stays on the device link.
 */
export async function dispatchLiveOrderText(args: {
  tenantId: string
  orderId: string
  consentId: string
  body: string
}): Promise<LiveTextResult> {
  const admin = createAdminClient()
  const { data: consent } = await admin
    .from('live_text_consents')
    .select('id, phone_digits')
    .eq('id', args.consentId)
    .eq('tenant_id', args.tenantId)
    .eq('online_order_id', args.orderId)
    .maybeSingle()
  if (!consent) return { ok: false, reason: 'no_consent', error: null }

  const res = await sendSms({
    tenantId: args.tenantId,
    to: `+${consent.phone_digits}`,
    body: withBilingualComplianceFooter(args.body),
    kind: 'live_pay_link',
    customerId: null,
    relatedOnlineOrderId: args.orderId,
  })
  if (res.ok) return { ok: true, messageLogId: res.messageLogId }
  const reason =
    res.reason === 'opted_out'
      ? 'opted_out'
      : isNotConfigured(res.reason)
        ? 'not_configured'
        : 'provider_failed'
  return { ok: false, reason, error: res.error }
}

export type InboxReplyResult =
  | { ok: true; messageLogId: string }
  | { ok: false; reason: 'opted_out' | 'not_configured' | 'provider_failed' | 'unknown'; error: string | null }

/**
 * A reply a person typed in the text inbox (two-way texting, patches/0296) —
 * like `dispatchLiveOrderText`, a narrow way out beside `dispatchMessage`:
 * the CALLER has already decided with `replyRule` (src/lib/inbox/text-inbox.ts)
 * that this number may be answered (a customer who said yes to texts, or a
 * number that texted the shop within the reply window) and whether the
 * opt-out footer goes on. Sent as written, kind 'inbox_reply', SMS only. A
 * send whose answer was never read is `unknown` (it may have gone out).
 */
export async function dispatchInboxReply(args: {
  tenantId: string
  to: string
  body: string
  customerId: string | null
  language: 'en' | 'es'
  footer: boolean
}): Promise<InboxReplyResult> {
  const res = await sendSms({
    tenantId: args.tenantId,
    to: args.to,
    body: args.body,
    kind: 'inbox_reply',
    customerId: args.customerId,
    language: args.language,
    alwaysFooter: args.footer,
    noFooter: !args.footer,
  })
  if (res.ok) return { ok: true, messageLogId: res.messageLogId }
  if (res.reason === 'opted_out') {
    if (args.customerId) await recordStopReply(args.tenantId, args.customerId)
    return { ok: false, reason: 'opted_out', error: res.error }
  }
  if (isNotConfigured(res.reason)) return { ok: false, reason: 'not_configured', error: res.error }
  if ('uncertain' in res && res.uncertain === true) return { ok: false, reason: 'unknown', error: res.error }
  return { ok: false, reason: 'provider_failed', error: res.error }
}

export type CampaignTextResult =
  | { ok: true; messageLogId: string }
  | { ok: false; reason: 'opted_out' | 'not_configured' | 'provider_failed' | 'unknown'; error: string | null; messageLogId: string | null }

/**
 * One text of a store's campaign (patches/0310, rule 83) — the fourth narrow
 * way out beside dispatchMessage. The CALLER (src/lib/campaigns/send-server.ts)
 * has already decided with sendVerdict → messageBlock('sms', …) that this
 * customer may get a MARKETING text on this number, and passes the store's
 * MARKETING Messaging Service (text_campaign_registration_ok). SMS only (never
 * WhatsApp: marketing there needs MARKETING templates), the STOP line ALWAYS,
 * kind 'campaign_text', message_log.related_campaign_id set. A send whose
 * answer was never read is `unknown` (it may have gone out).
 */
export async function dispatchCampaignText(args: {
  tenantId: string
  campaignId: string
  customerId: string
  to: string
  /** The words with the store's name (campaignWords); the STOP line is added here. */
  words: string
  language: 'en' | 'es'
  messagingServiceSid: string
}): Promise<CampaignTextResult> {
  const res = await sendSms({
    tenantId: args.tenantId,
    to: args.to,
    body: args.words,
    kind: 'campaign_text',
    customerId: args.customerId,
    language: args.language,
    alwaysFooter: true,
    messagingServiceSid: args.messagingServiceSid,
    relatedCampaignId: args.campaignId,
  })
  if (res.ok) return { ok: true, messageLogId: res.messageLogId }
  if (res.reason === 'opted_out') {
    await recordStopReply(args.tenantId, args.customerId)
    return { ok: false, reason: 'opted_out', error: res.error, messageLogId: res.messageLogId }
  }
  if (isNotConfigured(res.reason)) return { ok: false, reason: 'not_configured', error: res.error, messageLogId: res.messageLogId }
  if ('uncertain' in res && res.uncertain === true) return { ok: false, reason: 'unknown', error: res.error, messageLogId: res.messageLogId }
  return { ok: false, reason: 'provider_failed', error: res.error, messageLogId: res.messageLogId }
}

/** The number replied STOP (Twilio 21610) → the customer's answer is 'no'. */
async function recordStopReply(tenantId: string, customerId: string): Promise<void> {
  const admin = createAdminClient()
  const { error } = await admin.rpc('customer_text_consent_set', {
    p_tenant_id: tenantId,
    p_customer_id: customerId,
    p_consent: 'no',
    p_source: 'stop_reply',
    p_note: null as unknown as string,
    p_actor: null as unknown as string,
  })
  if (error) console.error('[dispatch] STOP reply not recorded', error.message)
}

/** Load a template with language fallback to 'en'. */
async function loadTemplate(
  tenantId: string,
  kind: MessageKind,
  language: Language,
  channel: MessageChannel,
): Promise<MessageTemplateRow | null> {
  const admin = createAdminClient()
  const fetchOne = async (lang: Language): Promise<MessageTemplateRow | null> => {
    const { data } = await admin
      .from('message_templates')
      .select(
        'id, tenant_id, kind, language, channel, subject, body, whatsapp_content_sid, is_enabled, created_at, updated_at, deleted_at, created_by, updated_by',
      )
      .eq('tenant_id', tenantId)
      .eq('kind', kind)
      .eq('language', lang)
      .eq('channel', channel)
      .is('deleted_at', null)
      .maybeSingle()
    return data ?? null
  }

  const exact = await fetchOne(language)
  if (exact) return exact
  if (language !== 'en') return fetchOne('en')
  return null
}
