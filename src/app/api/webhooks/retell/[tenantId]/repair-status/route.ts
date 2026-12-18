/**
 * The AI phone agent's repair_status function (patches/0320; Eddy, 2026-12-18):
 * "I have repair 41025, is it ready?". Retell POSTs { name, args: { number,
 * caller }, call } here during the call; Sol answers what the agent may say
 * (repairAnswer: anyone hears ready / being worked on / picked up; the
 * customer's own phone also hears the item and the balance).
 *
 * Signature checked (verifyRetellRequest) — else 401. The call's agent must be
 * this store's (with voice answering on) — else 404. The caller's number is
 * the call's from_number, else `caller` (a const Retell fills with
 * {{user_number}} — never typed by the model).
 */

import { NextRequest, NextResponse } from 'next/server'
import { repairStatusForCall, verifyRetellRequest } from '@/lib/voice/functions-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

export async function POST(req: NextRequest, { params }: { params: Promise<{ tenantId: string }> }) {
  const { tenantId } = await params
  const raw = await req.text()
  const v = UUID.test(tenantId) ? verifyRetellRequest(raw, req.headers.get('x-retell-signature') ?? '', Date.now()) : 'bad_path'
  if (v !== 'ok') {
    console.warn('[retell.repair] refused', v)
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  try {
    const body = JSON.parse(raw) as { args?: Record<string, unknown>; call?: Record<string, unknown> }
    const args = body.args ?? {}
    const call = body.call ?? {}
    const caller = str(call.from_number, 40) ?? str(args.caller, 40)
    const r = await repairStatusForCall(tenantId, str(call.agent_id, 100), args.number, caller && !caller.includes('{{') ? caller : null)
    if (r === 'not_this_store') {
      console.warn('[retell.repair] agent not this store’s', tenantId)
      return NextResponse.json({ error: 'not_found' }, { status: 404 })
    }
    return NextResponse.json(r)
  } catch (e) {
    console.error('[retell.repair] processing', e instanceof Error ? e.message : e)
    return NextResponse.json({ found: false, status: 'error', say: 'The records cannot be checked right now. Take the caller’s name, callback number and repair number; a team member will call back.' })
  }
}
