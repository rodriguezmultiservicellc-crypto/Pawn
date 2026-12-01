// src/lib/leadsonline/nightly-send.ts
//
// The nightly job's half of LeadsOnline (Eddy, 2026-12-01): every ticket of
// the last NIGHTLY_SEND_LOOKBACK_DAYS that LeadsOnline does not have yet in
// the shop's environment goes through sendTicketsToLeadsOnline — the Send
// button's own path, so a ticket is built and logged one way only. It runs
// BEFORE the "No Transactions Day" job, so a day with tickets is never left
// with neither.
import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadLeadsOnlineConfig } from './client'
import { LEADSONLINE_SEND_MAX } from './soap'
import { sendTicketsToLeadsOnline, type SendResult } from './submit'
import { NIGHTLY_SEND_LOOKBACK_DAYS, planNightlySend, type NightlyTicket } from './nightly-plan'

export type NightlySendResult =
  | { ok: true; env: string; planned: number; results: SendResult[] }
  | { ok: false; error: string }

export async function sendNightlyTickets(tenantId: string, now: Date = new Date()): Promise<NightlySendResult> {
  const cfg = await loadLeadsOnlineConfig(tenantId)
  if (!cfg.ok) return { ok: false, error: 'not_configured' }
  const env = cfg.config.env

  const admin = createAdminClient()
  const since = new Date(now.getTime() - NIGHTLY_SEND_LOOKBACK_DAYS * 24 * 60 * 60 * 1000).toISOString()

  const { data: tickets, error: tErr } = await admin
    .from('compliance_log')
    .select('id, event_type, source_id')
    .eq('tenant_id', tenantId)
    .in('event_type', ['pawn_intake', 'buy_outright'])
    .gte('occurred_at', since)
    .order('occurred_at', { ascending: true })
  if (tErr) return { ok: false, error: tErr.message }
  const list = (tickets ?? []) as NightlyTicket[]
  if (list.length === 0) return { ok: true, env, planned: 0, results: [] }

  const pawnIds = list.filter((t) => t.event_type === 'pawn_intake').map((t) => t.source_id)
  const [{ data: voids }, { data: sent }] = await Promise.all([
    pawnIds.length
      ? admin
          .from('compliance_log')
          .select('source_id')
          .eq('tenant_id', tenantId)
          .eq('event_type', 'pawn_void')
          .in('source_id', pawnIds)
      : Promise.resolve({ data: [] as Array<{ source_id: string }> }),
    admin
      .from('leadsonline_submissions')
      .select('compliance_log_id, is_void')
      .eq('tenant_id', tenantId)
      .eq('environment', env)
      .eq('ok', true)
      .in('compliance_log_id', list.map((t) => t.id))
      .order('created_at', { ascending: true }),
  ])

  // Oldest first, so the map ends on each ticket's LAST accepted send.
  const accepted = new Map<string, boolean>()
  for (const s of sent ?? []) {
    if (s.compliance_log_id) accepted.set(s.compliance_log_id, s.is_void)
  }
  const ids = planNightlySend({
    tickets: list,
    voidedPawns: new Set((voids ?? []).map((v) => v.source_id)),
    accepted,
  })

  const results: SendResult[] = []
  for (let i = 0; i < ids.length; i += LEADSONLINE_SEND_MAX) {
    const r = await sendTicketsToLeadsOnline({
      tenantId,
      userId: null,
      complianceLogIds: ids.slice(i, i + LEADSONLINE_SEND_MAX),
    })
    if (!r.ok) return { ok: false, error: r.error }
    results.push(...r.results)
  }
  return { ok: true, env, planned: ids.length, results }
}
