import 'server-only'

/**
 * Firearm buyer check-in — reads and writes (patches/0298; rules and the
 * warning about what this is NOT in ./buyer-checkin.ts). `ffl_buyer_checkins`
 * has RLS on with NO policy: service role, called only after `fflContext()`
 * (staff) or with the link's code (the public page, which reaches ONLY the
 * row whose hash matches).
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import { dispatchMessage } from '@/lib/comms/dispatch'
import {
  CHECKIN_LINK_DAYS,
  buyerMayFill,
  checkinState,
  cleanAnswers,
  hashCheckinToken,
  isCheckinToken,
  newCheckinToken,
  pastKeepWindow,
  storedAnswers,
  type AnswerField,
  type BuyerAnswers,
  type CheckinState,
} from './buyer-checkin'

type Admin = ReturnType<typeof createAdminClient>

/** The address of a check-in link, on Sol's own site. null = this server has no public address. */
export function checkinUrl(token: string): string | null {
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? '').trim().replace(/\/$/, '')
  return /^https?:\/\/[a-z0-9.:-]+$/i.test(base) ? `${base}/f/${token}` : null
}

export type CustomerCheckin = {
  id: string
  state: CheckinState
  emailedTo: string | null
  createdAt: string
  expiresAt: string
  submittedAt: string | null
  /** The buyer's details while the link is `submitted`; null otherwise. */
  answers: BuyerAnswers | null
}

