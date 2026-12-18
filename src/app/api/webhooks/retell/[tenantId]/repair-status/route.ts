/**
 * The AI phone agent's repair_status function (patches/0320; Eddy, 2026-12-18):
 * "I have repair 41025, is it ready?". Anyone hears ready / being worked on /
 * picked up; the customer's own phone also hears the item and the balance
 * (repairAnswer). Signature + the store's own agent: retellFunctionRoute.
 */

import { retellFunctionRoute } from '@/lib/voice/function-route'
import { repairStatusForCall } from '@/lib/voice/functions-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const POST = retellFunctionRoute('repair', ({ tenantId, agentId, args, caller }) => repairStatusForCall(tenantId, agentId, args.number, caller))
