import 'server-only'

/**
 * One wrapper for every function the AI phone agent calls during a call
 * (patches/0320, 0322): Retell's signature (verifyRetellRequest) — else 401;
 * the body's `args` and `call`; the caller's number = the call's from_number,
 * else the `caller` const Retell fills with {{user_number}} (never typed by the
 * model). The handler answers what the agent may say, or 'not_this_store' →
 * 404. A failure answers 200 with a safe "take a message" line, so the call
 * goes on.
 */

import { NextRequest, NextResponse } from 'next/server'
import { verifyRetellRequest } from './functions-server'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

export type FunctionInput = { tenantId: string; agentId: string | null; args: Record<string, unknown>; caller: string | null }

export function retellFunctionRoute(label: string, handler: (input: FunctionInput) => Promise<object | 'not_this_store'>) {
  return async function POST(req: NextRequest, { params }: { params: Promise<{ tenantId: string }> }) {
    const { tenantId } = await params
    const raw = await req.text()
    const v = UUID.test(tenantId) ? verifyRetellRequest(raw, req.headers.get('x-retell-signature') ?? '', Date.now()) : 'bad_path'
    if (v !== 'ok') {
      console.warn(`[retell.${label}] refused`, v)
      return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
    }
    try {
      const body = JSON.parse(raw) as { args?: Record<string, unknown>; call?: Record<string, unknown> }
      const args = body.args ?? {}
      const call = body.call ?? {}
      const caller = str(call.from_number, 40) ?? str(args.caller, 40)
      const r = await handler({ tenantId, agentId: str(call.agent_id, 100), args, caller: caller && !caller.includes('{{') ? caller : null })
      if (r === 'not_this_store') {
        console.warn(`[retell.${label}] agent not this store’s`, tenantId)
        return NextResponse.json({ error: 'not_found' }, { status: 404 })
      }
      return NextResponse.json(r)
    } catch (e) {
      console.error(`[retell.${label}] processing`, e instanceof Error ? e.message : e)
      return NextResponse.json({
        found: false,
        status: 'error',
        say: 'The records cannot be checked right now. Take the caller’s name, callback number and what they need; a team member will call back.',
      })
    }
  }
}