/** The customer's latest check-in link, if any. A failed read throws. */
export async function loadCustomerCheckin(tenantId: string, customerId: string, admin: Admin = createAdminClient()): Promise<CustomerCheckin | null> {
  const { data, error } = await admin
    .from('ffl_buyer_checkins')
    .select('id, status, emailed_to, created_at, expires_at, submitted_at, answers')
    .eq('tenant_id', tenantId)
    .eq('customer_id', customerId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw new Error(`buyer check-in: ${error.message}`)
  if (!data) return null
  const now = new Date().toISOString()
  let row = data
  // Answers are not kept past the window: closing the link clears them.
  if (row.answers && pastKeepWindow(row.created_at, now)) {
    await admin.from('ffl_buyer_checkins').update({ status: 'closed', closed_at: now }).eq('id', row.id)
    row = { ...row, status: 'closed', answers: null }
  }
  const state = checkinState({ status: row.status, expires_at: row.expires_at }, now)
  return {
    id: row.id,
    state,
    emailedTo: row.emailed_to,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    submittedAt: row.submitted_at,
    answers: state === 'submitted' ? storedAnswers(row.answers) : null,
  }
}

/**
 * A new link for the customer. Any link of theirs still open is cancelled
 * first (one live link per customer). The code is returned ONCE — only its
 * hash is stored.
 */
export async function createCheckin(args: {
  tenantId: string
  customerId: string
  language: 'en' | 'es'
  userId: string
}): Promise<{ ok: true; id: string; token: string } | { ok: false }> {
  const admin = createAdminClient()
  const now = new Date()
  const { error: cErr } = await admin
    .from('ffl_buyer_checkins')
    .update({ status: 'cancelled', closed_at: now.toISOString(), closed_by: args.userId })
    .eq('tenant_id', args.tenantId)
    .eq('customer_id', args.customerId)
    .in('status', ['waiting', 'submitted'])
  if (cErr) {
    console.error('[buyer-checkin] cancel earlier', cErr.message)
    return { ok: false }
  }
  const { token, hash } = newCheckinToken()
  const { data, error } = await admin
    .from('ffl_buyer_checkins')
    .insert({
      tenant_id: args.tenantId,
      customer_id: args.customerId,
      token_hash: hash,
      language: args.language,
      created_by: args.userId,
      expires_at: new Date(now.getTime() + CHECKIN_LINK_DAYS * 86_400_000).toISOString(),
    })
    .select('id')
    .single()
  if (error || !data) {
    console.error('[buyer-checkin] create', error?.message)
    return { ok: false }
  }
  return { ok: true, id: data.id, token }
}

const EMAIL = {
  en: (shop: string, url: string) => ({
    subject: `${shop}: save time at the counter`,
    body: `Hello,

Before you come to ${shop}, you can enter your own details (name, address, date and place of birth, and a few more) from your phone or computer. It takes about two minutes and saves time at the counter:

${url}

This is NOT the federal firearms form (ATF Form 4473). You will complete and sign that form yourself, in person, at the store. We do not ask for your Social Security number here.

The link works for ${CHECKIN_LINK_DAYS} days. If you did not ask for it, ignore this email.

${shop}`,
  }),
  es: (shop: string, url: string) => ({
    subject: `${shop}: ahorre tiempo en el mostrador`,
    body: `Hola:

Antes de venir a ${shop}, puede escribir sus propios datos (nombre, dirección, fecha y lugar de nacimiento, y algunos más) desde su teléfono o computadora. Toma unos dos minutos y ahorra tiempo en el mostrador:

${url}

Esto NO es el formulario federal de armas de fuego (ATF Form 4473). Ese formulario lo completará y firmará usted mismo, en persona, en la tienda. Aquí no le pedimos su número de Seguro Social.

El enlace funciona durante ${CHECKIN_LINK_DAYS} días. Si usted no lo pidió, ignore este correo.

${shop}`,
  }),
}

export type EmailLinkOutcome = 'sent' | 'no_email' | 'not_set_up' | 'failed'

/** Email the link to the customer through the store's own email (dispatchMessage, rule 39). */
export async function emailCheckinLink(args: {
  tenantId: string
  customerId: string
  checkinId: string
  token: string
  language: 'en' | 'es'
  shopName: string
  email: string | null
}): Promise<EmailLinkOutcome> {
  if (!args.email) return 'no_email'
  const url = checkinUrl(args.token)
  if (!url) return 'failed'
  const words = EMAIL[args.language](args.shopName, url)
  const res = await dispatchMessage({
    tenantId: args.tenantId,
    customerId: args.customerId,
    kind: 'ffl_buyer_link',
    automatic: false,
    channelOverride: 'email',
    typed: { subject: words.subject, body: words.body },
  })
  if (!res.ok) {
    if (res.reason === 'no_destination') return 'no_email'
    if (res.reason === 'not_configured') return 'not_set_up'
    console.error('[buyer-checkin] email', res.reason, res.error)
    return 'failed'
  }
  const { error } = await createAdminClient().from('ffl_buyer_checkins').update({ emailed_to: args.email.slice(0, 200) }).eq('id', args.checkinId)
  if (error) console.error('[buyer-checkin] emailed_to', error.message)
  return 'sent'
}

/** Staff are done with it: the answers are cleared (guard trigger) and the link is dead. */
export async function closeCheckin(tenantId: string, id: string, userId: string, as: 'closed' | 'cancelled'): Promise<boolean> {
  const { data, error } = await createAdminClient()
    .from('ffl_buyer_checkins')
    .update({ status: as, closed_at: new Date().toISOString(), closed_by: userId })
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .in('status', ['waiting', 'submitted'])
    .select('id')
  if (error) {
    console.error('[buyer-checkin] close', error.message)
    return false
  }
  return (data ?? []).length > 0
}

// ── The public page (the link's code is the only key) ───────────────────

export type PublicCheckin = {
  shopName: string
  language: 'en' | 'es'
  mayFill: boolean
  submitted: boolean
  /** What the buyer sent before (to correct), while the link is open. */
  answers: BuyerAnswers | null
}

async function rowByToken(admin: Admin, token: string) {
  if (!isCheckinToken(token)) return null
  const { data, error } = await admin
    .from('ffl_buyer_checkins')
    .select('id, tenant_id, language, status, expires_at, answers, tenants!inner(name, dba, timezone, is_active, has_firearms, deleted_at)')
    .eq('token_hash', hashCheckinToken(token))
    .maybeSingle()
  if (error) throw new Error(`buyer check-in token: ${error.message}`)
  if (!data) return null
  const shop = data.tenants as unknown as { name: string; dba: string | null; timezone: string | null; is_active: boolean; has_firearms: boolean; deleted_at: string | null }
  if (!shop.is_active || shop.deleted_at || !shop.has_firearms) return null
  return { row: data, shop }
}

/** What the link's page shows. null = no such link (a generic "not found"). */
export async function loadPublicCheckin(token: string): Promise<PublicCheckin | null> {
  const found = await rowByToken(createAdminClient(), token)
  if (!found) return null
  const { row, shop } = found
  const mayFill = buyerMayFill({ status: row.status, expires_at: row.expires_at }, new Date().toISOString())
  return {
    shopName: shop.dba?.trim() || shop.name,
    language: row.language === 'es' ? 'es' : 'en',
    mayFill,
    submitted: row.status === 'submitted',
    answers: mayFill ? storedAnswers(row.answers) : null,
  }
}

export type SubmitOutcome = { ok: true } | { ok: false; error: 'not_found' | 'closed' | 'invalid' | 'failed'; fields?: AnswerField[] }

/** The buyer sends (or corrects) their details. Checked again here; written only while the link is open. */
export async function submitPublicCheckin(token: string, raw: unknown): Promise<SubmitOutcome> {
  const admin = createAdminClient()
  let found: Awaited<ReturnType<typeof rowByToken>>
  try {
    found = await rowByToken(admin, token)
  } catch (e) {
    console.error('[buyer-checkin] submit read', e instanceof Error ? e.message : e)
    return { ok: false, error: 'failed' }
  }
  if (!found) return { ok: false, error: 'not_found' }
  const { row, shop } = found
  const now = new Date().toISOString()
  if (!buyerMayFill({ status: row.status, expires_at: row.expires_at }, now)) return { ok: false, error: 'closed' }
  const cleaned = cleanAnswers(raw, todayInTimezone(shop.timezone || 'America/New_York'))
  if (!cleaned.ok) return { ok: false, error: 'invalid', fields: cleaned.fields }
  const { data, error } = await admin
    .from('ffl_buyer_checkins')
    .update({ status: 'submitted', answers: cleaned.answers, submitted_at: now })
    .eq('id', row.id)
    .in('status', ['waiting', 'submitted'])
    .select('id')
  if (error) {
    console.error('[buyer-checkin] submit write', error.message)
    return { ok: false, error: 'failed' }
  }
  return (data ?? []).length > 0 ? { ok: true } : { ok: false, error: 'closed' }
}
