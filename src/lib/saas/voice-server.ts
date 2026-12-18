import 'server-only'

/**
 * AI phone answering billing — the one guarded write (patches/0317, rule 84).
 * The add-on `voice_answering` is ONE item while `tenants.has_voice_answering`
 * is on. Turning it on: Stripe first (refused = nothing written); off: the
 * switch first, Stripe follows (never refused). Same order as rule 70.
 */

import { changeSitesWithBilling, type BillingRefusal } from './addons-server'

export async function changeVoiceWithBilling<R extends { ok: boolean }>(args: {
  tenantId: string
  actorId: string | null
  reason: string
  /** The switch after the change. */
  on: boolean
  write: () => Promise<R>
}): Promise<R | { ok: false; error: BillingRefusal }> {
  return changeSitesWithBilling({
    tenantId: args.tenantId,
    actorId: args.actorId,
    reason: args.reason,
    next: (sites) => [...sites],
    nextVoice: () => args.on,
    write: args.write,
    onlyRemoves: !args.on,
  })
}
