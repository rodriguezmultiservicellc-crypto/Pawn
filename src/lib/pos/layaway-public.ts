/**
 * What the customer page of a layaway shows (/l/<token>, patches/0166).
 * Server only. The layaway twin of lib/pawn/public-ticket.ts.
 *
 * The token is the ONLY input: it names one live link, which names one
 * layaway; the tenant comes from the layaway (rule 8). Unknown, revoked or
 * deleted layaways and inactive shops all give the same null, so the page
 * cannot be used to probe.
 *
 * Shows the layaway, never the customer: no name, address, phone or ID —
 * only their language, to open the page in it. Money is what the layaway
 * RECORDED (paid_total, balance_remaining); a voided payment and its
 * reversal are both left out of the list (patches/0164), a cancellation
 * refund shows as a refund. Photos are signed for 1h (rule 12).
 */

import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { signItemPhotos } from '@/lib/inventory/photos-server'
import { loadTenantRules } from '@/lib/jurisdictions/load'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import { shopDateTime } from '@/lib/compliance/police-report/formats/fl-leadsonline-xml'
import { isValidPawnToken } from '@/lib/pawn/public-link'

export type PublicLayawayStatus = 'open' | 'completed' | 'cancelled' | 'defaulted'

export type PublicLayaway = {
  layawayNumber: string
  status: PublicLayawayStatus
  startDate: string
  today: string
  total: number
  paid: number
  balance: number
  nextPaymentDue: string | null
  finalDueDate: string | null
  items: Array<{ description: string; photoUrl: string | null }>
  /** Newest first. */
  payments: Array<{ date: string; kind: 'payment' | 'refund'; amount: number }>
  language: 'en' | 'es'
  shop: { name: string; logoUrl: string | null; phone: string | null; publicSlug: string | null }
}

/** The page's own route; null for anything that is not a token. */
export function layawayTrackingUrl(
  token: string | null | undefined,
  appUrl: string | undefined = process.env.NEXT_PUBLIC_APP_URL,
): string | null {
  if (!isValidPawnToken(token)) return null
  return `${(appUrl ?? '').replace(/\/+$/, '')}/l/${token}`
}

type PayRow = { id: string; amount: number | string; occurred_at: string; reverses_payment_id: string | null }

/** Payments as the customer sees them: voids and what they voided left out. */
export function publicLayawayPayments(rows: ReadonlyArray<PayRow>, timezone: string): PublicLayaway['payments'] {
  const voided = new Set(rows.map((r) => r.reverses_payment_id).filter((x): x is string => !!x))
  return rows
    .filter((r) => !r.reverses_payment_id && !voided.has(r.id) && Number(r.amount) !== 0)
    .sort((a, b) => (a.occurred_at < b.occurred_at ? 1 : -1))
    .map((r) => ({
      date: shopDateTime(r.occurred_at, timezone).slice(0, 10),
      kind: Number(r.amount) < 0 ? ('refund' as const) : ('payment' as const),
      amount: Math.abs(Number(r.amount)),
    }))
}

export async function loadPublicLayaway(token: string): Promise<PublicLayaway | null> {
  if (!isValidPawnToken(token)) return null
  const admin = createAdminClient()

  const { data: link } = await admin
    .from('layaway_public_links')
    .select('layaway_id, tenant_id')
    .eq('token', token)
    .is('revoked_at', null)
    .maybeSingle()
  if (!link) return null

  const [{ data: lay }, { data: tenant }] = await Promise.all([
    admin
      .from('layaways')
      .select(
        `id, tenant_id, sale_id, customer_id, layaway_number, status, total_due, paid_total,
         balance_remaining, first_payment_due, final_due_date, created_at, deleted_at`,
      )
      .eq('id', link.layaway_id)
      .eq('tenant_id', link.tenant_id)
      .maybeSingle(),
    admin
      .from('tenants')
      .select('name, dba, logo_url, phone, public_slug, public_landing_enabled, is_active, has_retail')
      .eq('id', link.tenant_id)
      .maybeSingle(),
  ])
  if (!lay || lay.deleted_at) return null
  if (!tenant || !tenant.is_active || !tenant.has_retail) return null

  const [{ data: customer }, { data: itemRows }, { data: payRows }, rules] = await Promise.all([
    lay.customer_id
      ? admin.from('customers').select('language').eq('id', lay.customer_id).maybeSingle()
      : Promise.resolve({ data: null }),
    admin
      .from('sale_items')
      .select('description, inventory_item_id, position')
      .eq('sale_id', lay.sale_id)
      .eq('tenant_id', link.tenant_id)
      .is('deleted_at', null)
      .order('position', { ascending: true }),
    admin
      .from('layaway_payments')
      .select('id, amount, occurred_at, reverses_payment_id')
      .eq('layaway_id', lay.id)
      .eq('tenant_id', link.tenant_id)
      .is('deleted_at', null),
    loadTenantRules(admin, link.tenant_id),
  ])

  const photos = await signItemPhotos(
    admin,
    link.tenant_id,
    [...new Set((itemRows ?? []).map((i) => i.inventory_item_id).filter((x): x is string => !!x))],
  )

  const status: PublicLayawayStatus =
    lay.status === 'active' ? 'open' : lay.status === 'completed' ? 'completed' : lay.status === 'defaulted' ? 'defaulted' : 'cancelled'

  return {
    layawayNumber: lay.layaway_number ?? '',
    status,
    startDate: shopDateTime(lay.created_at, rules.timezone).slice(0, 10),
    today: todayInTimezone(rules.timezone),
    total: Number(lay.total_due),
    paid: Number(lay.paid_total),
    balance: Number(lay.balance_remaining),
    nextPaymentDue: lay.first_payment_due,
    finalDueDate: lay.final_due_date,
    items: (itemRows ?? []).map((i) => ({
      description: i.description,
      photoUrl: i.inventory_item_id ? photos.get(i.inventory_item_id)?.[0] ?? null : null,
    })),
    payments: publicLayawayPayments(payRows ?? [], rules.timezone),
    language: customer?.language === 'es' ? 'es' : 'en',
    shop: {
      name: tenant.dba?.trim() || tenant.name,
      logoUrl: tenant.logo_url,
      phone: tenant.phone,
      publicSlug: tenant.public_landing_enabled ? tenant.public_slug : null,
    },
  }
}
