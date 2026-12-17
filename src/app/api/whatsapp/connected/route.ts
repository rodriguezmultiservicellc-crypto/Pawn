import { NextRequest, NextResponse } from 'next/server'
import { getCtx } from '@/lib/supabase/ctx'
import { logAudit } from '@/lib/audit'
import { FinishConnectionError, finishConnection } from '@/lib/whatsapp/connection-server'
import { cleanPhoneNumberId } from '@/lib/whatsapp/rules'
import { changeTwoWayWithBilling } from '@/lib/saas/two-way-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * GET /api/whatsapp/connected — where Kapso's setup link sends the owner back
 * (rule 80). Success carries ?phone_number_id=…; failure ?result=failed. The
 * owner is signed in to Sol in this same browser: the store is the ACTIVE
 * store of their session — never one from the address — and finishConnection
 * checks the number belongs to THAT store's Kapso customer.
 *
 * Connecting starts the two-way texting add-on: Stripe first, through
 * `changeTwoWayWithBilling` (refused = the number is not attached, and the
 * owner is told why). Lands on Settings → Communications.
 */
export async function GET(req: NextRequest) {
  const url = new URL(req.url)
  const back = (q: string) => NextResponse.redirect(new URL(`/settings/communications?${q}#whatsapp`, url.origin))

  const ctx = await getCtx()
  if (!ctx) return NextResponse.redirect(new URL('/login', url.origin))
  if (!ctx.tenantId || (ctx.tenantRole !== 'owner' && ctx.tenantRole !== 'chain_admin')) {
    return NextResponse.redirect(new URL('/dashboard', url.origin))
  }
  const tenantId = ctx.tenantId
  if (url.searchParams.get('result') === 'failed') return back('whatsapp=failed&reason=setup')

  const phoneNumberId = cleanPhoneNumberId(url.searchParams.get('phone_number_id'))
  let code = 'failed'
  const res = await changeTwoWayWithBilling<{ ok: boolean }>({
    tenantId,
    actorId: ctx.userId,
    reason: 'whatsapp_connect',
    change: { whatsappConnected: true },
    write: async () => {
      try {
        const conn = await finishConnection(tenantId, phoneNumberId)
        await logAudit({
          tenantId,
          userId: ctx.userId,
          action: 'whatsapp_connected',
          tableName: 'whatsapp_connections',
          recordId: tenantId,
          changes: { number: conn.displayPhoneNumber, verified_name: conn.verifiedName },
        })
        return { ok: true }
      } catch (e) {
        code = e instanceof FinishConnectionError ? e.code : 'failed'
        console.error('[whatsapp.connected]', tenantId, e instanceof Error ? e.message : e)
        return { ok: false }
      }
    },
  })
  if (res.ok) return back('whatsapp=connected')
  return back(`whatsapp=failed&reason=${'error' in res ? res.error : code}`)
}
