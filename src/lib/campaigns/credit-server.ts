import 'server-only'

/**
 * The store's text credit (patches/0310, rule 83). The balance is the SUM of
 * the append-only ledger `text_credit_entries`, written ONLY by the database
 * functions text_credit_topup / text_credit_adjust / text_campaign_recipient_done.
 * Called after the caller's permission check (or the cron secret / the Stripe
 * webhook's signature).
 *
 * Buying credit: a Stripe Checkout (mode payment) on SOL's platform account —
 * Sol sells the credit (rule 70's platform key, never the store's own Stripe).
 * The paid session is booked by `bookTopupSession`, called by BOTH the success
 * page and the SaaS webhook; text_credit_topup books a session once.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { stripeFetch } from '@/lib/stripe/http'
import { idempotencyKeyFor } from '@/lib/stripe/saas'
import { logAudit, logPlatformAudit } from '@/lib/audit'
import { sendDunningEmail } from '@/lib/saas/dunning'
import { lowBalanceDue, lowLine, toCents } from './model'

export const TEXT_CREDIT_KIND = 'text_credit'

/** One statement line (text_credit_statement): a top-up, a Sol adjustment, or a campaign's texts of one day. */
export type StatementLine = {
  kind: 'topup' | 'charge' | 'adjustment'
  campaignId: string | null
  campaignName: string | null
  day: string
  amountCents: number
  texts: number | null
  parts: number | null
  note: string | null
  at: string
}

/** twilioReserve: dollars that must stay on RMS's Twilio balance (the balance guard, twilio-guard.ts). */
export type CreditSettings = { ratePerPart: string; lowBalanceDefault: string; twilioReserve: string }

/** Sol's rate per SMS part and default low-balance line (platform_settings 'text_credit'). */
export async function loadCreditSettings(): Promise<CreditSettings | null> {
  const { data, error } = await createAdminClient().from('platform_settings').select('value').eq('key', 'text_credit').maybeSingle()
  if (error || !data) return null
  const v = (data.value ?? {}) as Record<string, unknown>
  const rate = typeof v.rate_per_part === 'string' ? v.rate_per_part : null
  const low = typeof v.low_balance_default === 'string' ? v.low_balance_default : '0'
  const reserve = typeof v.twilio_reserve === 'string' && /^[0-9]+(\.[0-9]{1,4})?$/.test(v.twilio_reserve) ? v.twilio_reserve : '20.0000'
  return rate ? { ratePerPart: rate, lowBalanceDefault: low, twilioReserve: reserve } : null
}

const DECIMAL4 = /^[0-9]+(\.[0-9]{1,4})?$/

export type SaveSettingsError = 'bad_rate' | 'bad_low' | 'bad_reserve' | 'failed'

/** Admin > Text credit. A running campaign keeps the rate frozen on it at start. Caller: requireSuperAdmin. */
export async function saveCreditSettings(
  userId: string,
  rateRaw: string,
  lowRaw: string,
  reserveRaw: string,
): Promise<{ ok: true } | { ok: false; error: SaveSettingsError }> {
  const rate = rateRaw.trim().replace(/^\$/, '')
  const low = lowRaw.trim().replace(/^\$/, '')
  const reserve = reserveRaw.trim().replace(/^\$/, '')
  if (!DECIMAL4.test(rate) || Number(rate) < 0.001 || Number(rate) > 1) return { ok: false, error: 'bad_rate' }
  if (!DECIMAL4.test(low) || Number(low) > 10000) return { ok: false, error: 'bad_low' }
  if (!DECIMAL4.test(reserve) || Number(reserve) > 100000) return { ok: false, error: 'bad_reserve' }
  const before = await loadCreditSettings()
  const value = { rate_per_part: Number(rate).toFixed(4), low_balance_default: Number(low).toFixed(4), twilio_reserve: Number(reserve).toFixed(4) }
  const { error } = await createAdminClient().from('platform_settings').upsert({ key: 'text_credit', value, updated_by: userId })
  if (error) {
    console.error('[text-credit] settings', error.message)
    return { ok: false, error: 'failed' }
  }
  await logPlatformAudit({ userId, action: 'text_credit_settings', tableName: 'platform_settings', changes: { before, after: value } })
  return { ok: true }
}

export type StoreCredit = {
  balanceCents: number
  /** The store's own low line (dollars) or null = Sol's default. */
  ownLow: string | null
  lowLineCents: number | null
  ratePerPart: string | null
  lines: StatementLine[]
}

