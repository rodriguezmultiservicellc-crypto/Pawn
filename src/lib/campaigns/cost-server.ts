import 'server-only'

/**
 * The text campaign COST CHECK (patches/0314). The hourly job
 * /api/cron/text-campaign-costs reads back from Twilio, with each store's OWN
 * login (its subaccount, rule 17 — the same login sendSms used):
 * 1. each campaign text's Message resource (num_segments, price, status) →
 *    text_campaign_cost_record(), once per text;
 * 2. each UTC day campaign texts went out on, the account's Usage Records
 *    `sms-outbound` and `sms-messages-carrierfees` → text_cost_days (carrier
 *    fees are not in a message's price).
 * Admin > Text credit reads it through loadCampaignCosts (superadmin). A store
 * never sees Sol's cost. Rules and math: costs.ts (tested).
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { resolveTwilioCreds } from '@/lib/twilio/sms'
import {
  READ_AFTER_MINUTES,
  campaignCost,
  dayDue,
  parseTwilioMessage,
  parseUsage,
  readyToRecord,
  toUnits,
  unitsToDecimal,
  type CampaignCost,
  type CampaignDayRow,
  type CostDay,
} from './costs'

const API = 'https://api.twilio.com/2010-04-01'
const TIMEOUT_MS = 15_000
/** Nothing new is started after this many ms (the route may run 60 s). */
const RUN_BUDGET_MS = 45_000
const TEXTS_PER_RUN = 400
const SID = /^[A-Za-z0-9]{10,64}$/

type Login = { accountSid: string; authToken: string }
type Got = { ok: true; json: Record<string, unknown> } | { ok: false; status: number | null }

