/**
 * The week's hours + commissions as one CSV (patches/0329-0330; the plan's
 * "hours and commissions exported together"). Hours: 'team.timeclock' (your
 * own) or 'team.timeclock_manage' (everyone). Commission columns only where
 * the caller may see them: everyone's with 'team.commissions_all', your own
 * with 'team.commissions_view'; otherwise left empty.
 */

import { getCtx } from '@/lib/supabase/ctx'
import { csvResponse, csvSafeText, rowsToCsv, type CsvColumn } from '@/lib/reports/http'
import { logAudit } from '@/lib/audit'
import { commissionsWho } from '@/lib/team/commissions'
import { loadCommissionReport } from '@/lib/team/commissions-server'
import { loadWeek } from '@/lib/team/timeclock-server'
import { decimalHours } from '@/lib/team/timeclock'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type Row = {
  person: string
  week_from: string
  week_to: string
  shifts: number
  regular: number
  overtime: number
  total: number
  earned: number | null
  taken_back: number | null
  net: number | null
}

const COLUMNS: ReadonlyArray<CsvColumn<Row>> = [
  { header: 'person', value: (r) => csvSafeText(r.person) },
  { header: 'week_from', value: 'week_from' },
  { header: 'week_to', value: 'week_to' },
  { header: 'shifts', value: 'shifts' },
  { header: 'regular_hours', value: 'regular' },
  { header: 'overtime_hours', value: 'overtime' },
  { header: 'total_hours', value: 'total' },
  { header: 'commission_earned', value: 'earned' },
  { header: 'commission_taken_back', value: 'taken_back' },
  { header: 'commission_net', value: 'net' },
]

export async function GET(req: Request) {
  const ctx = await getCtx()
  if (!ctx) return new Response('unauthorized', { status: 401 })
  if (!ctx.tenantId) return new Response('no_tenant', { status: 403 })
  const canManage = ctx.can('team.timeclock_manage')
  if (!ctx.can('team.timeclock') && !canManage) return new Response('forbidden', { status: 403 })
  const url = new URL(req.url)
  const date = url.searchParams.get('date')
  const who = commissionsWho(url.searchParams.get('who'), { userId: ctx.userId, canAll: canManage })
  const week = await loadWeek({ tenantId: ctx.tenantId, who, date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null })

  // Commissions for the same days, only as far as the caller may see them.
  const seeAll = ctx.can('team.commissions_all')
  const seeOwn = ctx.can('team.commissions_view')
  const commissionWho = seeAll ? who : seeOwn ? ctx.userId : null
  const commissions =
    commissionWho !== null
      ? await loadCommissionReport({ tenantIds: [ctx.tenantId], range: { ...week.week, timezone: week.store.timezone }, who: commissionWho })
      : null
  const byUser = new Map((commissions?.totals ?? []).map((c) => [c.user_id, c]))

  const people = new Map<string, string>(week.hours.map((h) => [h.user_id, h.name]))
  for (const c of commissions?.totals ?? []) people.set(c.user_id, c.name)
  const rows: Row[] = [...people.entries()]
    .sort((a, b) => a[1].localeCompare(b[1]))
    .map(([id, name]) => {
      const h = week.hours.find((x) => x.user_id === id)
      const c = byUser.get(id)
      const mayCommission = commissionWho === 'all' || commissionWho === id
      return {
        person: name,
        week_from: week.week.from,
        week_to: week.week.to,
        shifts: h?.shifts ?? 0,
        regular: decimalHours(h?.regular ?? 0),
        overtime: decimalHours(h?.overtime ?? 0),
        total: decimalHours(h?.minutes ?? 0),
        earned: mayCommission ? c?.earned ?? 0 : null,
        taken_back: mayCommission ? c?.takenBack ?? 0 : null,
        net: mayCommission ? c?.net ?? 0 : null,
      }
    })
  await logAudit({
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    action: 'export',
    tableName: 'time_shifts',
    recordId: ctx.tenantId,
    changes: { report: 'hours', who, from: week.week.from, to: week.week.to, row_count: rows.length, commissions: commissionWho !== null },
  })
  return csvResponse(`hours-${week.week.from}_to_${week.week.to}.csv`, rowsToCsv(rows, COLUMNS))
}
