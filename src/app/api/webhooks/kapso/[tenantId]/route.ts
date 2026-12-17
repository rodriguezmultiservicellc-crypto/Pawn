import { after, NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { readTenantSecret } from '@/lib/secrets/vault'
import { KAPSO_SECRET_KIND, loadWhatsappConnection } from '@/lib/whatsapp/connection-server'
import { sendWhatsappFallback } from '@/lib/whatsapp/fallback-server'
import { validKapsoSignature } from '@/lib/whatsapp/rules'
import { TEXT_BODY_MAX, optOutOf, phoneKey } from '@/lib/inbox/text-inbox'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * POST /api/webhooks/kapso/<tenant id> — Kapso tells Sol what happened on the
 * store's WhatsApp number (rule 80, patches/0302). One address per store,
 * registered by Sol on the store's own number with a secret only Sol holds
 * (Vault kapso_webhook_secret). The signature (X-Webhook-Signature) is a hex
 * HMAC-SHA256 of the RAW body with that secret: anything else is 401 and
 * writes nothing. Events (X-Webhook-Event):
 *   whatsapp.message.received   the customer wrote → the Text inbox (rule 77),
 *                               channel 'whatsapp'; STOP records "no" like a
 *                               text STOP
 *   whatsapp.message.delivered  status on Sol's send + its message_log row
 *   whatsapp.message.failed     status + error; the message is then sent
 *                               another way ONCE (fallback_sent_at claimed by
 *                               one conditional update)
 * Every delivery is idempotent on Meta's message id. A database error answers
 * 500 so Kapso retries; nothing else does.
 */

type KapsoMessage = {
  id?: string
  from?: string
  to?: string
  type?: string
  text?: { body?: string }
  kapso?: {
    content?: string
    statuses?: { status?: string; errors?: { code?: number; title?: string; message?: string }[] }[]
  }
}
type KapsoPayload = { message?: KapsoMessage; conversation?: { phone_number?: string } }
type Admin = ReturnType<typeof createAdminClient>

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(req: NextRequest, props: { params: Promise<{ tenantId: string }> }) {
  const { tenantId } = await props.params
  if (!UUID.test(tenantId)) return NextResponse.json({ error: 'not found' }, { status: 404 })
  const raw = await req.text()

  const secret = await readTenantSecret(tenantId, KAPSO_SECRET_KIND)
  if (!secret.ok) return NextResponse.json({ error: 'retry' }, { status: 503 })
  if (!secret.value) return NextResponse.json({ error: 'not found' }, { status: 404 })
  if (!validKapsoSignature(raw, req.headers.get('x-webhook-signature'), secret.value)) {
    return NextResponse.json({ error: 'invalid signature' }, { status: 401 })
  }

  const admin = createAdminClient()
  let conn
  try {
    conn = await loadWhatsappConnection(tenantId, admin)
  } catch {
    return NextResponse.json({ error: 'retry' }, { status: 503 })
  }
  // Disconnected: Sol no longer reads this number.
  if (conn?.status !== 'connected') return NextResponse.json({ ok: true })

  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    return NextResponse.json({ ok: true })
  }
  const event = req.headers.get('x-webhook-event') ?? ''
  const batch = req.headers.get('x-webhook-batch') === 'true' || (body as { batch?: boolean })?.batch === true
  const payloads = batch ? ((body as { data?: KapsoPayload[] }).data ?? []) : [body as KapsoPayload]

  for (const p of payloads) {
    try {
      if (event === 'whatsapp.message.received') await onReceived(admin, tenantId, conn.displayPhoneNumber, p)
      else if (event === 'whatsapp.message.delivered') await onDelivered(admin, tenantId, p)
      else if (event === 'whatsapp.message.failed') await onFailed(admin, tenantId, p)
    } catch (e) {
      console.error('[kapso.webhook]', event, e instanceof Error ? e.message : e)
      return NextResponse.json({ error: 'retry' }, { status: 500 })
    }
  }
  return NextResponse.json({ ok: true })
}

