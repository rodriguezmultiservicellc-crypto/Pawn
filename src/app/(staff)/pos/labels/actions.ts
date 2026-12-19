'use server'

import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { z } from 'zod'
import { logAudit } from '@/lib/audit'
import { customerAlertGate, markOverrideUsed } from '@/lib/customers/alerts-server'
import { autoAssignSalesperson } from '@/lib/clienteling/assign-server'
import { requireOpenRegister } from '@/lib/pos/registers-server'
import {
  buyLabel,
  getRates,
  labelFileUrl,
  loadLabelSettings,
  refreshLabelById,
  shippingContext,
  voidLabel,
  type Fail,
} from '@/lib/shipping/labels-server'
import {
  cleanAddress,
  markupVerdict,
  moneyToCents,
  parseBoxPresets,
  saleLineDescription,
  labelFormat,
  type LabelAddress,
  type LabelFormat,
  type LabelStatus,
  type RateView,
} from '@/lib/shipping/labels'
import { easyPostKey, ensureEasyPostWebhook } from '@/lib/shipping/webhook-server'

/**
 * Shipping labels (patches/0339; rule 92). Permissions: 'pos.shipping_labels'
 * (buy, print, track, ring up), 'pos.shipping_labels_void' (void an unused
 * label), 'pos.shipping_labels_markup' (a markup below the store's default,
 * and the settings). Every action also needs the store's switch
 * (tenants.has_shipping_labels). Errors are keys translated on the screen.
 */

const uuid = z.uuid()