async function twilioGet(login: Login, path: string): Promise<Got> {
  try {
    const basic = Buffer.from(`${login.accountSid}:${login.authToken}`).toString('base64')
    const res = await fetch(`${API}/Accounts/${encodeURIComponent(login.accountSid)}${path}`, {
      headers: { Authorization: `Basic ${basic}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    })
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null
    if (!res.ok || !json) return { ok: false, status: res.status }
    return { ok: true, json }
  } catch (e) {
    console.error('[campaigns.cost] Twilio not reached', e instanceof Error ? e.message : e)
    return { ok: false, status: null }
  }
}

async function loginFor(cache: Map<string, Login | null>, tenantId: string): Promise<Login | null> {
  if (cache.has(tenantId)) return cache.get(tenantId) ?? null
  const c = await resolveTwilioCreds(tenantId)
  const login = c.accountSid && c.authToken ? { accountSid: c.accountSid, authToken: c.authToken } : null
  cache.set(tenantId, login)
  return login
}

export type CostRunResult = { texts: number; recorded: number; waiting: number; days: number; failed: number }

export async function runCostCheck(now: Date = new Date()): Promise<CostRunResult> {
  const startedAt = Date.now()
  const outOfTime = () => Date.now() - startedAt > RUN_BUDGET_MS
  const admin = createAdminClient()
  const logins = new Map<string, Login | null>()
  const out: CostRunResult = { texts: 0, recorded: 0, waiting: 0, days: 0, failed: 0 }

  // 1. Texts.
  const before = new Date(now.getTime() - READ_AFTER_MINUTES * 60_000).toISOString()
  const due = await admin.rpc('text_campaign_cost_due', { p_before: before, p_limit: TEXTS_PER_RUN })
  if (due.error) throw new Error(`text_campaign_cost_due: ${due.error.message}`)
  const refused = new Set<string>()
  for (const r of due.data ?? []) {
    if (outOfTime()) break
    if (refused.has(r.tenant_id)) continue
    out.texts++
    const record = async (parts: number | null, priceUnits: number | null, status: string) => {
      const { error } = await admin.rpc('text_campaign_cost_record', {
        p_recipient_id: r.recipient_id,
        p_parts: parts as unknown as number,
        p_price: (priceUnits == null ? null : unitsToDecimal(priceUnits)) as unknown as number,
        p_status: status,
      })
      if (error) {
        out.failed++
        console.error('[campaigns.cost] not recorded', error.message)
      } else out.recorded++
    }
    // A text whose answer was lost has no Twilio SID: nothing to read.
    if (!r.twilio_sid || !SID.test(r.twilio_sid)) {
      await record(null, null, 'no_sid')
      continue
    }
    const login = await loginFor(logins, r.tenant_id)
    if (!login) {
      refused.add(r.tenant_id)
      out.failed++
      continue
    }
    const got = await twilioGet(login, `/Messages/${r.twilio_sid}.json`)
    if (!got.ok) {
      if (got.status === 404) await record(null, null, 'not_found')
      else {
        out.failed++
        // A refused login stops this store for the run; it is tried again next hour.
        if (got.status === 401 || got.status === 403) refused.add(r.tenant_id)
      }
      continue
    }
    const cost = parseTwilioMessage(got.json)
    if (!readyToRecord(cost, r.sent_at, now)) {
      out.waiting++
      continue
    }
    await record(cost.parts, cost.priceUnits, cost.status ?? 'unknown')
  }

  // 2. Days.
  const since = new Date(now.getTime() - 32 * 86_400_000).toISOString()
  const days = await admin.rpc('text_cost_days_due', { p_since: since })
  if (days.error) throw new Error(`text_cost_days_due: ${days.error.message}`)
  for (const d of days.data ?? []) {
    if (outOfTime()) break
    if (refused.has(d.tenant_id) || !dayDue(d.day, d.checked_at, now)) continue
    const login = await loginFor(logins, d.tenant_id)
    if (!login) {
      out.failed++
      continue
    }
    const q = (cat: string) => `/Usage/Records/Daily.json?Category=${cat}&StartDate=${d.day}&EndDate=${d.day}`
    const [sent, fees] = await Promise.all([twilioGet(login, q('sms-outbound')), twilioGet(login, q('sms-messages-carrierfees'))])
    const s = sent.ok ? parseUsage(sent.json) : null
    const f = fees.ok ? parseUsage(fees.json) : null
    if (!s || !f) {
      out.failed++
      continue
    }
    const { error } = await admin.from('text_cost_days').upsert(
      {
        tenant_id: d.tenant_id,
        day: d.day,
        outbound_count: s.count,
        outbound_count_unit: s.countUnit,
        outbound_price: (s.priceUnits == null ? null : unitsToDecimal(s.priceUnits)) as unknown as number,
        carrier_fees: (f.priceUnits == null ? null : unitsToDecimal(f.priceUnits)) as unknown as number,
        checked_at: now.toISOString(),
      },
      { onConflict: 'tenant_id,day' },
    )
    if (error) {
      out.failed++
      console.error('[campaigns.cost] day not saved', error.message)
    } else out.days++
  }
  return out
}

// ── Admin > Text credit ────────────────────────────────────────────────

export type CampaignCostRow = CampaignCost & {
  campaignId: string
  campaignName: string
  storeName: string
  startedAt: string
  ratePerPart: string
}

/** Days of campaigns shown on Admin > Text credit. */
export const COST_VIEW_DAYS = 90

/** Each campaign started in the last COST_VIEW_DAYS, newest first, with its cost check. null = could not be read. Caller: requireSuperAdmin. */
export async function loadCampaignCosts(now: Date = new Date()): Promise<CampaignCostRow[] | null> {
  const admin = createAdminClient()
  const since = new Date(now.getTime() - COST_VIEW_DAYS * 86_400_000).toISOString()
  const [rows, campaigns] = await Promise.all([
    admin.rpc('text_campaign_cost_rows', { p_since: since }),
    admin
      .from('text_campaigns')
      .select('id, name, started_at, rate_per_part, tenant_id, tenants(name, dba)')
      .gte('started_at', since)
      .order('started_at', { ascending: false })
      .limit(500),
  ])
  if (rows.error || campaigns.error) {
    console.error('[campaigns.cost] load', rows.error?.message ?? campaigns.error?.message)
    return null
  }
  const tenantIds = [...new Set((campaigns.data ?? []).map((c) => c.tenant_id))]
  const daysRes = tenantIds.length
    ? await admin.from('text_cost_days').select('tenant_id, day, outbound_count, outbound_count_unit, carrier_fees').in('tenant_id', tenantIds).gte('day', since.slice(0, 10))
    : { data: [], error: null }
  if (daysRes.error) {
    console.error('[campaigns.cost] days', daysRes.error.message)
    return null
  }
  const daysByTenant = new Map<string, Map<string, CostDay>>()
  for (const d of daysRes.data ?? []) {
    const m = daysByTenant.get(d.tenant_id) ?? new Map<string, CostDay>()
    m.set(d.day, { outboundCount: d.outbound_count, outboundUnit: d.outbound_count_unit, carrierFeesUnits: toUnits(d.carrier_fees as unknown as string) })
    daysByTenant.set(d.tenant_id, m)
  }
  const byCampaign = new Map<string, CampaignDayRow[]>()
  for (const r of rows.data ?? []) {
    const list = byCampaign.get(r.campaign_id) ?? []
    list.push({
      day: r.day,
      texts: r.texts,
      checked: r.checked,
      chargedUnits: toUnits(r.charged as unknown as string) ?? 0,
      chargedCheckedUnits: toUnits(r.charged_checked as unknown as string) ?? 0,
      twilioUnits: toUnits(r.twilio_price as unknown as string) ?? 0,
      checkedParts: r.checked_parts,
      undercounted: r.undercounted,
      overcounted: r.overcounted,
    })
    byCampaign.set(r.campaign_id, list)
  }
  return (campaigns.data ?? []).map((c) => {
    const t = c.tenants as unknown as { name: string; dba: string | null } | null
    return {
      ...campaignCost(byCampaign.get(c.id) ?? [], daysByTenant.get(c.tenant_id) ?? new Map()),
      campaignId: c.id,
      campaignName: c.name,
      storeName: t?.dba?.trim() || t?.name || '—',
      startedAt: c.started_at as string,
      ratePerPart: String(c.rate_per_part ?? ''),
    }
  })
}
