/**
 * Cron — release expired buy-outright holds.
 *
 * Buy-outright items are inserted with `status='held'` and `hold_until` set
 * to today + the effective hold (tenant setting floored by statute). During the
 * hold window the item is NOT sellable. When `hold_until` passes the item
 * should flip to `status='available'`.
 *
 * Until this cron landed the flip required either a manual page action or
 * a sale attempt that re-checked the date. This route does the bulk flip
 * once a day.
 *
 * Selection criteria (all must hold):
 *   - status = 'held'
 *   - hold_until IS NOT NULL  ← a piece that was never bought has none
 *   - hold_until <= today     ← regulatory window has elapsed
 *   - deleted_at IS NULL      ← skip soft-deleted rows
 *   - reserved_order_id IS NULL ← a piece held for an order may not change
 *                               status (rule 42); one in the batch would
 *                               refuse the whole update
 *   - NOT on an open layaway  ← see below
 *
 * A layaway ALSO holds its pieces with `status='held'`, and a bought piece
 * keeps its old hold_until for life (the 0048 trigger forbids clearing it).
 * So "hold_until is set and past" is true of a bought piece that came off
 * its police hold, went on sale and was then put on a layaway — releasing it
 * here put a customer's layaway piece back on sale, to be sold twice. Those
 * flip through the layaway (paid off / cancelled), never by date.
 *
 * Auth: `Authorization: Bearer ${CRON_SECRET}` only. Vercel Cron sets this
 *       header when CRON_SECRET is configured at the project level. The
 *       `x-vercel-cron` header is NOT a security check.
 *
 * Recommended cadence: once per day, well after midnight UTC so all US
 * timezones have crossed into the new day. The schedule is configured in
 * vercel.json.
 *
 * Idempotency: a second run finds zero matching rows because the first
 * run flipped them to 'available'. Safe to retry.
 */

import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { authorizeCron } from '@/lib/cron/auth'
import { todayDateString } from '@/lib/pawn/math'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import { chunks } from '@/lib/reports/all-rows'
import { withCronLog } from '@/lib/cron/log'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type ReleasedRow = {
  id: string
  tenant_id: string
  sku: string | null
  hold_until: string | null
}

async function handle(req: NextRequest) {
  if (!authorizeCron(req)) {
    return new NextResponse('unauthorized', { status: 401 })
  }

  const today = todayDateString()
  const admin = createAdminClient()

  const { data: rows, error: selectError } = await admin
    .from('inventory_items')
    .select('id, tenant_id, sku, hold_until')
    .eq('status', 'held')
    .not('hold_until', 'is', null)
    .lte('hold_until', today)
    .is('deleted_at', null)
    .is('reserved_order_id', null)

  if (selectError) {
    return NextResponse.json(
      { ok: false, today, error: selectError.message },
      { status: 502 },
    )
  }

  // `today` above is UTC and only a coarse pre-filter. The statutory hold is
  // measured in the shop's local calendar (and the inventory trigger from
  // patches/0048 rejects an early release), so re-check per tenant timezone.
  const tenantIds = [...new Set((rows ?? []).map((r) => r.tenant_id))]
  const { data: tzRows } = tenantIds.length
    ? await admin.from('tenants').select('id, timezone').in('id', tenantIds)
    : { data: [] as { id: string; timezone: string }[] }
  const localToday = new Map(
    (tzRows ?? []).map((t) => [t.id, todayInTimezone(t.timezone)]),
  )
  const pastHold = ((rows ?? []) as ReleasedRow[]).filter(
    (r) =>
      r.hold_until != null &&
      r.hold_until <= (localToday.get(r.tenant_id) ?? today),
  )

  // Pieces a layaway is holding stay held (header). If this read fails,
  // release nothing: a wrong release sells a customer's piece twice.
  const onLayaway = new Set<string>()
  for (const part of chunks(pastHold.map((r) => r.id))) {
    const { data: lines, error: linesError } = await admin
      .from('sale_items')
      .select('inventory_item_id, sales!inner(sale_kind, status)')
      .in('inventory_item_id', part)
      .is('deleted_at', null)
      .eq('sales.sale_kind', 'layaway')
      .eq('sales.status', 'open')
    if (linesError) {
      return NextResponse.json(
        { ok: false, today, error: linesError.message },
        { status: 502 },
      )
    }
    for (const l of lines ?? []) {
      if (l.inventory_item_id) onLayaway.add(l.inventory_item_id)
    }
  }
  const candidates = pastHold.filter((r) => !onLayaway.has(r.id))
  if (candidates.length === 0) {
    return NextResponse.json({ ok: true, today, released: 0, tenants: 0 })
  }

  const stamp = new Date().toISOString()
  for (const part of chunks(candidates.map((r) => r.id))) {
    const { error: updateError } = await admin
      .from('inventory_items')
      .update({ status: 'available', updated_at: stamp })
      .in('id', part)
      .eq('status', 'held')

    if (updateError) {
      return NextResponse.json(
        { ok: false, today, error: updateError.message },
        { status: 502 },
      )
    }
  }

  // Audit-log one row per tenant, summarizing how many items flipped.
  // Bypass logAudit() since this is a system-cron action with no acting
  // user; we still attribute to the tenant so per-tenant audit views see
  // the entry.
  const byTenant = new Map<string, ReleasedRow[]>()
  for (const r of candidates) {
    const list = byTenant.get(r.tenant_id) ?? []
    list.push(r)
    byTenant.set(r.tenant_id, list)
  }

  for (const [tenantId, list] of byTenant.entries()) {
    const { error: auditError } = await admin.from('audit_log').insert({
      tenant_id: tenantId,
      user_id: null,
      action: 'inventory_hold_released',
      table_name: 'inventory_items',
      record_id: null,
      changes: {
        count: list.length,
        item_ids: list.map((r) => r.id),
        skus: list.map((r) => r.sku ?? null),
        hold_until_max: list.reduce<string | null>(
          (acc, r) => (acc == null || (r.hold_until ?? '') > acc ? r.hold_until : acc),
          null,
        ),
        ran_at: today,
      },
    })
    if (auditError) {
      console.error(
        '[cron:release-buy-holds] audit insert failed',
        tenantId,
        auditError.message,
      )
    }
  }

  return NextResponse.json({
    ok: true,
    today,
    released: candidates.length,
    tenants: byTenant.size,
  })
}

// Every run is logged for Admin > System health (patches/0234).
export const GET = withCronLog('release-buy-holds', handle)
