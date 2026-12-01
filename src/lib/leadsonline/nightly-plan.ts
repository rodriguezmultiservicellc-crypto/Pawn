// src/lib/leadsonline/nightly-plan.ts
//
// Which tickets the nightly job sends to LeadsOnline (Eddy, 2026-12-01: "I
// thought we were pushing the pawns from the day at night"). Pure.
//
// A ticket goes when LeadsOnline does not have it yet in this environment,
// or when the pawn was VOIDED after LeadsOnline took it (it goes again,
// voided — the same rule as the Send button). A ticket LeadsOnline refused
// goes again the next night; the refusal stays in leadsonline_submissions.
// Only the last LOOKBACK days are looked at, so switching to Production
// never sends a backlog of test tickets.

/** Days of tickets the nightly job looks back over. */
export const NIGHTLY_SEND_LOOKBACK_DAYS = 14

export type NightlyTicket = {
  id: string
  event_type: 'pawn_intake' | 'buy_outright'
  /** The loan (pawn) or anchor item (buy). */
  source_id: string
}

export function planNightlySend(args: {
  tickets: ReadonlyArray<NightlyTicket>
  /** source_id of every voided pawn (pawn_void compliance rows). */
  voidedPawns: ReadonlySet<string>
  /** compliance_log_id → was the LAST accepted send a void? (this environment) */
  accepted: ReadonlyMap<string, boolean>
}): string[] {
  const out: string[] = []
  for (const t of args.tickets) {
    const sentAsVoid = args.accepted.get(t.id)
    if (sentAsVoid === undefined) {
      out.push(t.id)
      continue
    }
    const isVoid = t.event_type === 'pawn_intake' && args.voidedPawns.has(t.source_id)
    if (isVoid && !sentAsVoid) out.push(t.id)
  }
  return out
}
