/**
 * RingCentral webhook — the store's call log (patches/0324, rule 85). Each
 * store's call-logging subscription (Settings → Phone system) points HERE,
 * with the store's id in the path.
 *
 *  1. Subscription handshake: RingCentral POSTs a Validation-Token header
 *     and wants it back in the answer's headers. Answered before anything.
 *  2. Every notification carries the Verification-Token Sol gave it (Vault
 *     ringcentral_webhook_token, made when logging was turned on); no match =
 *     401, nothing written.
 *  3. A telephony event → parseRcNotification → phone_call_rc_event (the ONE
 *     writer; it does nothing while the store has the phone system off).
 *
 * After the token, every answer is 200 (problems logged): RingCentral turns
 * off a webhook that keeps failing.
 */

import { timingSafeEqual } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { readTenantSecret } from '@/lib/secrets/vault'
import { parseRcNotification } from '@/lib/ringcentral/events'
import { recordRcEvent } from '@/lib/ringcentral/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const TOKEN = /^[A-Za-z0-9_-]{1,64}$/

function sameToken(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ tenantId: string }> }) {
  const { tenantId } = await params
  if (!UUID.test(tenantId)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })

  const validation = req.headers.get('validation-token')
  if (validation) {
    if (!TOKEN.test(validation)) return NextResponse.json({ error: 'bad request' }, { status: 400 })
    return new NextResponse(null, { status: 200, headers: { 'Validation-Token': validation } })
  }

  const sent = req.headers.get('verification-token') ?? ''
  const stored = await readTenantSecret(tenantId, 'ringcentral_webhook_token')
  if (!stored.ok) {
    // Vault not read: a retry later may work — never take an unchecked event.
    console.error('[ringcentral] token not read', tenantId)
    return NextResponse.json({ error: 'unavailable' }, { status: 503 })
  }
  if (!stored.value || !sent || !sameToken(sent, stored.value)) {
    console.warn('[ringcentral] refused', !stored.value ? 'no_token' : !sent ? 'no_header' : 'mismatch')
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }

  try {
    const ev = parseRcNotification(await req.json())
    if (!ev) return NextResponse.json({ ok: true })
    const r = await recordRcEvent(tenantId, ev)
    if (r === 'ignored') console.warn('[ringcentral] phone system off — dropped', tenantId)
    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error('[ringcentral] processing', e instanceof Error ? e.message : e)
    return NextResponse.json({ ok: true })
  }
}
