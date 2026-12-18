/**
 * The AI phone agent's layaway_status function (patches/0322; Eddy,
 * 2026-12-18): a layaway's balance ONLY while it is open, by its number or
 * else by the full name on it; anything else is never described
 * (layawayByNumberAnswer / layawayByNameAnswer). Signature + the store's own
 * agent: retellFunctionRoute.
 */

import { retellFunctionRoute } from '@/lib/voice/function-route'
import { layawayStatusForCall } from '@/lib/voice/functions-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const POST = retellFunctionRoute('layaway', ({ tenantId, agentId, args }) => layawayStatusForCall(tenantId, agentId, args.number, args.name))
