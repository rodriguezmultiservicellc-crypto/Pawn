'use server'

/**
 * Settings → Online store → Websites (patches/0253, 0254). The OWNER (owner /
 * chain_admin, requireOwner) only — an API token is a login (rule 56:
 * integrations are owner powers, not permission keys). Service role after
 * the guard; every query is scoped to the active shop (rule 8). Audited,
 * never with the token: a new token is returned ONCE and only its SHA-256
 * is stored. The webhook's signing secret lives only in Vault and is
 * returned ONCE, when it is made.
 *
 * Websites add-on (patches/0257): adding a site, changing its style and
 * deleting it go through `changeSitesWithBilling` (src/lib/saas/addons-server.ts)
 * — the one path to the add-on items on the shop's Sol subscription. A change
 * that bills more is refused (`billing_required`, `addon_not_ready`,
 * `billing_unavailable`) and writes nothing; a removal is never refused.
 *
 * Sol's approval (patches/0265): a website starts WAITING for Sol. Only an
 * APPROVED site is billed (billing starts at approval — the superadmin's
 * Approve goes through changeSitesWithBilling) and only an approved site gets
 * a token. Adding, restyling or deleting a site that is not approved bills
 * nothing. "Ask Sol to go live" is requestApprovalAction.
 */

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requireOwner } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { setTenantSecret } from '@/lib/secrets/vault'
import { storefrontSecretKind, webhookUrlForAudit } from '@/lib/storefront/signing'
import {
  checkWebhookUrlHere,
  clearSiteWebhook,
  rotateSiteWebhookSecret,
  saveSiteWebhook,
  sendSiteDeletedPing,
  sendTestPing,
} from '@/lib/storefront/webhook-server'
import { cleanSiteInput, type SiteError, type SiteForm } from '@/lib/storefront/sites'
import { saveSiteAddresses, siteEnv } from '@/lib/storefront/site-addresses-server'
import { DEFAULT_SITE_PIECES, isSitePieces, type SitePieces } from '@/lib/storefront/pieces'
import { cleanSiteStyle, firstOfferedStyle, isStylePair, type SiteStyle } from '@/lib/storefront/styles'
import { loadStyleOptions } from '@/lib/storefront/styles-server'
import { changeSitesWithBilling, type BillingRefusal } from '@/lib/saas/addons-server'
import { nextSites } from '@/lib/saas/addons'
import { makeStorefrontToken } from '@/lib/storefront/tokens'
import { STOREFRONT_LIMITS } from '@/lib/storefront/validation'
import { notifySolOfApprovalRequest } from '@/lib/storefront/approval-server'
import { createBuilderWebsite, retryBuilderWebsite, type BuildView } from '@/lib/storefront/builder-server'
import { builderLanguage } from '@/lib/storefront/builder'

const PATH = '/settings/store/websites'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type WebsiteError =
  | SiteError
  | 'too_many_sites'
  | 'too_many_tokens'
  | 'not_found'
  | 'not_allowed'
  | 'generic'
  | 'bad_webhook_url'
  | 'no_webhook'
  /** Turned off for billing (rule 70): nothing is sent to it, a test included. */
  | 'site_suspended'
  | 'bad_style'
  | 'style_unavailable'
  | 'bad_pieces'
  /** Sol has not approved this website (patches/0265): no token. */
  | 'not_approved'
  // Websites add-on billing (changeSitesWithBilling): nothing was written.
  | BillingRefusal
  // "Create my website" (T-4, builder-server.ts).
  | 'catalog_off'
  | 'builder_exists'
  | 'build_in_progress'
  | 'already_built'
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

/** The trigger of 0257 refused the pair: it is not (or no longer) a live pair of the catalog. */
function isStyleUnknown(e: { message?: string } | null | undefined): boolean {
  return !!e?.message?.includes('storefront_style_unknown')
}

/**
 * Add or edit a website. `style` is taken only when ADDING (null = the first
 * style offered, Luxe · Noir while the catalog has it); an existing site's
 * style changes through saveSiteStyleAction. The pair must be one the shop may
 * choose now (isStylePair over loadStyleOptions); the database checks it again.
 */