/** The Settings → Text credit page. null = could not be read (never shown as $0). */
export async function loadStoreCredit(tenantId: string, limit = 300): Promise<StoreCredit | null> {
  const admin = createAdminClient()
  const [bal, tenant, entries, settings] = await Promise.all([
    admin.rpc('text_credit_balance', { p_tenant: tenantId }),
    admin.from('tenants').select('text_credit_low_threshold').eq('id', tenantId).maybeSingle(),
    admin.rpc('text_credit_statement', { p_tenant: tenantId, p_limit: limit }),
    loadCreditSettings(),
  ])
  if (bal.error || tenant.error || entries.error) {
    console.error('[text-credit] load', bal.error?.message ?? tenant.error?.message ?? entries.error?.message)
    return null
  }
  const balanceCents = toCents(bal.data as unknown as string)
  if (balanceCents == null) return null
  const lines: StatementLine[] = (entries.data ?? []).map((e) => ({
    kind: e.kind as StatementLine['kind'],
    campaignId: e.campaign_id,
    campaignName: e.campaign_name,
    day: e.day,
    amountCents: toCents(e.amount as unknown as string) ?? 0,
    texts: e.texts,
    parts: e.parts,
    note: e.note,
    at: e.at,
  }))
  const ownLow = tenant.data?.text_credit_low_threshold != null ? String(tenant.data.text_credit_low_threshold) : null
  return {
    balanceCents,
    ownLow,
    lowLineCents: lowLine(ownLow, settings?.lowBalanceDefault ?? null),
    ratePerPart: settings?.ratePerPart ?? null,
    lines,
  }
}

