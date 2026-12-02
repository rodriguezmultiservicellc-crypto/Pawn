import { NextRequest, NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { resolveImportRole } from '@/lib/imports/access'
import { loadTenantRules } from '@/lib/jurisdictions/load'
import { missingXpawnColumns, type XpawnFileKind, type XpawnSheet } from '@/lib/imports/xpawn-files'
import { mapXpawnChunk, type XpawnChunk } from '@/lib/imports/xpawn-loans'
import { xpawnErrorCode, type XpawnImportError, type XpawnPlan } from '@/lib/imports/xpawn-plan'

/**
 * POST /api/imports/xpawn-loans — xPawn pawn tickets → Pawn loans, driven
 * step by step by the wizard (Settings > Import > xPawn > Pawn tickets).
 * The browser reads the three .xls exports (20-40 MB each) and sends whole
 * tickets in gzipped chunks; everything else happens in the database
 * (patches/0161):
 *
 *   action=start   { source }            → { runId }      xpawn_import_start
 *   action=stage   runId + chunk (gzip)  → counts         mapXpawnChunk + xpawn_import_stage_add
 *   action=plan    runId                 → XpawnPlan      xpawn_import_plan
 *   action=apply   runId, from, to, dry  → counts         xpawn_import_apply (one batch, one transaction)
 *   action=finish  runId, leave_out      → XpawnResult    xpawn_import_finish
 *
 * Owner / manager / chain_admin of a shop with pawn on. The role check comes
 * first; the functions are service_role only (rule 10). A ticket whose old
 * customer is not in Sol Pawn is imported only after the customers are, or
 * left out when the shop says so (leave_out=1) — never linked to anyone else.
 *
 * Errors come back as { error: <code>, detail? } so the page can translate them.
 */
export const runtime = 'nodejs'
export const maxDuration = 60

const MAX_CHUNK_BYTES = 40 * 1024 * 1024
const KINDS: XpawnFileKind[] = ['tickets', 'payments', 'items']

function fail(status: number, error: XpawnImportError, extra?: Record<string, unknown>) {
  return NextResponse.json({ error, ...extra }, { status })
}

function isSheet(v: unknown): v is XpawnSheet {
  const s = v as XpawnSheet | null
  return !!s && Array.isArray(s.header) && Array.isArray(s.rows) && s.rows.every((r) => Array.isArray(r))
}

async function readChunk(blob: Blob): Promise<XpawnChunk | null> {
  if (blob.size > MAX_CHUNK_BYTES) return null
  try {
    const text = await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text()
    if (text.length > MAX_CHUNK_BYTES) return null
    const json = JSON.parse(text) as Record<string, unknown>
    if (!KINDS.every((k) => isSheet(json[k]))) return null
    return json as unknown as XpawnChunk
  } catch {
    return null
  }
}

export async function POST(req: NextRequest) {
  const ctx = await getCtx()
  if (!ctx) return fail(401, 'not_signed_in')
  if (!ctx.tenantId) return fail(403, 'no_tenant')
  if (!(await resolveImportRole(ctx))) return fail(403, 'not_authorized')
  const tenantId = ctx.tenantId

  const { data: tenant } = await ctx.supabase.from('tenants').select('has_pawn').eq('id', tenantId).maybeSingle()
  if (!tenant?.has_pawn) return fail(403, 'not_authorized')

  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return fail(400, 'bad_body')
  }
  const action = String(form.get('action') ?? '')
  const runId = String(form.get('run_id') ?? '')
  const admin = createAdminClient()

  // The page shows WHICH step or batch stopped and the database's reason
  // under the translated error: the wizard is for the shop's owner / manager
  // (resolveImportRole above), and "ticket 18749: rate over the cap" is what
  // they need to fix the file. The full message is in the server log too.
  const dbFail = (where: string, message: string) => {
    console.error(`[imports.xpawn-loans] ${where}`, message)
    const code = xpawnErrorCode(message)
    return fail(code === 'batch_failed' ? 500 : 409, code, { detail: `${where}: ${message}`.slice(0, 500) })
  }

  /** The plan this run was given (to hold the import back while customers are missing). */
  async function planOf(): Promise<XpawnPlan | null> {
    const { data } = await admin.from('xpawn_import_runs').select('plan')
      .eq('id', runId).eq('tenant_id', tenantId).maybeSingle()
    return (data?.plan as XpawnPlan | null) ?? null
  }
  const leaveOut = String(form.get('leave_out') ?? '') === '1'

  if (action === 'start') {
    let source: unknown = {}
    try {
      source = JSON.parse(String(form.get('source') ?? '{}'))
    } catch {
      return fail(400, 'bad_body')
    }
    const { data, error } = await admin.rpc('xpawn_import_start', {
      p_tenant: tenantId,
      p_actor: ctx.userId,
      p_source: source as never,
    })
    if (error) return dbFail('start', error.message)
    return NextResponse.json({ runId: data })
  }

  if (!runId) return fail(400, 'bad_body')

  if (action === 'stage') {
    const blob = form.get('chunk')
    if (!(blob instanceof Blob)) return fail(400, 'bad_chunk')
    const chunk = await readChunk(blob)
    if (!chunk) return fail(400, 'bad_chunk')
    for (const k of KINDS) {
      const missing = missingXpawnColumns(k, chunk[k].header)
      if (missing.length > 0) return fail(400, 'missing_columns', { file: k, missing })
    }
    const rules = await loadTenantRules(ctx.supabase, tenantId)
    const mapped = mapXpawnChunk(chunk, {
      timezone: rules.timezone,
      rateCap: rules.jurisdiction?.rate_cap_monthly ?? null,
      minChargeCap: rules.jurisdiction?.min_charge_cap ?? null,
    })
    const { data, error } = await admin.rpc('xpawn_import_stage_add', {
      p_tenant: tenantId,
      p_run: runId,
      p_loans: mapped.loans as never,
      p_items: mapped.items as never,
      p_events: mapped.events as never,
      p_skipped: mapped.skipped as never,
      p_skipped_open: mapped.skippedOpen as never,
      p_rate_approximated: mapped.rateApproximated,
    })
    if (error) return dbFail('stage', error.message)
    return NextResponse.json(data)
  }

  if (action === 'plan') {
    const { data, error } = await admin.rpc('xpawn_import_plan', { p_tenant: tenantId, p_run: runId })
    if (error) return dbFail('plan', error.message)
    return NextResponse.json(data)
  }

  if (action === 'apply') {
    const from = Number(form.get('from'))
    const to = Number(form.get('to'))
    const dry = String(form.get('dry') ?? '1') !== '0'
    if (!Number.isInteger(from) || !Number.isInteger(to) || from > to) return fail(400, 'bad_body')
    if (!dry) {
      const plan = await planOf()
      if (!plan) return fail(409, 'run_not_found')
      if (plan.missing.tickets > 0 && !leaveOut) return fail(409, 'missing_customers')
    }
    const { data, error } = await admin.rpc('xpawn_import_apply', {
      p_tenant: tenantId,
      p_run: runId,
      p_actor: ctx.userId,
      p_from: from,
      p_to: to,
      p_dry: dry,
    })
    if (error) return dbFail(`apply ${from}-${to}${dry ? ' (test)' : ''}`, error.message)
    return NextResponse.json(data)
  }

  if (action === 'finish') {
    const plan = await planOf()
    if (!plan) return fail(409, 'run_not_found')
    if (plan.missing.tickets > 0 && !leaveOut) return fail(409, 'missing_customers')
    const { data, error } = await admin.rpc('xpawn_import_finish', {
      p_tenant: tenantId,
      p_run: runId,
      p_actor: ctx.userId,
      p_leave_out: leaveOut,
    })
    if (error) return dbFail('finish', error.message)
    revalidatePath('/pawn')
    revalidatePath('/customers')
    revalidatePath('/reports', 'layout')
    return NextResponse.json(data)
  }

  return fail(400, 'bad_body')
}
