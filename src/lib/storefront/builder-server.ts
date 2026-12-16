import 'server-only'

/**
 * "Create my website" (T-4; patches/0268-0269) — the server side. Called by
 * the Websites settings actions AFTER requireOwner (owner / chain_admin, the
 * same gate as adding a website). Service role; every query is scoped to the
 * shop.
 *
 * createBuilderWebsite: the website (storefront_site_create_builder — origin
 * 'builder', APPROVED at creation, so billed like an approved site: through
 * changeSitesWithBilling first, rule 70) → its pieces choice → the call.
 * retryBuilderWebsite: "Try again" on a website whose call did not build it.
 *
 * The call (sendBuild): claim it (builder_result 'sending' — a second press
 * while it runs is refused), make a NEW live token (only its SHA-256 is
 * stored, so a retry cannot resend the old one), POST it to Tocoloro, keep
 * the answer. The token is in that request only — never returned, logged or
 * audited. What happens to the tokens follows what the answer says Tocoloro
 * holds (readBuildAnswer):
 *   201 created  → it holds the new token: every OTHER live token of the
 *                  site is revoked.
 *   200 exists   → it already had the site, maybe with an earlier token:
 *                  nothing is revoked.
 *   refused      → it kept nothing: the token just sent is revoked.
 *   unknown      → (timeout, network, an answer not in the contract) it may
 *                  hold it: kept. A later retry at the 2-token limit revokes
 *                  the OLDEST first.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { changeSitesWithBilling, type BillingRefusal } from '@/lib/saas/addons-server'
import { nextSites } from '@/lib/saas/addons'
import { makeStorefrontToken } from './tokens'
import { defaultSiteName } from './sites'
import { STOREFRONT_LIMITS } from './validation'
import { DEFAULT_SITE_PIECES, type SitePieces } from './pieces'
import { cleanSiteStyle, firstOfferedStyle, isStylePair, type SiteStyle } from './styles'
import { loadStyleOptions } from './styles-server'
import {
  BUILDER_TIMEOUT_MS,
  buildStartVerdict,
  builderStartAddresses,
  readBuildAnswer,
  tocoloroApiBase,
  type BuildAnswer,
  type BuilderLanguage,
  type BuildResult,
} from './builder'

export type BuilderError =
  | 'not_allowed'
  | 'not_found'
  | 'generic'
  | 'too_many_sites'
  | 'bad_style'
  | 'style_unavailable'
  | 'bad_pieces'
  /** The store's public catalog is off (or it has no web address yet): the builder reads it. */
  | 'catalog_off'
  /** The store already has its builder website (a double click, or another tab). */
  | 'builder_exists'
  /** Another press is still waiting for the builder's answer. */
  | 'build_in_progress'
  /** The website is already built: nothing to try again. */
  | 'already_built'
  | BillingRefusal

export type BuildView = { result: BuildResult; url: string | null; address: 'live' | 'pending' | null }
type Fail = { ok: false; error: BuilderError }

const isStyleUnknown = (e: { message?: string } | null | undefined) => !!e?.message?.includes('storefront_style_unknown')
const isUniqueClash = (e: { code?: string; message?: string } | null | undefined) =>
  e?.code === '23505' || !!e?.message?.includes('storefront_sites_one_builder')