/** The store's low-balance line (dollars, '' = Sol's default). Caller: the text-credit permission. */
export async function saveLowLine(tenantId: string, userId: string, raw: string): Promise<{ ok: true } | { ok: false; error: 'bad_low' | 'failed' }> {
  const t = raw.trim().replace(/^\$/, '')
  if (t !== '' && (!DECIMAL4.test(t) || Number(t) > 10000)) return { ok: false, error: 'bad_low' }
  const value = t === '' ? null : Number(t).toFixed(4)
  const { error } = await createAdminClient().from('tenants').update({ text_credit_low_threshold: value as unknown as number }).eq('id', tenantId)
  if (error) {
    console.error('[text-credit] low line', error.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({ tenantId, userId, action: 'text_credit_low_line', tableName: 'tenants', recordId: tenantId, changes: { low_threshold: value } })
  return { ok: true }
}

export type AdjustError = 'amount' | 'note' | 'below_zero' | 'failed'

/** Sol gives credit or refunds unused credit by hand (Admin). Caller: requireSuperAdmin. */
export async function adjustCredit(tenantId: string, userId: string, amountRaw: string, note: string): Promise<{ ok: true } | { ok: false; error: AdjustError }> {
  const n = Number(amountRaw.trim().replace(/[$,\s]/g, ''))
  if (!Number.isFinite(n) || n === 0 || Math.abs(n) > 10000 || Math.round(n * 100) !== n * 100) return { ok: false, error: 'amount' }
  if (note.trim().length < 3 || note.length > 500) return { ok: false, error: 'note' }
  const { data, error } = await createAdminClient().rpc('text_credit_adjust', { p_tenant: tenantId, p_amount: n, p_note: note.trim(), p_actor: userId })
  if (error) {
    if (/text_credit_below_zero/.test(error.message)) return { ok: false, error: 'below_zero' }
    console.error('[text-credit] adjust', error.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({ tenantId, userId, action: 'text_credit_adjust', tableName: 'text_credit_entries', recordId: String(data), changes: { amount: n.toFixed(2), note: note.trim() } })
  return { ok: true }
}

type TopupSession = {
  id: string
  url: string | null
  status: string | null
  payment_status: string | null
  amount_total: number | null
  currency: string | null
  payment_intent: string | { id: string } | null
  metadata: Record<string, string> | null
}

function appBase(): string {
  const u = process.env.NEXT_PUBLIC_APP_URL
  if (!u) throw new Error('next_public_app_url_missing')
  return u.replace(/\/$/, '')
}

/**
 * A Stripe Checkout for `dollars` of text credit on Sol's platform account.
 * Returns the page to send the person to. Caller: the text-credit permission.
 */
export async function startTopup(
  tenantId: string,
  userId: string,
  dollars: number,
): Promise<{ ok: true; url: string } | { ok: false; error: 'not_set_up' | 'failed' }> {
  if (!process.env.STRIPE_SECRET_KEY?.trim()) return { ok: false, error: 'not_set_up' }
  const admin = createAdminClient()
  const [{ data: tenant }, { data: sub }] = await Promise.all([
    admin.from('tenants').select('name, dba').eq('id', tenantId).maybeSingle(),
    admin.from('tenant_subscriptions').select('stripe_customer_id').eq('tenant_id', tenantId).maybeSingle(),
  ])
  const store = tenant?.dba?.trim() || tenant?.name || 'Store'
  const base = appBase()
  const body: Record<string, string | number> = {
    mode: 'payment',
    'line_items[0][quantity]': 1,
    'line_items[0][price_data][currency]': 'usd',
    'line_items[0][price_data][unit_amount]': dollars * 100,
    'line_items[0][price_data][product_data][name]': `Text credit — ${store}`.slice(0, 200),
    success_url: `${base}/settings/text-credit?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}/settings/text-credit?cancelled=1`,
    'metadata[sol_kind]': TEXT_CREDIT_KIND,
    'metadata[tenant_id]': tenantId,
    'metadata[amount]': String(dollars),
    'metadata[user_id]': userId,
    'payment_intent_data[metadata][sol_kind]': TEXT_CREDIT_KIND,
    'payment_intent_data[metadata][tenant_id]': tenantId,
  }
  if (sub?.stripe_customer_id) body.customer = sub.stripe_customer_id
  try {
    // A double click inside the same minute opens the same session.
    const key = idempotencyKeyFor('text_credit', { ...body, minute: Math.floor(Date.now() / 60_000) })
    const session = await stripeFetch<TopupSession>('/checkout/sessions', { method: 'POST', body, idempotencyKey: key })
    if (!session.url) return { ok: false, error: 'failed' }
    await logAudit({ tenantId, userId, action: 'text_credit_checkout', tableName: 'text_credit_entries', recordId: tenantId, changes: { amount: dollars, session: session.id } })
    return { ok: true, url: session.url }
  } catch (e) {
    console.error('[text-credit] checkout', e instanceof Error ? e.message : e)
    return { ok: false, error: 'failed' }
  }
}

export type BookResult =
  | { ok: true; created: boolean; tenantId: string; amount: number }
  | { ok: false; error: 'not_ours' | 'not_paid' | 'mismatch' | 'failed' }

/**
 * Book a paid text-credit Checkout session. The session is READ from Stripe
 * (never trusted from the request): ours (metadata), paid, USD, amount equal
 * to what metadata says. `expectTenant` (the success page) must match it.
 * Idempotent: a session already booked answers created=false.
 */
export async function bookTopupSession(sessionId: string, expectTenant: string | null): Promise<BookResult> {
  if (!/^cs_[A-Za-z0-9_]{8,200}$/.test(sessionId)) return { ok: false, error: 'not_ours' }
  let s: TopupSession
  try {
    s = await stripeFetch<TopupSession>(`/checkout/sessions/${encodeURIComponent(sessionId)}`, { method: 'GET' })
  } catch (e) {
    console.error('[text-credit] read session', e instanceof Error ? e.message : e)
    return { ok: false, error: 'failed' }
  }
  const meta = s.metadata ?? {}
  if (meta.sol_kind !== TEXT_CREDIT_KIND || !meta.tenant_id) return { ok: false, error: 'not_ours' }
  if (expectTenant && meta.tenant_id !== expectTenant) return { ok: false, error: 'not_ours' }
  if (s.payment_status !== 'paid') return { ok: false, error: 'not_paid' }
  const amount = Number(meta.amount)
  if (!Number.isInteger(amount) || s.currency !== 'usd' || s.amount_total !== amount * 100) return { ok: false, error: 'mismatch' }
  const pi = typeof s.payment_intent === 'string' ? s.payment_intent : s.payment_intent?.id ?? null
  const { data, error } = await createAdminClient().rpc('text_credit_topup', {
    p_tenant: meta.tenant_id,
    p_amount: amount,
    p_session: s.id,
    p_payment_intent: pi && /^pi_[A-Za-z0-9_]{8,200}$/.test(pi) ? pi : (null as unknown as string),
    p_actor: (meta.user_id && /^[0-9a-f-]{36}$/.test(meta.user_id) ? meta.user_id : null) as unknown as string,
  })
  if (error) {
    console.error('[text-credit] topup', error.message)
    return { ok: false, error: /mismatch/.test(error.message) ? 'mismatch' : 'failed' }
  }
  const row = (data as Array<{ entry_id: string; created: boolean }> | null)?.[0]
  if (!row) return { ok: false, error: 'failed' }
  if (row.created) {
    await logAudit({
      tenantId: meta.tenant_id,
      userId: null,
      action: 'text_credit_topup',
      tableName: 'text_credit_entries',
      recordId: row.entry_id,
      changes: { amount, session: s.id },
    })
  }
  return { ok: true, created: row.created, tenantId: meta.tenant_id, amount }
}

/**
 * After charges: when the balance fell under the store's line and the owners
 * were not told since the last top-up, ONE email (Sol → owners) and the stamp.
 * Never throws.
 */
export async function maybeNotifyLowBalance(tenantId: string): Promise<void> {
  try {
    const admin = createAdminClient()
    const [bal, tenant, settings] = await Promise.all([
      admin.rpc('text_credit_balance', { p_tenant: tenantId }),
      admin.from('tenants').select('text_credit_low_threshold, text_credit_low_notified_at').eq('id', tenantId).maybeSingle(),
      loadCreditSettings(),
    ])
    if (bal.error || !tenant.data) return
    const cents = toCents(bal.data as unknown as string)
    const line = lowLine(tenant.data.text_credit_low_threshold, settings?.lowBalanceDefault ?? null)
    if (cents == null || !lowBalanceDue(cents, line, tenant.data.text_credit_low_notified_at)) return
    // Stamp first (only if still unstamped): two runs never both email.
    const { data: stamped } = await admin
      .from('tenants')
      .update({ text_credit_low_notified_at: new Date().toISOString() })
      .eq('id', tenantId)
      .is('text_credit_low_notified_at', null)
      .select('id')
    if (!stamped?.length) return
    await sendDunningEmail({ tenantId, kind: 'saas_text_credit_low', vars: { amount_cents: cents } })
  } catch (e) {
    console.error('[text-credit] low balance', e instanceof Error ? e.message : e)
  }
}