export async function customerShipToAction(customerId: string): Promise<{ ok: true; address: LabelAddress } | Fail> {
  if (!uuid.safeParse(customerId).success) return { ok: false, error: 'customer_required' }
  const g = await shippingContext('pos.shipping_labels')
  if (!g.ok) return g
  const { data: c, error } = await g.c.admin
    .from('customers')
    .select('first_name, middle_name, last_name, address1, address2, city, state, zip, phone, phone_alt, email')
    .eq('id', customerId)
    .eq('tenant_id', g.c.tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (error) return { ok: false, error: 'failed' }
  if (!c) return { ok: false, error: 'customer_required' }
  return {
    ok: true,
    address: cleanAddress({
      name: [c.first_name, c.middle_name, c.last_name].filter(Boolean).join(' '),
      street1: c.address1, street2: c.address2, city: c.city, state: c.state, zip: c.zip,
      phone: c.phone || c.phone_alt, email: c.email,
    }),
  }
}

export async function getRatesAction(input: {
  customerId: string
  from: LabelAddress
  to: LabelAddress
  weightOz: number
  length: number | null
  width: number | null
  height: number | null
}): Promise<{ ok: true; labelId: string; rates: RateView[]; messages: string[] } | Fail> {
  if (!uuid.safeParse(input?.customerId).success) return { ok: false, error: 'customer_required' }
  const g = await shippingContext('pos.shipping_labels')
  if (!g.ok) return g
  // Customer alerts (rule 61): a label is rung up as a sale for this customer.
  const gate = await customerAlertGate({ tenantId: g.c.tenantId, customerId: input.customerId, kind: 'sale', userId: g.c.userId })
  if (!gate.ok) return { ok: false, error: 'customer_blocked' }
  return getRates(g.c, input)
}

export async function buyLabelAction(input: { labelId: string; rateId: string; markup: string }): Promise<
  { ok: true; trackingCode: string } | Fail
> {
  if (!uuid.safeParse(input?.labelId).success || typeof input.rateId !== 'string' || !/^rate_[A-Za-z0-9]{4,60}$/.test(input.rateId)) {
    return { ok: false, error: 'rate_not_found' }
  }
  const g = await shippingContext('pos.shipping_labels')
  if (!g.ok) return g
  const settings = await loadLabelSettings(g.c.admin, g.c.tenantId)
  const markupCents = moneyToCents(input.markup)
  const verdict = markupVerdict(markupCents, settings.defaultMarkupCents, g.c.can('pos.shipping_labels_markup'))
  if (verdict === 'invalid') return { ok: false, error: 'markup_invalid' }
  if (verdict === 'below_default') return { ok: false, error: 'markup_below_default' }

  const r = await buyLabel(g.c, input.labelId, input.rateId, markupCents as number)
  if (r.ok || r.error === 'bought_not_saved') {
    await logAudit({
      tenantId: g.c.tenantId,
      userId: g.c.userId,
      action: 'shipping_label_buy',
      tableName: 'shipping_labels',
      recordId: input.labelId,
      changes: { rate_id: input.rateId, markup: (markupCents as number) / 100, tracking: r.ok ? r.trackingCode : r.detail, saved: r.ok },
    })
    const key = easyPostKey()
    if (key) after(() => ensureEasyPostWebhook(key).then(() => undefined))
  }
  revalidatePath('/pos/labels')
  return r
}

export async function voidLabelAction(labelId: string): Promise<{ ok: true; status: LabelStatus } | Fail> {
  if (!uuid.safeParse(labelId).success) return { ok: false, error: 'not_found' }
  const g = await shippingContext('pos.shipping_labels_void')
  if (!g.ok) return g
  const r = await voidLabel(g.c, labelId)
  if (r.ok) {
    await logAudit({
      tenantId: g.c.tenantId, userId: g.c.userId, action: 'shipping_label_void',
      tableName: 'shipping_labels', recordId: labelId, changes: { status: r.status },
    })
  }
  revalidatePath('/pos/labels')
  return r
}

export async function refreshLabelAction(labelId: string): Promise<{ ok: true; status: LabelStatus } | Fail> {
  if (!uuid.safeParse(labelId).success) return { ok: false, error: 'not_found' }
  const g = await shippingContext('pos.shipping_labels')
  if (!g.ok) return g
  const r = await refreshLabelById(g.c, labelId)
  revalidatePath('/pos/labels')
  return r
}

export async function labelFileAction(labelId: string): Promise<{ ok: true; url: string; format: LabelFormat } | Fail> {
  if (!uuid.safeParse(labelId).success) return { ok: false, error: 'not_found' }
  const g = await shippingContext('pos.shipping_labels')
  if (!g.ok) return g
  return labelFileUrl(g.c, labelId)
}

/**
 * Ring a bought label up: an OPEN retail sale of one untaxed line at the
 * label's price (shipping_label_ring_up), on the register that takes POS
 * money. The clerk takes the payment on the sale page.
 */
export async function ringUpLabelAction(labelId: string): Promise<{ ok: true; saleId: string } | Fail> {
  if (!uuid.safeParse(labelId).success) return { ok: false, error: 'not_found' }
  const g = await shippingContext('pos.shipping_labels')
  if (!g.ok) return g
  const { c } = g
  if (!c.can('pos.sell')) return { ok: false, error: 'not_ringable' }
  const { data: label, error: le } = await c.admin
    .from('shipping_labels').select('customer_id, carrier, service, tracking_code')
    .eq('id', labelId).eq('tenant_id', c.tenantId).maybeSingle()
  if (le) return { ok: false, error: 'failed' }
  if (!label) return { ok: false, error: 'not_found' }
  const open = await requireOpenRegister(c.tenantId, 'pos')
  if (!open.ok) return { ok: false, error: 'no_open_register' }
  const gate = await customerAlertGate({ tenantId: c.tenantId, customerId: label.customer_id, kind: 'sale', userId: c.userId })
  if (!gate.ok) return { ok: false, error: 'customer_blocked' }

  const { data, error } = await c.admin.rpc('shipping_label_ring_up', {
    p_tenant: c.tenantId,
    p_user: c.userId,
    p_session: open.sessionId,
    p_id: labelId,
    p_description: saleLineDescription(label.carrier, label.service, label.tracking_code),
  })
  if (error) {
    const m = error.message
    if (m.includes('shipping_label_already_rung')) return { ok: false, error: 'already_rung' }
    if (m.includes('shipping_label_not_ringable') || m.includes('shipping_label_nothing_to_charge')) return { ok: false, error: 'not_ringable' }
    if (m.includes('no_open_session')) return { ok: false, error: 'no_open_register' }
    console.error('[shipping] ring up', m)
    return { ok: false, error: 'failed' }
  }
  const row = ((data ?? []) as { o_sale_id: string; o_sale_number: string | null; o_total: number }[])[0]
  if (!row) return { ok: false, error: 'failed' }
  await markOverrideUsed(c.tenantId, gate.overrideId, row.o_sale_id)
  await autoAssignSalesperson({ tenantId: c.tenantId, customerId: label.customer_id, userId: c.userId, how: 'auto_sale' })
  await logAudit({
    tenantId: c.tenantId, userId: c.userId, action: 'shipping_label_ring_up', tableName: 'sales', recordId: row.o_sale_id,
    changes: { shipping_label_id: labelId, sale_number: row.o_sale_number, total: Number(row.o_total) },
  })
  revalidatePath('/pos/labels')
  revalidatePath('/sessions')
  return { ok: true, saleId: row.o_sale_id }
}

// ── Settings ───────────────────────────────────────────────────────────────

const settingsSchema = z.object({
  defaultMarkup: z.string(),
  labelFormat: z.string(),
  boxPresets: z.array(z.unknown()).max(30),
  from: z.record(z.string(), z.unknown()),
})

export async function saveLabelSettingsAction(input: z.input<typeof settingsSchema>): Promise<{ ok: true } | Fail> {
  const parsed = settingsSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'failed' }
  const g = await shippingContext('pos.shipping_labels_markup')
  if (!g.ok) return g
  const v = parsed.data
  const markupCents = moneyToCents(v.defaultMarkup)
  if (markupVerdict(markupCents, 0, true) !== 'ok') return { ok: false, error: 'markup_invalid' }
  const from = cleanAddress(v.from as Partial<LabelAddress>)
  if (from.state && !/^[A-Z]{2}$/.test(from.state)) return { ok: false, error: 'invalid_from' }
  if (from.zip && !/^\d{5}(-?\d{4})?$/.test(from.zip)) return { ok: false, error: 'invalid_from' }
  const row = {
    tenant_id: g.c.tenantId,
    default_markup: (markupCents as number) / 100,
    label_format: labelFormat(v.labelFormat),
    box_presets: parseBoxPresets(v.boxPresets),
    from_name: from.name || null, from_company: from.company || null, from_street1: from.street1 || null,
    from_street2: from.street2 || null, from_city: from.city || null, from_state: from.state || null,
    from_zip: from.zip || null, from_phone: from.phone || null,
    updated_by: g.c.userId,
    updated_at: new Date().toISOString(),
  }
  const { error } = await g.c.admin.from('shipping_label_settings').upsert(row, { onConflict: 'tenant_id' })
  if (error) {
    console.error('[shipping] settings', error.message)
    return { ok: false, error: 'save_failed' }
  }
  await logAudit({
    tenantId: g.c.tenantId, userId: g.c.userId, action: 'shipping_label_settings',
    tableName: 'shipping_label_settings', recordId: g.c.tenantId,
    changes: { default_markup: row.default_markup, label_format: row.label_format, boxes: row.box_presets.length },
  })
  revalidatePath('/settings/shipping-labels')
  revalidatePath('/pos/labels/new')
  return { ok: true }
}
