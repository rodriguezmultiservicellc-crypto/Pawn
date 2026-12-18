/**
 * Retell's inbound call webhook for a store's AI number (patches/0320): before
 * the agent answers, Retell asks Sol which number a transfer should ring right
 * now (the store's transfer schedule, in its timezone) and gets it as the
 * dynamic variable `transfer_number`. Set on the number by "Save and send to
 * Retell" (inbound_webhook_url).
 *
 * Signature checked (verifyRetellRequest) — else 401. Anything else answers
 * 200 with no variables: the agent then uses its default transfer number
 * (default_dynamic_variables), so a Sol failure never stops a call.
 */

import { NextRequest, NextResponse } from 'next/server'
import { inboundCallVariables, verifyRetellRequest } from '@/lib/voice/functions-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(req: NextRequest, { params }: { params: Promise<{ tenantId: string }> }) {
  const { tenantId } = await params
  const raw = await req.text()
  const v = UUID.test(tenantId) ? verifyRetellRequest(raw, req.headers.get('x-retell-signature') ?? '', Date.now()) : 'bad_path'
  if (v !== 'ok') {
    console.warn('[retell.inbound] refused', v)
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  try {
    const body = JSON.parse(raw) as { event?: unknown; call_inbound?: { to_number?: unknown } }
    if (body.event !== 'call_inbound') return NextResponse.json({})
    const to = typeof body.call_inbound?.to_number === 'string' ? body.call_inbound.to_number : null
    const vars = await inboundCallVariables(tenantId, to, Date.now())
    if (!vars) {
      console.warn('[retell.inbound] not this store’s number', tenantId)
      return NextResponse.json({})
    }
    return NextResponse.json(Object.keys(vars).length ? { call_inbound: { dynamic_variables: vars } } : {})
  } catch (e) {
    console.error('[retell.inbound] processing', e instanceof Error ? e.message : e)
    return NextResponse.json({})
  }
}