/** POST the token to Tocoloro. null = no answer read (timeout / network). Never logs the token. */
export async function postToBuilder(token: string, language: BuilderLanguage): Promise<{ status: number; body: unknown } | null> {
  const url = `${tocoloroApiBase(process.env.TOCOLORO_API_URL)}/api/sol/v1/sites`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), BUILDER_TIMEOUT_MS)
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ language }),
      redirect: 'manual',
      cache: 'no-store',
      signal: controller.signal,
    })
    let body: unknown = null
    try {
      const text = await res.text()
      body = text ? JSON.parse(text) : null
    } catch {
      body = null
    }
    return { status: res.status, body }
  } catch (e) {
    console.error('[storefront.builder] call', e instanceof Error ? e.name : 'error')
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** Make the website on the builder, then ask the builder to build it. */
export async function createBuilderWebsite(args: {
  tenantId: string
  userId: string
  /** null = the first style offered (as the add form). */
  style: SiteStyle | null
  pieces: SitePieces
  language: BuilderLanguage
}): Promise<{ ok: true; siteId: string; build: BuildView | null } | Fail> {
  const admin = createAdminClient()
  const { data: t, error: tErr } = await admin
    .from('tenants')
    .select('public_slug, public_catalog_enabled, has_retail, name, dba')
    .eq('id', args.tenantId)
    .maybeSingle()
  if (tErr) {
    console.error('[storefront.builder] tenant', tErr.message)
    return { ok: false, error: 'generic' }
  }
  if (!t?.has_retail) return { ok: false, error: 'not_allowed' }
  const start = t.public_catalog_enabled ? builderStartAddresses(t.public_slug) : null
  if (!start) return { ok: false, error: 'catalog_off' }

  const { data: existing, error: eErr } = await admin
    .from('storefront_sites')
    .select('id')
    .eq('tenant_id', args.tenantId)
    .eq('origin', 'builder')
    .is('deleted_at', null)
    .maybeSingle()
  if (eErr) {
    console.error('[storefront.builder] existing', eErr.message)
    return { ok: false, error: 'generic' }
  }
  if (existing) return { ok: false, error: 'builder_exists' }

  const { data: liveSites, error: cErr } = await admin
    .from('storefront_sites')
    .select('name')
    .eq('tenant_id', args.tenantId)
    .is('deleted_at', null)
  if (cErr) {
    console.error('[storefront.builder] count', cErr.message)
    return { ok: false, error: 'generic' }
  }
  if ((liveSites ?? []).length >= STOREFRONT_LIMITS.sitesPerShop) return { ok: false, error: 'too_many_sites' }
  // The shop's own name, like the add form (" 2"… when a website has it).
  const name = defaultSiteName(t, (liveSites ?? []).map((s) => s.name))

  const options = await loadStyleOptions(args.tenantId)
  const picked = args.style === null ? firstOfferedStyle(options) : cleanSiteStyle(args.style)
  if (!picked) return { ok: false, error: args.style === null ? 'style_unavailable' : 'bad_style' }
  if (!isStylePair(options, picked.style, picked.color)) return { ok: false, error: 'style_unavailable' }

  // Born APPROVED, so billed at once (rule 70): billing first when it bills
  // more — a refusal writes nothing. The store's first website is included.
  const made = await changeSitesWithBilling({
    tenantId: args.tenantId,
    actorId: args.userId,
    reason: 'site_add_builder',
    next: (sites) => nextSites.added(sites, picked.style),
    write: async (): Promise<{ ok: true; id: string } | Fail> => {
      const { data: id, error } = await admin.rpc('storefront_site_create_builder', {
        p_tenant_id: args.tenantId,
        p_actor: args.userId,
        p_name: name,
        // No addresses: the builder registers them itself through PUT /site
        // right after it builds the site (patches/0270-0271) — never guessed.
        p_hosts: [],
        p_order_template: '',
        p_product_template: '',
        p_style: picked.style,
        p_color: picked.color,
      })
      if (error || typeof id !== 'string') {
        if (isUniqueClash(error)) return { ok: false, error: 'builder_exists' }
        if (isStyleUnknown(error)) return { ok: false, error: 'style_unavailable' }
        console.error('[storefront.builder] create', error?.message)
        return { ok: false, error: 'generic' }
      }
      // Before the call: the builder reads the pieces right after it builds.
      if (args.pieces !== DEFAULT_SITE_PIECES) {
        const { error: pErr } = await admin
          .from('storefront_sites')
          .update({ pieces: args.pieces })
          .eq('id', id)
          .eq('tenant_id', args.tenantId)
        if (pErr) console.error('[storefront.builder] pieces', pErr.message)
      }
      return { ok: true, id }
    },
  })
  if (!made.ok) return made
  await logAudit({
    tenantId: args.tenantId,
    userId: args.userId,
    action: 'storefront_site_save',
    tableName: 'storefront_sites',
    recordId: made.id,
    changes: {
      created: true,
      origin: 'builder',
      name,
      style: picked.style,
      style_variation: picked.color,
      pieces: args.pieces,
    },
  })

  const sent = await sendBuild({ ...args, siteId: made.id, retry: false })
  if (!sent.ok) {
    // The website exists; only the call did not start (build null). The card offers Try again.
    return { ok: true, siteId: made.id, build: null }
  }
  return { ok: true, siteId: made.id, build: sent.build }
}

/** "Try again" on the store's builder website: a NEW token, the same call. */
export async function retryBuilderWebsite(args: {
  tenantId: string
  userId: string
  siteId: string
  language: BuilderLanguage
}): Promise<{ ok: true; build: BuildView } | Fail> {
  return sendBuild({ ...args, retry: true })
}

async function sendBuild(args: {
  tenantId: string
  userId: string
  siteId: string
  language: BuilderLanguage
  retry: boolean
}): Promise<{ ok: true; build: BuildView } | Fail> {
  const admin = createAdminClient()
  const { data: site, error: sErr } = await admin
    .from('storefront_sites')
    .select('id, builder_result, builder_result_at, builder_url, builder_address')
    .eq('id', args.siteId)
    .eq('tenant_id', args.tenantId)
    .eq('origin', 'builder')
    .is('deleted_at', null)
    .maybeSingle()
  if (sErr) {
    console.error('[storefront.builder] site', sErr.message)
    return { ok: false, error: 'generic' }
  }
  if (!site) return { ok: false, error: 'not_found' }
  const verdict = buildStartVerdict(site, new Date())
  if (verdict === 'already_built') return { ok: false, error: 'already_built' }
  if (verdict === 'in_progress') return { ok: false, error: 'build_in_progress' }

  // Claim the call: only if the row still holds what was just read.
  const claimAt = new Date().toISOString()
  let claim = admin
    .from('storefront_sites')
    .update({ builder_result: 'sending', builder_result_at: claimAt })
    .eq('id', site.id)
    .eq('tenant_id', args.tenantId)
    .is('deleted_at', null)
  claim = site.builder_result === null ? claim.is('builder_result', null) : claim.eq('builder_result', site.builder_result)
  claim = site.builder_result_at === null ? claim.is('builder_result_at', null) : claim.eq('builder_result_at', site.builder_result_at)
  const { data: claimed, error: clErr } = await claim.select('id').maybeSingle()
  if (clErr) {
    console.error('[storefront.builder] claim', clErr.message)
    return { ok: false, error: 'generic' }
  }
  if (!claimed) return { ok: false, error: 'build_in_progress' }

  // Make room for the new token: the oldest live one goes first (its call's
  // answer was never read — a newer call has been or is being made).
  const { data: live, error: lErr } = await admin
    .from('storefront_tokens')
    .select('id, token_hint, created_at')
    .eq('tenant_id', args.tenantId)
    .eq('site_id', site.id)
    .is('revoked_at', null)
    .order('created_at', { ascending: true })
  if (lErr) {
    console.error('[storefront.builder] tokens', lErr.message)
    await release(site.id, args.tenantId, claimAt)
    return { ok: false, error: 'generic' }
  }
  const liveTokens = live ?? []
  const revokedHints: string[] = []
  const freeUp = liveTokens.length - (STOREFRONT_LIMITS.tokensPerSite - 1)
  for (const k of liveTokens.slice(0, Math.max(0, freeUp))) {
    if (await revoke(k.id, args.tenantId, args.userId)) revokedHints.push(k.token_hint)
  }

  const made = makeStorefrontToken('live')
  const { data: tok, error: tErr } = await admin
    .from('storefront_tokens')
    .insert({
      tenant_id: args.tenantId,
      site_id: site.id,
      token_hash: made.hash,
      token_hint: made.hint,
      created_by: args.userId,
    })
    .select('id')
    .single()
  if (tErr || !tok) {
    console.error('[storefront.builder] token', tErr?.message)
    await release(site.id, args.tenantId, claimAt)
    return { ok: false, error: 'generic' }
  }
  await logAudit({
    tenantId: args.tenantId,
    userId: args.userId,
    action: 'storefront_token_create',
    tableName: 'storefront_tokens',
    recordId: tok.id,
    changes: { site_id: site.id, hint: made.hint, by: 'builder' },
  })

  const answer: BuildAnswer = readBuildAnswer(await postToBuilder(made.token, args.language))

  const build: BuildView =
    answer.kind === 'built'
      ? { result: answer.result, url: answer.url, address: answer.address }
      : { result: answer.result, url: site.builder_url ?? null, address: null }
  const { error: saveErr } = await admin
    .from('storefront_sites')
    .update({
      builder_result: build.result,
      builder_result_at: new Date().toISOString(),
      builder_address: build.address,
      builder_url: build.url,
    })
    .eq('id', site.id)
    .eq('tenant_id', args.tenantId)
  if (saveErr) console.error('[storefront.builder] result', saveErr.message)

  // Which tokens Tocoloro holds now (see the header).
  if (answer.kind === 'refused') {
    if (await revoke(tok.id, args.tenantId, args.userId)) revokedHints.push(made.hint)
  } else if (answer.kind === 'built' && answer.result === 'created') {
    const { data: others } = await admin
      .from('storefront_tokens')
      .select('id, token_hint')
      .eq('tenant_id', args.tenantId)
      .eq('site_id', site.id)
      .is('revoked_at', null)
    for (const k of others ?? []) {
      if (k.id !== tok.id && (await revoke(k.id, args.tenantId, args.userId))) revokedHints.push(k.token_hint)
    }
  }

  await logAudit({
    tenantId: args.tenantId,
    userId: args.userId,
    action: 'storefront_site_built',
    tableName: 'storefront_sites',
    recordId: site.id,
    changes: {
      site_id: site.id,
      result: build.result,
      url: build.url,
      address: build.address,
      retry: args.retry,
      token_hint: made.hint,
      tokens_revoked: revokedHints,
    },
  })
  return { ok: true, build }
}

async function revoke(tokenId: string, tenantId: string, userId: string): Promise<boolean> {
  const { data, error } = await createAdminClient()
    .from('storefront_tokens')
    .update({ revoked_by: userId })
    .eq('id', tokenId)
    .eq('tenant_id', tenantId)
    .is('revoked_at', null)
    .select('id')
    .maybeSingle()
  if (error) console.error('[storefront.builder] revoke', error.message)
  return !!data
}

/** The call never started: leave the row as "not built" so Try again works at once. */
async function release(siteId: string, tenantId: string, claimAt: string) {
  const { error } = await createAdminClient()
    .from('storefront_sites')
    .update({ builder_result: null, builder_result_at: null })
    .eq('id', siteId)
    .eq('tenant_id', tenantId)
    .eq('builder_result', 'sending')
    .eq('builder_result_at', claimAt)
  if (error) console.error('[storefront.builder] release', error.message)
}
