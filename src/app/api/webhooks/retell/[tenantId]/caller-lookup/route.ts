/**
 * The AI phone agent's my_open_items function (patches/0322; Eddy,
 * 2026-12-18): when the call comes from a customer's phone, that customer's
 * OPEN repairs and OPEN layaways — never pawn tickets (callerSummary). The
 * phone is the call's own number (Retell), never one the caller says.
 * Signature + the store's own agent: retellFunctionRoute.
 */

import { retellFunctionRoute } from '@/lib/voice/function-route'
import { callerLookupForCall } from '@/lib/voice/functions-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const POST = retellFunctionRoute('caller', ({ tenantId, agentId, caller }) => callerLookupForCall(tenantId, agentId, caller))
