/**
 * FFL panels for the counter (patches/0153). Server components: they read
 * the book with the admin client — callers render them only for staff of a
 * shop with firearms on — and hand a small client form the rest.
 */

import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadLoanFirearms, loanFirearmCheck } from '@/lib/ffl/server'
import { FirearmReleaseForm, FirearmSaleCheckForm, type ReleaseLine } from './FirearmForms'

/** Pawn ticket: its firearms on the book; Release (4473 + NICS) once redeemed. */
export async function FirearmReleaseCard({ tenantId, loanId, loanStatus }: { tenantId: string; loanId: string; loanStatus: string }) {
  const [rows, check] = await Promise.all([loadLoanFirearms(tenantId, loanId), loanFirearmCheck(tenantId, loanId)])
  if (rows.length === 0) return null
  const lines: ReleaseLine[] = rows.map((r) => ({
    line: r.line_number,
    label: [r.manufacturer, r.model].filter(Boolean).join(' ') || '—',
    serial: r.serial_number,
    state: r.voided_at ? 'void' : r.disposed_on ? (r.disp_kind === 'redemption' ? 'released' : 'gone') : 'held',
    form4473: r.form_4473_number,
  }))
  return (
    <FirearmReleaseForm
      loanId={loanId}
      stage={loanStatus === 'redeemed' ? 'redeemed' : ['active', 'extended', 'partial_paid'].includes(loanStatus) ? 'open' : 'closed'}
      recorded={check.recorded}
      lines={lines}
    />
  )
}

/** Inventory item: a firearm on the book needs the buyer's 4473 + NICS before it can be rung up. */
export async function FirearmSaleCard({ tenantId, itemId }: { tenantId: string; itemId: string }) {
  const admin = createAdminClient()
  const [{ data: line }, { data: check }, { data: gun }] = await Promise.all([
    admin
      .from('ffl_book')
      .select('line_number, disposed_on, voided_at')
      .eq('tenant_id', tenantId)
      .eq('inventory_item_id', itemId)
      .maybeSingle(),
    admin
      .from('ffl_sale_checks')
      .select('form_4473_number, customer_id, checked_at')
      .eq('tenant_id', tenantId)
      .eq('inventory_item_id', itemId)
      .is('used_at', null)
      .order('checked_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin
      .from('inventory_items')
      .select('firearm_type, firearm_caliber, firearm_importer')
      .eq('tenant_id', tenantId)
      .eq('id', itemId)
      .maybeSingle(),
  ])
  if (!line) return null
  let customer = ''
  if (check) {
    const { data: c } = await admin.from('customers').select('first_name, last_name').eq('id', check.customer_id).maybeSingle()
    customer = c ? `${c.first_name} ${c.last_name}` : ''
  }
  return (
    <FirearmSaleCheckForm
      itemId={itemId}
      line={line.line_number}
      gun={{ type: gun?.firearm_type ?? null, caliber: gun?.firearm_caliber ?? null, importer: gun?.firearm_importer ?? null }}
      open={!line.disposed_on && !line.voided_at}
      recorded={check ? { form4473: check.form_4473_number, customer } : null}
    />
  )
}
