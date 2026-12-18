import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { readTenantSecret } from '@/lib/secrets/vault'
import { inboundWebhookUrl } from '@/lib/twilio/inbound-config'
import { TEXT_BODY_MAX, optOutOf, phoneKey, validTwilioSignature } from '@/lib/inbox/text-inbox'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * POST /api/twilio/inbound/<tenant id> — Twilio delivers a text someone sent
 * to the shop's number (two-way texting, patches/0296).
 *
 * Trust: the shop is the one in the URL, and the request must be signed with
 * THAT shop's Twilio auth token (X-Twilio-Signature over the exact address
 * Sol registered + the form fields) and carry its AccountSid. Anything else
 * is 403 and writes nothing. The same message delivered twice writes one row
 * (UNIQUE tenant + MessageSid).
 *
 * STOP (and Twilio's other opt-out words) records "no" on every customer of
 * the shop with that phone (customer_text_consent_set, source stop_reply —
 * the same writer as a refused send). Sol never answers by itself: the reply
 * is an empty TwiML document, so Twilio sends nothing back.
 *
 * The store's MARKETING number (text campaigns, patches/0310) sends its
 * incoming texts here too: with two-way texting OFF, a text to that number is
 * not kept, but a STOP is still recorded — the same signature and account
 * checks first.
 */

const EMPTY_TWIML = '<?xml version="1.0" encoding="UTF-8"?><Response></Response>'
const twiml = () => new NextResponse(EMPTY_TWIML, { status: 200, headers: { 'Content-Type': 'text/xml; charset=utf-8' } })
const refuse = (status: number) => new NextResponse('', { status })

export async function POST(req: NextRequest, props: { params: Promise<{ tenantId: string }> }) {
  const { tenantId } = await props.params
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tenantId)) return refuse(404)
  const url = inboundWebhookUrl(tenantId)
  if (!url) return refuse(503)

  let params: Array<[string, string]>
  try {
    const form = await req.formData()
    params = [...form.entries()].flatMap(([k, v]) => (typeof v === 'string' ? [[k, v] as [string, string]] : []))
  } catch {
    return refuse(400)
  }
  const get = (k: string) => params.find(([name]) => name === k)?.[1] ?? ''

  const admin = createAdminClient()
  const [{ data: settings, error }, { data: tenant }, token, { data: setup, error: setupErr }] = await Promise.all([
    admin.from('settings').select('text_inbox_enabled, twilio_account_sid').eq('tenant_id', tenantId).maybeSingle(),
    admin.from('tenants').select('is_active, deleted_at').eq('id', tenantId).maybeSingle(),
    readTenantSecret(tenantId, 'twilio_auth_token'),
    admin.from('texting_setups').select('marketing_number').eq('tenant_id', tenantId).maybeSingle(),
  ])
  // A read that failed is not "wrong signature": Twilio retries a 5xx.
  if (error || setupErr || !token.ok) return refuse(503)
  const inboxOn = settings?.text_inbox_enabled === true
  const toMarketing = !!setup?.marketing_number && get('To').trim() === setup.marketing_number
  if ((!inboxOn && !toMarketing) || !tenant?.is_active || tenant.deleted_at || !token.value) return refuse(403)
  if (!validTwilioSignature(token.value, url, params, req.headers.get('x-twilio-signature'))) return refuse(403)
  if (!settings?.twilio_account_sid || get('AccountSid') !== settings.twilio_account_sid) return refuse(403)

  const sid = get('MessageSid') || get('SmsSid')
  const from = get('From').trim()
  const key = phoneKey(from)
  // A short code or a sender with no number has no conversation to answer: accepted, not kept.
  if (!key || !/^[A-Za-z0-9]{10,64}$/.test(sid)) return twiml()

  const body = get('Body').slice(0, TEXT_BODY_MAX)
  const optWord = optOutOf(body, get('OptOutType'))
  const media = Math.max(0, Math.min(20, Number.parseInt(get('NumMedia') || '0', 10) || 0))

  const { data: matches, error: matchErr } = await admin.rpc('text_inbox_customers', { p_tenant: tenantId, p_keys: [key] })
  if (matchErr) console.error('[twilio.inbound] customer match', matchErr.message)
  const customers = matches ?? []

  // Inbox off (a text to the marketing number): only a STOP matters.
  const { error: insErr } = !inboxOn ? { error: null } : await admin.from('text_inbox_messages').upsert(
    {
      tenant_id: tenantId,
      phone_key: key,
      from_number: from.slice(0, 40),
      to_number: (get('To').trim() || 'unknown').slice(0, 40),
      body,
      media_count: media,
      twilio_sid: sid,
      customer_id: customers.length === 1 ? customers[0].customer_id : null,
      opt_word: optWord,
    },
    { onConflict: 'tenant_id,twilio_sid', ignoreDuplicates: true },
  )
  if (insErr) {
    console.error('[twilio.inbound] insert', tenantId, insErr.message)
    return refuse(500) // Twilio retries
  }

  if (optWord === 'STOP') {
    for (const c of customers) {
      if (c.text_consent === 'no') continue
      const { error: cErr } = await admin.rpc('customer_text_consent_set', {
        p_tenant_id: tenantId,
        p_customer_id: c.customer_id,
        p_consent: 'no',
        p_source: 'stop_reply',
        p_note: null as unknown as string,
        p_actor: null as unknown as string,
      })
      if (cErr) console.error('[twilio.inbound] STOP not recorded', c.customer_id, cErr.message)
    }
  }
  return twiml()
}
