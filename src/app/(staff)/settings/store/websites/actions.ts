'use server'

/**
 * Settings → Online store → Websites (patches/0253). The OWNER (owner /
 * chain_admin, requireOwner) only — an API token is a login (rule 56:
 * integrations are owner powers, not permission keys). Service role after
 * the guard; every query is scoped to the active shop (rule 8). Audited,
 * never with the token: a new token is returned ONCE and only its SHA-256
 * is stored.
 */

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requireOwner } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { cleanSiteInput, type SiteError, type SiteForm } from '@/lib/storefront/sites'
import { makeStorefrontToken } from '@/lib/storefront/tokens'
import { STOREFRONT_LIMITS } from '@/lib/storefront/validation'

const PATH = '/settings/store/websites'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type WebsiteError = SiteError | 'too_many_sites' | 'too_many_tokens' | 'not_found' | 'not_allowed' | 'generic'
type Fail = { ok: false; error: WebsiteError }

async function ownerWithRetail(): Promise<{ tenantId: string; userId: string } | null> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { userId } = await requireOwner(ctx.tenantId)
  const { data: t, error } = await createAdminClient()
    .from('tenants')
    .select('has_retail')
    .eq('id', ctx.tenantId)
    .maybeSingle()
  if (error) throw new Error(`tenants: ${error.message}`)
  return t?.has_retail ? { tenantId: ctx.tenantId, userId } : null
}

/** What the browser sent, as strings (a server action's input is not trusted). */
function formOf(raw: unknown): SiteForm {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  return {
    name: str(r.name),
    hosts: str(r.hosts),
    orderPageTemplate: str(r.orderPageTemplate),
    productPageTemplate: str(r.productPageTemplate),
  }
}

export async function saveSiteAction(
  form: SiteForm,
  siteId: string | null,
): Promise<{ ok: true; id: string } | Fail> {
  const who = await ownerWithRetail()
  if (!who) return { ok: false, error: 'not_allowed' }
  if (siteId !== null && (typeof siteId !== 'string' || !UUID_RE.test(siteId))) return { ok: false, error: 'not_found' }
  const clean = cleanSiteInput(formOf(form), {
    appUrl: process.env.NEXT_PUBLIC_APP_URL,
    baseDomain: process.env.NEXT_PUBLIC_BASE_DOMAIN,
  })
  if (!clean.ok) return clean
  const row = {
    name: clean.value.name,
    hosts: clean.value.hosts,
    order_page_template: clean.value.orderPageTemplate,
    product_page_template: clean.value.productPageTemplate,
  }
  const admin = createAdminClient()

  if (siteId) {
    const { data, error } = await admin
      .from('storefront_sites')
      .update(row)
      .eq('id', siteId)
      .eq('tenant_id', who.tenantId)
      .is('deleted_at', null)
      .select('id')
      .maybeSingle()
    if (error) {
      console.error('[settings.websites] save', error.message)
      return { ok: false, error: 'generic' }
    }
    if (!data) return { ok: false, error: 'not_found' }
    await logAudit({
      tenantId: who.tenantId,
      userId: who.userId,
      action: 'storefront_site_save',
      tableName: 'storefront_sites',
      recordId: data.id,
      changes: row,
    })
    revalidatePath(PATH)
    return { ok: true, id: data.id }
  }

  const { count, error: cErr } = await admin
    .from('storefront_sites')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', who.tenantId)
    .is('deleted_at', null)
  if (cErr) {
    console.error('[settings.websites] count', cErr.message)
    return { ok: false, error: 'generic' }
  }
  if ((count ?? 0) >= STOREFRONT_LIMITS.sitesPerShop) return { ok: false, error: 'too_many_sites' }
  const { data, error } = await admin
    .from('storefront_sites')
    .insert({ ...row, tenant_id: who.tenantId, created_by: who.userId })
    .select('id')
    .single()
  if (error || !data) {
    console.error('[settings.websites] add', error?.message)
    return { ok: false, error: 'generic' }
  }
  await logAudit({
    tenantId: who.tenantId,
    userId: who.userId,
    action: 'storefront_site_save',
    tableName: 'storefront_sites',
    recordId: data.id,
    changes: { created: true, ...row },
  })
  revalidatePath(PATH)
  return { ok: true, id: data.id }
}

/**
 * Soft delete. The site goes first: storefront_authenticate() refuses a
 * token of a deleted site at once, so its tokens stop working even if
 * revoking them below fails. Then its live tokens are revoked.
 */
