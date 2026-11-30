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
  type CustomerLite,
  type LayawayTermsLite,
  type MovedLayawayState,
  type NativeSale,
} from '@/lib/imports/lightspeed-sales'
import { allRows, chunks } from '@/lib/reports/all-rows'
import { loadTenantRules } from '@/lib/jurisdictions/load'

/**
 * POST /api/imports/sales — Lightspeed Retail (X-Series) SALES export →
 * locked sales with their lines and payments (patches/0145), the OPEN
 * layaways as live Sol Pawn layaways (patches/0148), and the layaways that
 * moved before brought up to date with Lightspeed (patches/0149). A Route Handler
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
 *   hold_moved    '1' (default) stops automatic messages on the layaways
 *                 that move (the shop is still testing); '0' leaves them on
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
const LAYAWAY_BATCH = 40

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
  const holdMoved = String(form.get('hold_moved') ?? '1') !== '0'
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

  type ExistingRow = { legacy_ref: string | null; status: string; layaways: Array<{ id: string }> | null }
  let existingRows: ExistingRow[]
  let nativeRows: Array<{ id: string; sale_number: string | null; total: number | string; created_at: string }>
  let customers: CustomerLite[]
  let terms: LayawayTermsLite | null
  type OpenMovedRow = {
    legacy_ref: string | null
    sale_number: string | null
    total: number | string
    customer: { first_name: string; last_name: string } | null
    layaways: Array<{ status: string; balance_remaining: number | string }> | null
    sale_payments: Array<{ amount: number | string; payment_method: string; occurred_at: string; legacy_ref: string | null; deleted_at: string | null }> | null
  }
  let openMoved: OpenMovedRow[]
  try {
    let termsRow: { schedule_kind: string; first_payment_days: number; term_days: number; cancellation_fee_pct: number | string } | null
    ;[existingRows, nativeRows, customers, termsRow, openMoved] = await Promise.all([
      allRows<ExistingRow>('sales_import_existing', (a, b) =>
        ctx.supabase.from('sales').select('id, legacy_ref, status, layaways(id)').eq('tenant_id', tenantId)
          .like('legacy_ref', 'lightspeed:%').order('id').range(a, b),
      ),
      allRows<{ id: string; sale_number: string | null; total: number | string; created_at: string }>('sales_import_native', (a, b) =>
        ctx.supabase.from('sales').select('id, sale_number, total, created_at').eq('tenant_id', tenantId)
          .is('legacy_ref', null).is('deleted_at', null).neq('status', 'voided')
          .order('id').range(a, b),
      ),
      // To find each open layaway's customer (patches/0148).
      allRows<CustomerLite>('sales_import_customers', (a, b) =>
        ctx.supabase.from('customers').select('id, first_name, last_name, legacy_ref').eq('tenant_id', tenantId)
          .is('deleted_at', null).order('id').range(a, b),
      ),
      ctx.supabase.from('layaway_terms')
        .select('schedule_kind, first_payment_days, term_days, cancellation_fee_pct')
        .eq('tenant_id', tenantId).eq('is_default', true).eq('is_active', true).is('deleted_at', null)
        .maybeSingle()
        .then(({ data }) => data),
      // The moved layaways still open, with their payments (patches/0149).
      allRows<OpenMovedRow>('sales_import_open_moved', (a, b) =>
        ctx.supabase.from('sales')
          .select(`legacy_ref, sale_number, total,
                   customer:customers(first_name, last_name),
                   layaways(status, balance_remaining),
                   sale_payments(amount, payment_method, occurred_at, legacy_ref, deleted_at)`)
          .eq('tenant_id', tenantId).eq('sale_kind', 'layaway').eq('status', 'open')
          .like('legacy_ref', 'lightspeed:%').is('deleted_at', null)
          .order('id').range(a, b),
      ),
    ])
    terms = termsRow
      ? { ...termsRow, cancellation_fee_pct: Number(termsRow.cancellation_fee_pct) }
      : null
  } catch (e) {
    console.error('[imports.sales] load', e instanceof Error ? e.message : e)
    return fail(500, 'load_failed')
  }

  const existing = new Map<string, string>()
  const moved = new Set<string>()
  for (const r of existingRows) {
    if (!r.legacy_ref) continue
    existing.set(r.legacy_ref, r.status)
    if ((r.layaways ?? []).length > 0) moved.add(r.legacy_ref)
  }
  const movedState = new Map<string, MovedLayawayState>()
  for (const r of openMoved) {
    const lay = (r.layaways ?? [])[0]
    if (!r.legacy_ref || !lay) continue
    const pays = (r.sale_payments ?? []).filter((p) => p.deleted_at == null)
    movedState.set(r.legacy_ref, {
      sale_number: r.sale_number ?? '',
      customer: r.customer ? `${r.customer.first_name} ${r.customer.last_name}` : '',
      status: lay.status,
      total: Number(r.total),
      balance: Number(lay.balance_remaining),
      lightspeedPayments: pays.filter((p) => p.legacy_ref != null)
        .map((p) => ({ occurred_at: p.occurred_at, amount: Number(p.amount), payment_method: p.payment_method })),
      solPawnPayments: pays.filter((p) => p.legacy_ref == null).length,
    })
  }
  const native: NativeSale[] = nativeRows.map((r) => ({ id: r.id, sale_number: r.sale_number, total: Number(r.total), created_at: r.created_at }))

  const { sales, layaways, toVoid, report, samples, layawayPreview, layawaySync, syncPreview, doubleRings } = mapLightspeedSales({
    rows, timezone: rules.timezone, existing, moved, movedState, native, skipDoubleRung, customers, terms, fileName,
  })

  if (mode !== 'commit') {
    return NextResponse.json({ report, samples, layawayPreview, syncPreview, doubleRings: doubleRings.slice(0, 50) })
  }

  // Service role: sales_import_lightspeed is granted to it only. The caller's
  // import role was checked above (rule 10: guard first, admin second).
  const admin = createAdminClient()
  let inserted = 0
  let movedNow = 0
  let heldNow = 0
  const synced = { payments: 0, completed: 0, cancelled: 0 }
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

  for (let i = 0; !failure && i < layaways.length; i += LAYAWAY_BATCH) {
    const { data, error } = await admin.rpc('layaways_import_lightspeed', {
      p_tenant_id: tenantId,
      p_actor: ctx.userId,
      p_layaways: layaways.slice(i, i + LAYAWAY_BATCH),
    })
    if (error) {
      console.error('[imports.sales] layaways', i, error.message)
      failure = error.message
      break
    }
    movedNow += data ?? 0
  }

  // The layaways that just moved: automatic messages off while the shop
  // tests (rule 39 — holds are written only by auto_message_hold_set).
  if (!failure && holdMoved && layaways.length > 0) {
    for (const refs of chunks(layaways.map((l) => l.legacy_ref), 150)) {
      const { data: rows, error } = await admin.from('sales')
        .select('layaways(id, auto_message_holds(id, released_at))')
        .eq('tenant_id', tenantId).in('legacy_ref', refs)
      if (error) { console.error('[imports.sales] hold load', error.message); break }
      for (const r of rows ?? []) {
        for (const lay of r.layaways ?? []) {
          if ((lay.auto_message_holds ?? []).some((h) => h.released_at == null)) continue
          const { error: holdErr } = await admin.rpc('auto_message_hold_set', {
            p_tenant_id: tenantId, p_kind: 'layaway', p_target_id: lay.id, p_on: true,
            p_reason: 'Moved from Lightspeed while the shop is testing (sales import).', p_actor: ctx.userId,
          })
          if (holdErr) console.error('[imports.sales] hold', holdErr.message)
          else heldNow++
        }
      }
    }
  }

  // The layaways that moved before: Lightspeed's new payments / voids (patches/0149).
  for (let i = 0; !failure && i < layawaySync.length; i += LAYAWAY_BATCH) {
    const { data, error } = await admin.rpc('layaways_sync_lightspeed', {
      p_tenant_id: tenantId,
      p_actor: ctx.userId,
      p_sync: layawaySync.slice(i, i + LAYAWAY_BATCH),
    })
    if (error) {
      console.error('[imports.sales] sync', i, error.message)
      failure = error.message
      break
    }
    const d = (data ?? {}) as { payments?: number; completed?: number; cancelled?: number }
    synced.payments += d.payments ?? 0
    synced.completed += d.completed ?? 0
    synced.cancelled += d.cancelled ?? 0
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

  if (inserted > 0 || movedNow > 0 || voidedNow > 0 || synced.payments > 0 || synced.cancelled > 0) {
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
        layaways_moved: movedNow,
        layaways_held: heldNow,
        layaways_synced: synced,
        voided_now: voidedNow,
        skip_double_rung: skipDoubleRung,
        failed: failure != null,
      },
    })
    revalidatePath('/pos')
    revalidatePath('/pos/sales')
    revalidatePath('/pos/layaways')
    revalidatePath('/customers')
    revalidatePath('/reports', 'layout')
  }

  if (failure) {
    // Re-running picks up where this stopped (legacy_ref makes it idempotent).
    return fail(500, 'insert_failed', { inserted, moved: movedNow, synced, voided: voidedNow, report })
  }
  return NextResponse.json({ inserted, moved: movedNow, held: heldNow, synced, voided: voidedNow, report })
}
