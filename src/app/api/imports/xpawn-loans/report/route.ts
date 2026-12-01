import { NextRequest, NextResponse } from 'next/server'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { resolveImportRole } from '@/lib/imports/access'
import { loadTenantRules } from '@/lib/jurisdictions/load'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import { buildXpawnReport, type XpawnRunRow } from '@/lib/imports/xpawn-report'
import { renderReportPdf } from '@/lib/pdf/reports/render-report'
import { pdfResponse } from '@/lib/reports/http'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * GET /api/imports/xpawn-loans/report?run=<id> — the printable report of a
 * finished xPawn pawn-ticket import (the latest one when `run` is left out).
 * Read from xpawn_import_runs only. Same people as the import: owner /
 * manager / chain_admin of a shop with pawn on; role check first, then the
 * service role (the table has no policy — rule 10).
 */
export async function GET(req: NextRequest) {
  const ctx = await getCtx()
  if (!ctx) return NextResponse.json({ error: 'not_signed_in' }, { status: 401 })
  if (!ctx.tenantId) return NextResponse.json({ error: 'no_tenant' }, { status: 403 })
  if (!(await resolveImportRole(ctx))) return NextResponse.json({ error: 'not_authorized' }, { status: 403 })
  const tenantId = ctx.tenantId

  const { data: tenant } = await ctx.supabase.from('tenants').select('name, has_pawn').eq('id', tenantId).maybeSingle()
  if (!tenant?.has_pawn) return NextResponse.json({ error: 'not_authorized' }, { status: 403 })

  const runParam = req.nextUrl.searchParams.get('run')
  if (runParam && !UUID.test(runParam)) return NextResponse.json({ error: 'bad_body' }, { status: 400 })

  const admin = createAdminClient()
  let q = admin
    .from('xpawn_import_runs')
    .select('id, created_by, created_at, finished_at, source, skipped, skipped_open, rate_approximated, plan, result')
    .eq('tenant_id', tenantId)
    .eq('status', 'done')
  q = runParam ? q.eq('id', runParam) : q.order('finished_at', { ascending: false }).limit(1)
  const { data: run } = await q.maybeSingle()
  if (!run || !run.result) return NextResponse.json({ error: 'run_not_found' }, { status: 404 })

  const [rules, ranBy] = await Promise.all([
    loadTenantRules(ctx.supabase, tenantId),
    run.created_by
      ? admin.from('profiles').select('full_name, email').eq('id', run.created_by).maybeSingle()
          .then(({ data }) => data?.full_name || data?.email || null)
      : Promise.resolve(null),
  ])

  const buffer = await renderReportPdf(
    buildXpawnReport(run as unknown as XpawnRunRow, {
      shopName: tenant.name,
      timeZone: rules.timezone,
      ranBy,
      printedOn: todayInTimezone(rules.timezone),
    }),
  )
  return pdfResponse(`xpawn-import-${String(run.finished_at ?? run.created_at).slice(0, 10)}.pdf`, buffer)
}
