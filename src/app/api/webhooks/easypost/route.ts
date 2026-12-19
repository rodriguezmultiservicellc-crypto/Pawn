import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { SYNC_COLUMNS, refreshLabel, type SyncRow } from '@/lib/shipping/labels-server'
import { keyMode } from '@/lib/shipping/labels'
import { easyPostKey, validEasyPostSignature, webhookSecretFor } from '@/lib/shipping/webhook-server'

/**
 * EasyPost webhook (patches/0339; rule 92). Sol's OWN URL on RMS's EasyPost
 * account, signed with a secret only Sol holds (X-Hmac-Signature). EasyPost
 * sends every event of the account to every webhook, so Luna Azul's labels
 * arrive here too: a shipment Sol does not know is answered 200 "ignored".
 *
 * The event is only a pointer: Sol RE-READS the shipment from EasyPost
 * (refreshLabel → shipping_label_apply), so a duplicate, late or
 * out-of-order delivery can never write stale state.
 */

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type EpEvent = {
  description?: string
  mode?: string
  result?: { object?: string; id?: string; shipment_id?: string | null } | null
}

export async function POST(req: NextRequest) {
  const raw = await req.text()
  if (raw.length > 1_000_000) return NextResponse.json({ error: 'too large' }, { status: 413 })
  let event: EpEvent
  try {
    event = JSON.parse(raw) as EpEvent
  } catch {
    return NextResponse.json({ error: 'bad json' }, { status: 400 })
  }
  const mode = event.mode === 'test' ? 'test' : 'production'
  const secret = await webhookSecretFor(mode)
  if (!secret) return NextResponse.json({ error: 'not configured' }, { status: 503 })
  if (!validEasyPostSignature(secret, raw, req.headers.get('x-hmac-signature'))) {
    return NextResponse.json({ error: 'bad signature' }, { status: 401 })
  }

  const r = event.result ?? {}
  const shipmentId = r.object === 'Shipment' ? r.id : r.shipment_id
  if (!shipmentId || typeof shipmentId !== 'string') return NextResponse.json({ ok: true, ignored: 'no shipment' })

  const admin = createAdminClient()
  const { data, error } = await admin.from('shipping_labels').select(SYNC_COLUMNS).eq('easypost_shipment_id', shipmentId).maybeSingle()
  if (error) return NextResponse.json({ error: 'read failed' }, { status: 500 })
  if (!data) return NextResponse.json({ ok: true, ignored: 'unknown shipment' })

  const key = easyPostKey()
  // A label bought under the other key mode cannot be read with this key.
  if (!key || keyMode(key) !== mode) return NextResponse.json({ ok: true, ignored: 'other mode' })
  try {
    const status = await refreshLabel(admin, key, data as SyncRow)
    return NextResponse.json({ ok: true, status })
  } catch (e) {
    console.warn('[easypost webhook]', event.description, (data as SyncRow).id, e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'refresh failed' }, { status: 500 })
  }
}