export async function deleteSiteAction(siteId: string): Promise<{ ok: true } | Fail> {
  const who = await ownerWithRetail()
  if (!who) return { ok: false, error: 'not_allowed' }
  if (typeof siteId !== 'string' || !UUID_RE.test(siteId)) return { ok: false, error: 'not_found' }
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('storefront_sites')
    .update({ deleted_by: who.userId })
    .eq('id', siteId)
    .eq('tenant_id', who.tenantId)
    .is('deleted_at', null)
    .select('id, name')
    .maybeSingle()
  if (error) {
    console.error('[settings.websites] delete', error.message)
    return { ok: false, error: 'generic' }
  }
  if (!data) return { ok: false, error: 'not_found' }
  const { data: revoked, error: tErr } = await admin
    .from('storefront_tokens')
    .update({ revoked_by: who.userId })
    .eq('tenant_id', who.tenantId)
    .eq('site_id', siteId)
    .is('revoked_at', null)
    .select('token_hint')
  if (tErr) console.error('[settings.websites] delete: revoke tokens', tErr.message)
  await logAudit({
    tenantId: who.tenantId,
    userId: who.userId,
    action: 'storefront_site_delete',
    tableName: 'storefront_sites',
    recordId: siteId,
    changes: { name: data.name, tokens_revoked: (revoked ?? []).map((k) => k.token_hint) },
  })
  revalidatePath(PATH)
  return { ok: true }
}

/** A new token, returned ONCE; the database keeps only its hash and last 4 characters. */
export async function createTokenAction(
  siteId: string,
): Promise<{ ok: true; token: string; hint: string } | Fail> {
  const who = await ownerWithRetail()
  if (!who) return { ok: false, error: 'not_allowed' }
  if (typeof siteId !== 'string' || !UUID_RE.test(siteId)) return { ok: false, error: 'not_found' }
  const admin = createAdminClient()
  const { data: site, error: sErr } = await admin
    .from('storefront_sites')
    .select('id')
    .eq('id', siteId)
    .eq('tenant_id', who.tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (sErr) {
    console.error('[settings.websites] token site', sErr.message)
    return { ok: false, error: 'generic' }
  }
  if (!site) return { ok: false, error: 'not_found' }
  const { count, error: cErr } = await admin
    .from('storefront_tokens')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', who.tenantId)
    .eq('site_id', siteId)
    .is('revoked_at', null)
  if (cErr) {
    console.error('[settings.websites] token count', cErr.message)
    return { ok: false, error: 'generic' }
  }
  if ((count ?? 0) >= STOREFRONT_LIMITS.tokensPerSite) return { ok: false, error: 'too_many_tokens' }

  const made = makeStorefrontToken()
  const { data, error } = await admin
    .from('storefront_tokens')
    .insert({
      tenant_id: who.tenantId,
      site_id: siteId,
      token_hash: made.hash,
      token_hint: made.hint,
      created_by: who.userId,
    })
    .select('id')
    .single()
  if (error || !data) {
    console.error('[settings.websites] token', error?.message)
    return { ok: false, error: 'generic' }
  }
  await logAudit({
    tenantId: who.tenantId,
    userId: who.userId,
    action: 'storefront_token_create',
    tableName: 'storefront_tokens',
    recordId: data.id,
    changes: { site_id: siteId, hint: made.hint },
  })
  revalidatePath(PATH)
  return { ok: true, token: made.token, hint: made.hint }
}

export async function revokeTokenAction(tokenId: string): Promise<{ ok: true } | Fail> {
  const who = await ownerWithRetail()
  if (!who) return { ok: false, error: 'not_allowed' }
  if (typeof tokenId !== 'string' || !UUID_RE.test(tokenId)) return { ok: false, error: 'not_found' }
  const { data, error } = await createAdminClient()
    .from('storefront_tokens')
    .update({ revoked_by: who.userId })
    .eq('id', tokenId)
    .eq('tenant_id', who.tenantId)
    .is('revoked_at', null)
    .select('id, site_id, token_hint')
    .maybeSingle()
  if (error) {
    console.error('[settings.websites] revoke', error.message)
    return { ok: false, error: 'generic' }
  }
  if (!data) return { ok: false, error: 'not_found' }
  await logAudit({
    tenantId: who.tenantId,
    userId: who.userId,
    action: 'storefront_token_revoke',
    tableName: 'storefront_tokens',
    recordId: tokenId,
    changes: { site_id: data.site_id, hint: data.token_hint },
  })
  revalidatePath(PATH)
  return { ok: true }
}