export async function saveSiteAction(
  form: SiteForm,
  siteId: string | null,
  style: SiteStyle | null = null,
  /** Adding only: which pieces it shows (null = every public piece). */
  pieces: SitePieces | null = null,
): Promise<{ ok: true; id: string } | Fail> {
  const who = await ownerWithRetail()
  if (!who) return { ok: false, error: 'not_allowed' }
  if (siteId !== null && (typeof siteId !== 'string' || !UUID_RE.test(siteId))) return { ok: false, error: 'not_found' }
  const clean = cleanSiteInput(formOf(form), siteEnv())
  if (!clean.ok) return clean
  if (pieces !== null && !isSitePieces(pieces)) return { ok: false, error: 'bad_pieces' }
  let pickedStyle: SiteStyle | null = null
  if (!siteId) {
    const options = await loadStyleOptions(who.tenantId)
    const asked = style === null ? firstOfferedStyle(options) : cleanSiteStyle(style)
    if (!asked) return { ok: false, error: style === null ? 'style_unavailable' : 'bad_style' }
    if (!isStylePair(options, asked.style, asked.color)) return { ok: false, error: 'style_unavailable' }
    pickedStyle = asked
  }
  const row = {
    name: clean.value.name,
    hosts: clean.value.hosts,
    order_page_template: clean.value.orderPageTemplate,
    product_page_template: clean.value.productPageTemplate,
  }
  const admin = createAdminClient()

  if (siteId) {
    // The same writer as the website's own PUT /api/storefront/v1/site.
    const { name, ...addresses } = clean.value
    const saved = await saveSiteAddresses({ tenantId: who.tenantId, siteId, value: addresses, name })
    if (!saved.ok) return saved
    await logAudit({
      tenantId: who.tenantId,
      userId: who.userId,
      action: 'storefront_site_save',
      tableName: 'storefront_sites',
      recordId: siteId,
      changes: row,
    })
    revalidatePath(PATH)
    return { ok: true, id: siteId }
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
  if (!pickedStyle) return { ok: false, error: 'bad_style' }
  const styleCols = { style: pickedStyle.style, style_variation: pickedStyle.color }
  // Billing first when the site is billed (Stripe takes the item, then the
  // site is written); a refusal writes nothing.
  const result = await changeSitesWithBilling({
    tenantId: who.tenantId,
    actorId: who.userId,
    reason: 'site_add',
    // A new website WAITS for Sol's approval (patches/0265): it is billed from
    // approval, so adding it changes nothing on the bill.
    next: (sites) => [...sites],
    write: async (): Promise<{ ok: true; id: string } | Fail> => {
      const { data, error } = await admin
        .from('storefront_sites')
        .insert({ ...row, ...styleCols, pieces: pieces ?? DEFAULT_SITE_PIECES, tenant_id: who.tenantId, created_by: who.userId })
        .select('id')
        .single()
      if (error || !data) {
        if (isStyleUnknown(error)) return { ok: false, error: 'style_unavailable' }
        console.error('[settings.websites] add', error?.message)
        return { ok: false, error: 'generic' }
      }
      return { ok: true, id: data.id }
    },
  })
  if (!result.ok) return result
  await logAudit({
    tenantId: who.tenantId,
    userId: who.userId,
    action: 'storefront_site_save',
    tableName: 'storefront_sites',
    recordId: result.id,
    changes: { created: true, ...row, ...styleCols, pieces: pieces ?? DEFAULT_SITE_PIECES },
  })
  revalidatePath(PATH)
  return { ok: true, id: result.id }
}

/**
 * The website's style and color (patches/0256, 0257): a pair the shop may
 * choose now (isStylePair over loadStyleOptions — the database's trigger
 * refuses anything else too, `storefront_style_unknown`). A change sends
 * shop.changed to that site (trigger); saving the same pair writes nothing —
 * so a site on a style the catalog removed keeps it until it leaves it.
 */
export async function saveSiteStyleAction(
  siteId: string,
  raw: SiteStyle,
): Promise<{ ok: true; changed: boolean } | Fail> {
  const who = await ownerWithRetail()
  if (!who) return { ok: false, error: 'not_allowed' }
  if (typeof siteId !== 'string' || !UUID_RE.test(siteId)) return { ok: false, error: 'not_found' }
  const picked = cleanSiteStyle(raw)
  if (!picked) return { ok: false, error: 'bad_style' }
  const admin = createAdminClient()
  const { data: site, error: rErr } = await admin
    .from('storefront_sites')
    .select('id, style, style_variation, approval')
    .eq('id', siteId)
    .eq('tenant_id', who.tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (rErr) {
    console.error('[settings.websites] style read', rErr.message)
    return { ok: false, error: 'generic' }
  }
  if (!site) return { ok: false, error: 'not_found' }
  if (site.style === picked.style && site.style_variation === picked.color) return { ok: true, changed: false }
  if (!isStylePair(await loadStyleOptions(who.tenantId), picked.style, picked.color)) {
    return { ok: false, error: 'style_unavailable' }
  }
  // A premium style is billed from the next bill (Stripe first); leaving one
  // writes the site first and removes its item after — never refused.
  const result = await changeSitesWithBilling({
    tenantId: who.tenantId,
    actorId: who.userId,
    reason: 'site_style',
    // Only an approved site is billed (patches/0265).
    next: (sites) => (site.approval === 'approved' ? nextSites.restyled(sites, site.style, picked.style) : [...sites]),
    write: async (): Promise<{ ok: true } | Fail> => {
      const { data, error } = await admin
        .from('storefront_sites')
        .update({ style: picked.style, style_variation: picked.color })
        .eq('id', site.id)
        .eq('tenant_id', who.tenantId)
        .is('deleted_at', null)
        .select('id')
        .maybeSingle()
      if (error) {
        if (isStyleUnknown(error)) return { ok: false, error: 'style_unavailable' }
        console.error('[settings.websites] style save', error.message)
        return { ok: false, error: 'generic' }
      }
      return data ? { ok: true } : { ok: false, error: 'not_found' }
    },
  })
  if (!result.ok) return result
  await logAudit({
    tenantId: who.tenantId,
    userId: who.userId,
    action: 'storefront_site_style',
    tableName: 'storefront_sites',
    recordId: site.id,
    changes: {
      old: { style: site.style, color: site.style_variation },
      new: { style: picked.style, color: picked.color },
    },
  })
  revalidatePath(PATH)
  return { ok: true, changed: true }
}

/**
 * Which pieces the website shows (patches/0259): every public piece, or only
 * those with a photo. The database applies it on every read and sell path of
 * the Storefront API; a change sends shop.changed to that site and moves its
 * updated_at (GET /shop) — both by the database. Nothing is billed. Saving the
 * same choice writes nothing.
 */
export async function saveSitePiecesAction(
  siteId: string,
  raw: SitePieces,
): Promise<{ ok: true; changed: boolean } | Fail> {
  const who = await ownerWithRetail()
  if (!who) return { ok: false, error: 'not_allowed' }
  if (typeof siteId !== 'string' || !UUID_RE.test(siteId)) return { ok: false, error: 'not_found' }
  if (!isSitePieces(raw)) return { ok: false, error: 'bad_pieces' }
  const admin = createAdminClient()
  const { data: site, error: rErr } = await admin
    .from('storefront_sites')
    .select('id, pieces')
    .eq('id', siteId)
    .eq('tenant_id', who.tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (rErr) {
    console.error('[settings.websites] pieces read', rErr.message)
    return { ok: false, error: 'generic' }
  }
  if (!site) return { ok: false, error: 'not_found' }
  if (site.pieces === raw) return { ok: true, changed: false }
  const { data, error } = await admin
    .from('storefront_sites')
    .update({ pieces: raw })
    .eq('id', site.id)
    .eq('tenant_id', who.tenantId)
    .is('deleted_at', null)
    .select('id')
    .maybeSingle()
  if (error) {
    console.error('[settings.websites] pieces save', error.message)
    return { ok: false, error: 'generic' }
  }
  if (!data) return { ok: false, error: 'not_found' }
  await logAudit({
    tenantId: who.tenantId,
    userId: who.userId,
    action: 'storefront_site_pieces',
    tableName: 'storefront_sites',
    recordId: site.id,
    changes: { old: site.pieces, new: raw },
  })
  revalidatePath(PATH)
  return { ok: true, changed: true }
}

/**
 * "Create my website" (T-4; patches/0268-0269): Sol's own builder (Tocoloro)
 * builds the store a website. Same gate as adding a website (owner /
 * chain_admin, retail). The website is APPROVED at creation and billed like
 * one (the first is included; billing refusals as the add form). Its token
 * is made on the server and sent ONLY to the builder — this action never
 * returns it. `build` null = the website was made but the call did not start
 * (the card offers Try again). `language` = the owner's screen language.
 */
export async function createMyWebsiteAction(
  style: SiteStyle | null,
  pieces: SitePieces,
  language: string,
): Promise<{ ok: true; siteId: string; build: BuildView | null } | Fail> {
  const who = await ownerWithRetail()
  if (!who) return { ok: false, error: 'not_allowed' }
  if (!isSitePieces(pieces)) return { ok: false, error: 'bad_pieces' }
  const r = await createBuilderWebsite({
    tenantId: who.tenantId,
    userId: who.userId,
    style,
    pieces,
    language: builderLanguage(language),
  })
  revalidatePath(PATH)
  return r
}

/** "Try again": the same call with a NEW token (only hashes are stored, so the old one cannot be resent). */
export async function retryMyWebsiteAction(
  siteId: string,
  language: string,
): Promise<{ ok: true; build: BuildView } | Fail> {
  const who = await ownerWithRetail()
  if (!who) return { ok: false, error: 'not_allowed' }
  if (!isSiteId(siteId)) return { ok: false, error: 'not_found' }
  const r = await retryBuilderWebsite({
    tenantId: who.tenantId,
    userId: who.userId,
    siteId,
    language: builderLanguage(language),
  })
  revalidatePath(PATH)
  return r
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
  const { data: site, error: rErr } = await admin
    .from('storefront_sites')
    .select('style, approval')
    .eq('id', siteId)
    .eq('tenant_id', who.tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (rErr) {
    console.error('[settings.websites] delete read', rErr.message)
    return { ok: false, error: 'generic' }
  }
  if (!site) return { ok: false, error: 'not_found' }
  // Removing bills less: the site goes first, then its add-on items are
  // lowered on Stripe (never refused; a Stripe failure is retried nightly).
  const result = await changeSitesWithBilling({
    tenantId: who.tenantId,
    actorId: who.userId,
    reason: 'site_delete',
    onlyRemoves: true,
    next: (sites) => (site.approval === 'approved' ? nextSites.removed(sites, site.style) : [...sites]),
    write: async (): Promise<{ ok: true; name: string } | Fail> => {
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
      return data ? { ok: true, name: data.name } : { ok: false, error: 'not_found' }
    },
  })
  if (!result.ok) return result
  const data = { name: result.name }
  // T-5: tell the website once, signed with its secret, before the secret goes.
  await sendSiteDeletedPing(who.tenantId, siteId)
  const { data: revoked, error: tErr } = await admin
    .from('storefront_tokens')
    .update({ revoked_by: who.userId })
    .eq('tenant_id', who.tenantId)
    .eq('site_id', siteId)
    .is('revoked_at', null)
    .select('token_hint')
  if (tErr) console.error('[settings.websites] delete: revoke tokens', tErr.message)
  // Its pings stop with the site (the cron gives up what was waiting); the
  // signing secret has nothing left to sign.
  const cleared = await setTenantSecret(who.tenantId, storefrontSecretKind(siteId), null)
  if (!cleared.ok) console.error('[settings.websites] delete: webhook secret', cleared.error)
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

/**
 * "Ask Sol to go live" (patches/0265): the website waits for the superadmin's
 * review on Admin > Website approvals. Sol's contact email is told once per
 * request (asking again while waiting changes nothing and sends nothing).
 * Owner / chain_admin only, like everything on this page.
 */
export async function requestApprovalAction(
  siteId: string,
): Promise<{ ok: true; state: 'requested' | 'already_requested' | 'approved' } | Fail> {
  const who = await ownerWithRetail()
  if (!who) return { ok: false, error: 'not_allowed' }
  if (!isSiteId(siteId)) return { ok: false, error: 'not_found' }
  const { data, error } = await createAdminClient().rpc('storefront_site_request_approval', {
    p_tenant_id: who.tenantId,
    p_site_id: siteId,
    p_actor: who.userId,
  })
  if (error) {
    if (error.message.includes('storefront_site_not_found')) return { ok: false, error: 'not_found' }
    console.error('[settings.websites] request approval', error.message)
    return { ok: false, error: 'generic' }
  }
  const state = data === 'requested' || data === 'already_requested' || data === 'approved' ? data : null
  if (!state) return { ok: false, error: 'generic' }
  if (state === 'requested') {
    await logAudit({
      tenantId: who.tenantId,
      userId: who.userId,
      action: 'storefront_site_approval_request',
      tableName: 'storefront_sites',
      recordId: siteId,
      changes: { approval: 'pending' },
    })
    // Never fails the request: the site is waiting on Sol's screen whatever the email did.
    await notifySolOfApprovalRequest({ tenantId: who.tenantId, siteId, askedBy: who.userId })
  }
  revalidatePath(PATH)
  return { ok: true, state }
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
    .select('id, approval')
    .eq('id', siteId)
    .eq('tenant_id', who.tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (sErr) {
    console.error('[settings.websites] token site', sErr.message)
    return { ok: false, error: 'generic' }
  }
  if (!site) return { ok: false, error: 'not_found' }
  // A live token only once Sol approved the website (patches/0265; the
  // database refuses it too).
  if (site.approval !== 'approved') return { ok: false, error: 'not_approved' }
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
    if (error?.message?.includes('storefront_token_site_not_approved')) return { ok: false, error: 'not_approved' }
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

// ---------------------------------------------------------------------------
// The webhook (patches/0254, 0260): where Sol sends its pings, and the secret
// that signs them. Everything goes through src/lib/storefront/webhook-server.ts
// — the same code the website's own PUT / DELETE /webhook uses.

const isSiteId = (siteId: unknown): siteId is string => typeof siteId === 'string' && UUID_RE.test(siteId)

/** Save the address. The FIRST time, a signing secret is made and returned ONCE. */
export async function saveWebhookAction(
  siteId: string,
  raw: string,
): Promise<{ ok: true; secret: string | null } | Fail> {
  const who = await ownerWithRetail()
  if (!who) return { ok: false, error: 'not_allowed' }
  const url = checkWebhookUrlHere(raw)
  if (!url) return { ok: false, error: 'bad_webhook_url' }
  if (!isSiteId(siteId)) return { ok: false, error: 'not_found' }
  const r = await saveSiteWebhook({ tenantId: who.tenantId, siteId, url, setBy: 'owner', secret: 'if_none' })
  if (!r.ok) return r
  await logAudit({
    tenantId: who.tenantId,
    userId: who.userId,
    action: 'storefront_webhook_save',
    tableName: 'storefront_sites',
    recordId: siteId,
    // No query string in the audit (it may carry a key of the site's).
    changes: {
      webhook_url: webhookUrlForAudit(url),
      previous: webhookUrlForAudit(r.previous),
      new_secret: !!r.secret,
    },
  })
  revalidatePath(PATH)
  return { ok: true, secret: r.secret }
}

/** A new signing secret, returned ONCE; the old one stops working at once. */
export async function newWebhookSecretAction(siteId: string): Promise<{ ok: true; secret: string } | Fail> {
  const who = await ownerWithRetail()
  if (!who) return { ok: false, error: 'not_allowed' }
  if (!isSiteId(siteId)) return { ok: false, error: 'not_found' }
  const r = await rotateSiteWebhookSecret(who.tenantId, siteId)
  if (!r.ok) return r
  await logAudit({
    tenantId: who.tenantId,
    userId: who.userId,
    action: 'storefront_webhook_secret',
    tableName: 'storefront_sites',
    recordId: siteId,
    changes: { rotated: true },
  })
  revalidatePath(PATH)
  return { ok: true, secret: r.secret }
}

/** No more pings: the address and the secret go; waiting pings are given up by the cron. */
export async function removeWebhookAction(siteId: string): Promise<{ ok: true } | Fail> {
  const who = await ownerWithRetail()
  if (!who) return { ok: false, error: 'not_allowed' }
  if (!isSiteId(siteId)) return { ok: false, error: 'not_found' }
  const r = await clearSiteWebhook(who.tenantId, siteId)
  if (!r.ok) return r
  await logAudit({
    tenantId: who.tenantId,
    userId: who.userId,
    action: 'storefront_webhook_save',
    tableName: 'storefront_sites',
    recordId: siteId,
    changes: { webhook_url: null, previous: webhookUrlForAudit(r.previous) },
  })
  revalidatePath(PATH)
  return { ok: true }
}

/**
 * Sends a signed shop.changed now (harmless: "read the shop again") and says
 * what the site answered (sendTestPing: the cron's own path).
 */
export async function testWebhookAction(
  siteId: string,
): Promise<{ ok: true; status: number | null; refused: boolean } | Fail> {
  const who = await ownerWithRetail()
  if (!who) return { ok: false, error: 'not_allowed' }
  if (!isSiteId(siteId)) return { ok: false, error: 'not_found' }
  const { data: site, error } = await createAdminClient()
    .from('storefront_sites')
    .select('id')
    .eq('id', siteId)
    .eq('tenant_id', who.tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (error) throw new Error(`storefront_sites: ${error.message}`)
  if (!site) return { ok: false, error: 'not_found' }
  return sendTestPing(site.id, 'shop.changed')
}
