import { NextRequest, NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { parseCsv } from '@/lib/imports/csv'
import { resolveImportRole } from '@/lib/imports/access'
import {
  LIGHTSPEED_SALES_SOURCE,
  checkLightspeedSalesHeaders,
  mapLightspeedSales,
  type NativeSale,
} from '@/lib/imports/lightspeed-sales'
import { allRows, chunks } from '@/lib/reports/all-rows'
import { loadTenantRules } from '@/lib/jurisdictions/load'

/**
 * POST /api/imports/sales — Lightspeed Retail (X-Series) SALES export →
 * locked sales with their lines and payments (patches/0145). A Route Handler
 * like the inventory import: the file is several MB. The page gzips it in
 * the browser (`encoding=gzip`) so a few years of sales stay well under the
 * request size limit.
 *
 * Body: multipart form-data —
 *   mode          'preview' (default, writes nothing) | 'commit'
 *   file          the sales .csv (gzipped when encoding=gzip)
 *   encoding      'gzip' | absent
 *   skip_double   '1' (default) leaves out receipts that look rung in Sol
 *                 Pawn too; '0' imports them
 *
 * Idempotent: sales.legacy_ref is unique per shop; sales_import_lightspeed()
 * skips any receipt already there, so a re-run or a resume after a timeout
 * never doubles a sale. A receipt imported as completed and now VOIDED in
 * Lightspeed is voided here.
 *
 * Errors come back as { error: <code> } so the page can translate them.
 */
export const runtime = 'nodejs'
export const maxDuration = 300

const MAX_BYTES = 40 * 1024 * 1024
const BATCH = 250

function fail(status: number, error: string, extra?: Record<string, unknown>) {
  return NextResponse.json({ error, ...extra }, { status })
}

async function fileText(file: Blob, gzip: boolean): Promise<string> {
  if (!gzip) return file.text()
  return new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text()
}

export async function POST(req: NextRequest) {
  const ctx = await getCtx()
  if (!ctx) return fail(401, 'not_signed_in')
  if (!ctx.tenantId) return fail(403, 'no_tenant')
  if (!(await resolveImportRole(ctx))) return fail(403, 'not_authorized')
  const tenantId = ctx.tenantId

  const { data: tenant } = await ctx.supabase.from('tenants').select('has_retail').eq('id', tenantId).maybeSingle()
  if (!tenant?.has_retail) return fail(403, 'not_authorized')

  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return fail(400, 'bad_body')
  }
  const mode = String(form.get('mode') ?? 'preview')
  const skipDoubleRung = String(form.get('skip_double') ?? '1') !== '0'
  const file = form.get('file')
  if (!(file instanceof Blob)) return fail(400, 'no_file')
  if (file.size > MAX_BYTES) return fail(413, 'too_large')

  let text: string
  try {
    text = await fileText(file, form.get('encoding') === 'gzip')
  } catch {
    return fail(400, 'bad_body')
  }
  const { headers, rows } = parseCsv(text)
  if (headers.length === 0 || rows.length === 0) return fail(400, 'empty_file')
  const check = checkLightspeedSalesHeaders(headers)
  if (!check.ok) return fail(400, 'not_lightspeed_sales', { missing: check.missing })

  const rules = await loadTenantRules(ctx.supabase, tenantId)
  const fileName = String(form.get('file_name') ?? '') || (file instanceof File ? file.name : null)

  let existingRows: Array<{ legacy_ref: string | null; status: string }>
  let nativeRows: Array<{ id: string; sale_number: string | null; total: number | string; created_at: string }>
  try {
    ;[existingRows, nativeRows] = await Promise.all([
      allRows<{ legacy_ref: string | null; status: string }>('sales_import_existing', (a, b) =>
        ctx.supabase.from('sales').select('id, legacy_ref, status').eq('tenant_id', tenantId)
          .like('legacy_ref', 'lightspeed:%').order('id').range(a, b),
      ),
      allRows<{ id: string; sale_number: string | null; total: number | string; created_at: string }>('sales_import_native', (a, b) =>
        ctx.supabase.from('sales').select('id, sale_number, total, created_at').eq('tenant_id', tenantId)
          .is('legacy_ref', null).is('deleted_at', null).neq('status', 'voided')
          .order('id').range(a, b),
      ),
    ])
  } catch (e) {
    console.error('[imports.sales] load', e instanceof Error ? e.message : e)
    return fail(500, 'load_failed')
  }

  const existing = new Map<string, string>()
  for (const r of existingRows) if (r.legacy_ref) existing.set(r.legacy_ref, r.status)
  const native: NativeSale[] = nativeRows.map((r) => ({ id: r.id, sale_number: r.sale_number, total: Number(r.total), created_at: r.created_at }))

  const { sales, toVoid, report, samples, doubleRings } = mapLightspeedSales({
    rows, timezone: rules.timezone, existing, native, skipDoubleRung, fileName,
  })

  if (mode !== 'commit') {
    return NextResponse.json({ report, samples, doubleRings: doubleRings.slice(0, 50) })
  }

  // Service role: sales_import_lightspeed is granted to it only. The caller's
  // import role was checked above (rule 10: guard first, admin second).
  const admin = createAdminClient()
  let inserted = 0
  let voidedNow = 0
  let failure: string | null = null

  for (let i = 0; i < sales.length; i += BATCH) {
    const { data, error } = await admin.rpc('sales_import_lightspeed', {
      p_tenant_id: tenantId,
      p_sales: sales.slice(i, i + BATCH),
    })
    if (error) {
      console.error('[imports.sales] batch', i, error.message)
      failure = error.message
      break
    }
    inserted += data ?? 0
  }

  if (!failure && toVoid.length > 0) {
    const stamp = new Date().toISOString()
    for (const refs of chunks(toVoid, 150)) {
      const { data, error } = await admin.from('sales')
        .update({ status: 'voided', voided_at: stamp, void_reason: 'Voided in Lightspeed (seen by the sales import).', updated_by: ctx.userId })
        .eq('tenant_id', tenantId).in('legacy_ref', refs).neq('status', 'voided')
        .select('id')
      if (error) {
        console.error('[imports.sales] void', error.message)
        failure = error.message
        break
      }
      voidedNow += data?.length ?? 0
    }
  }

  if (inserted > 0 || voidedNow > 0) {
    await logAudit({
      tenantId,
      userId: ctx.userId,
      action: 'create',
      tableName: 'sales',
      recordId: crypto.randomUUID(),
      changes: {
        kind: 'import',
        source: LIGHTSPEED_SALES_SOURCE,
        file_name: fileName,
        ...report,
        inserted,
        voided_now: voidedNow,
        skip_double_rung: skipDoubleRung,
        failed: failure != null,
      },
    })
    revalidatePath('/pos')
    revalidatePath('/pos/sales')
    revalidatePath('/reports', 'layout')
  }

  if (failure) {
    // Re-running picks up where this stopped (legacy_ref makes it idempotent).
    return fail(500, 'insert_failed', { inserted, voided: voidedNow, report })
  }
  return NextResponse.json({ inserted, voided: voidedNow, report })
}