async function onReceived(admin: Admin, tenantId: string, storeNumber: string | null, p: KapsoPayload) {
  const m = p.message
  const fromDigits = (m?.from ?? p.conversation?.phone_number ?? '').replace(/\D/g, '')
  const key = phoneKey(fromDigits)
  if (!m?.id || !key) return
  const text = (m.kapso?.content ?? m.text?.body ?? (m.type ? `[${m.type}]` : '')).slice(0, TEXT_BODY_MAX)
  const optWord = optOutOf(text)

  const { data: matches, error: matchErr } = await admin.rpc('text_inbox_customers', { p_tenant: tenantId, p_keys: [key] })
  if (matchErr) console.error('[kapso.webhook] customer match', matchErr.message)
  const customers = matches ?? []

  const { error } = await admin.from('text_inbox_messages').upsert(
    {
      tenant_id: tenantId,
      channel: 'whatsapp',
      wamid: m.id.slice(0, 300),
      twilio_sid: null,
      phone_key: key,
      from_number: `+${fromDigits}`.slice(0, 40),
      to_number: (storeNumber || 'whatsapp').slice(0, 40),
      body: text,
      media_count: m.type && m.type !== 'text' ? 1 : 0,
      customer_id: customers.length === 1 ? customers[0].customer_id : null,
      opt_word: optWord,
    },
    { onConflict: 'tenant_id,wamid', ignoreDuplicates: true },
  )
  if (error) throw new Error(`inbox insert: ${error.message}`)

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
      if (cErr) console.error('[kapso.webhook] STOP not recorded', c.customer_id, cErr.message)
    }
  }
}

async function onDelivered(admin: Admin, tenantId: string, p: KapsoPayload) {
  const wamid = p.message?.id
  if (!wamid) return
  const now = new Date().toISOString()
  const { data, error } = await admin
    .from('whatsapp_sends')
    .update({ status: 'delivered', updated_at: now })
    .eq('tenant_id', tenantId)
    .eq('wamid', wamid)
    .neq('status', 'failed')
    .select('message_log_id')
  if (error) throw new Error(`delivered: ${error.message}`)
  const logId = data?.[0]?.message_log_id
  if (logId) {
    const { error: lErr } = await admin
      .from('message_log')
      .update({ status: 'delivered', delivered_at: now })
      .eq('id', logId)
      .eq('tenant_id', tenantId)
      .neq('status', 'failed')
    if (lErr) throw new Error(`delivered log: ${lErr.message}`)
  }
}

async function onFailed(admin: Admin, tenantId: string, p: KapsoPayload) {
  const m = p.message
  if (!m?.id) return
  const err = [...(m.kapso?.statuses ?? [])].reverse().find((s) => s.errors?.length)?.errors?.[0]
  const errorText = [err?.title, err?.message].filter(Boolean).join(' — ').slice(0, 1000) || null
  const now = new Date().toISOString()
  const { data, error } = await admin
    .from('whatsapp_sends')
    .update({ status: 'failed', error_code: err?.code ?? null, error_text: errorText, updated_at: now })
    .eq('tenant_id', tenantId)
    .eq('wamid', m.id)
    .select('message_log_id')
  if (error) throw new Error(`failed: ${error.message}`)
  const logId = data?.[0]?.message_log_id
  if (logId) {
    const { error: lErr } = await admin
      .from('message_log')
      .update({ status: 'failed', error_text: errorText ?? 'WhatsApp could not deliver it' })
      .eq('id', logId)
      .eq('tenant_id', tenantId)
    if (lErr) throw new Error(`failed log: ${lErr.message}`)
  }

  // The fallback, once: only the delivery that stamps fallback_sent_at sends it.
  const { data: claimed, error: cErr } = await admin
    .from('whatsapp_sends')
    .update({ fallback_sent_at: now })
    .eq('tenant_id', tenantId)
    .eq('wamid', m.id)
    .is('fallback_sent_at', null)
    .not('fallback', 'is', null)
    .select('fallback')
  if (cErr) throw new Error(`fallback claim: ${cErr.message}`)
  const fallback = claimed?.[0]?.fallback
  if (!fallback) return
  // After the answer: Kapso should not wait on (or retry because of) the text.
  after(async () => {
    const res = await sendWhatsappFallback(tenantId, fallback)
    if (res && !res.ok) console.error('[kapso.webhook] fallback not sent', res.reason, res.error)
  })
}
