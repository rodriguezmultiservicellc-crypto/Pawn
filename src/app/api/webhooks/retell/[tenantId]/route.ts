/**
 * Retell AI webhook — AI phone answering (patches/0317; Eddy, 2026-12-18).
 * Each store's Retell agent has THIS URL (with the store's id) as its webhook.
 *
 * Two locks:
 *   1. X-Retell-Signature (verifyRetellSignature): the key of RMS's Retell
 *      account with the webhook badge, Vercel RETELL_WEBHOOK_KEY (else
 *      RETELL_API_KEY). Not set / wrong = 401, logged with the reason.
 *   2. The call's agent must be the store's own `tenants.retell_agent_id`,
 *      with voice answering on (recordRetellCall) — another store's agent
 *      sent to this address is dropped, never written to this store.
 *
 * call_ended writes the call; call_analyzed (seconds later) fills in the
 * transcript, summary and message — the same row (phone_call_record). A
 * processing error answers 200 (logged) so Retell does not hammer us; only
 * the signature answers 401.
 */

import { NextRequest, NextResponse } from 'next/server'
import { parseRetellEvent, verifyRetellSignature } from '@/lib/voice/retell'
import { recordRetellCall, retellWebhookKey } from '@/lib/voice/calls-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(req: NextRequest, { params }: { params: Promise<{ tenantId: string }> }) {
  const { tenantId } = await params
  const key = retellWebhookKey()
  const raw = await req.text()
  const sig = req.headers.get('x-retell-signature') ?? ''
  if (!UUID.test(tenantId) || !key || !verifyRetellSignature(raw, key, sig, Date.now())) {
    // Why, never the key or the body: no key / no header / a signature that does not match.
    console.warn('[retell] refused', !UUID.test(tenantId) ? 'bad_path' : !key ? 'no_key' : !sig ? 'no_signature' : 'signature_mismatch')
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  try {
    const call = parseRetellEvent(JSON.parse(raw), new Date().toISOString())
    if (!call) return NextResponse.json({ ok: true })
    const r = await recordRetellCall(tenantId, call)
    if (r === 'not_this_store') console.warn('[retell] agent not this store’s — dropped', tenantId)
    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error('[retell] processing', e instanceof Error ? e.message : e)
    return NextResponse.json({ ok: true })
  }
}
