// src/app/(staff)/settings/integrations/google-reviews/actions.ts
'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { requireRoleInTenant } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { getTenantSecret, setTenantSecret } from '@/lib/secrets/vault'
import { searchPlaces } from '@/lib/google-reviews/client'
import {
  PLACE_LOOKUPS_PER_HOUR,
  placeSearchQuery,
  shopProfileGaps,
  type PlaceMatch,
  type ShopProfileGap,
} from '@/lib/google-reviews/place-query'
import { logAudit } from '@/lib/audit'
import { googleReviewsSettingsSchema } from '@/lib/validations/google-reviews'
import { refreshReviews } from '@/lib/google-reviews/cache'

const SETTINGS_ROLES = ['owner', 'chain_admin'] as const

export type UpdateGoogleReviewsSettingsState = {
  error?: string
  fieldErrors?: Record<string, string>
  ok?: boolean
}

export async function updateGoogleReviewsSettingsAction(
  _prev: UpdateGoogleReviewsSettingsState,
  formData: FormData,
): Promise<UpdateGoogleReviewsSettingsState> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')

  await requireRoleInTenant(ctx.tenantId, SETTINGS_ROLES)

  const parsed = googleReviewsSettingsSchema.safeParse({
    google_place_id: formData.get('google_place_id'),
    google_reviews_min_star_floor: formData.get('google_reviews_min_star_floor'),
    google_places_api_key: formData.get('google_places_api_key'),
  })
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {}
    for (const issue of parsed.error.issues) {
      const k = String(issue.path[0] ?? '')
      if (k && !fieldErrors[k]) fieldErrors[k] = issue.message
    }
    return { error: 'validation_failed', fieldErrors }
  }
  const v = parsed.data

  const admin = createAdminClient()

  const { data: prior } = await admin
    .from('settings')
    .select('google_place_id, google_reviews_min_star_floor')
    .eq('tenant_id', ctx.tenantId)
    .maybeSingle()

  const { error } = await admin
    .from('settings')
    .update({
      google_place_id: v.google_place_id,
      google_reviews_min_star_floor: v.google_reviews_min_star_floor,
    })
    .eq('tenant_id', ctx.tenantId)
  if (error) return { error: error.message }

  // API key secret-field semantics: blank = no change; '__CLEAR__' = clear;
  // any other non-empty value updates. Vault is the sole store.
  const apiKeyChange = v.google_places_api_key
  if (apiKeyChange !== undefined) {
    // A key that was not stored must not read as saved (nor go in the
    // audit row as changed).
    const r = await setTenantSecret(ctx.tenantId, 'google_places_api_key', apiKeyChange)
    if (!r.ok) return { error: r.error }
  }

  // If place_id was cleared, drop the cache row so /settings shows
  // "Not configured" cleanly.
  if (v.google_place_id === null && prior?.google_place_id) {
    await admin
      .from('tenant_google_reviews')
      .delete()
      .eq('tenant_id', ctx.tenantId)
  }

  await logAudit({
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    action: 'update',
    tableName: 'settings',
    recordId: ctx.tenantId,
    changes: {
      kind: 'google_reviews_settings',
      before: prior,
      after: {
        google_place_id: v.google_place_id,
        google_reviews_min_star_floor: v.google_reviews_min_star_floor,
        google_places_api_key_changed: apiKeyChange !== undefined,
      },
    },
  })

  revalidatePath('/settings/integrations')
  revalidatePath('/settings/integrations/google-reviews')
  return { ok: true }
}

/**
 * Toggle the per-review hide list. Operators use this to suppress an
 * individual review (profanity, off-topic, etc.) on the public widget
 * without raising the min-star floor for everyone.
 *
 * Hide is keyed on the Google review's `time` field — the closest
 * thing to a stable identifier (its publish time, unix seconds).
 */
export type ToggleHideReviewState = {
  ok?: boolean
  error?: string
}

export async function toggleHideReviewAction(
  _prev: ToggleHideReviewState,
  formData: FormData,
): Promise<ToggleHideReviewState> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')

  await requireRoleInTenant(ctx.tenantId, SETTINGS_ROLES)

  const rawTime = formData.get('time')
  const action = formData.get('action')
  const time = typeof rawTime === 'string' ? Number.parseInt(rawTime, 10) : NaN
  if (!Number.isFinite(time)) return { error: 'invalid_time' }
  if (action !== 'hide' && action !== 'unhide') return { error: 'invalid_action' }

  const admin = createAdminClient()

  const { data: prior } = await admin
    .from('settings')
    .select('google_reviews_hidden_review_times')
    .eq('tenant_id', ctx.tenantId)
    .maybeSingle()

  const current = prior?.google_reviews_hidden_review_times ?? []
  const next =
    action === 'hide'
      ? Array.from(new Set([...current, time]))
      : current.filter((t) => t !== time)

  const { error } = await admin
    .from('settings')
    .update({ google_reviews_hidden_review_times: next })
    .eq('tenant_id', ctx.tenantId)
  if (error) return { error: error.message }

  await logAudit({
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    action: 'update',
    tableName: 'settings',
    recordId: ctx.tenantId,
    changes: {
      kind: 'google_reviews_hidden_review_times',
      action,
      time,
      before: current,
      after: next,
    },
  })

  revalidatePath('/settings/integrations/google-reviews')
  // Public landing renders this filter — bust both ES and EN.
  revalidatePath('/s/[slug]', 'page')

  return { ok: true }
}

/**
 * "Find my shop": search Google with THIS shop's name + address (Settings >
 * General) and return up to 3 matches. It saves nothing — the owner picks a
 * match, which fills the Place ID field, then presses Save.
 */
export type FindPlaceState = {
  matches?: PlaceMatch[]
  error?: 'profile_incomplete' | 'rate_limited' | 'no_api_key' | 'no_match' | string
  gaps?: ShopProfileGap[]
}

export async function findGooglePlaceAction(
  _prev: FindPlaceState,
  _formData: FormData,
): Promise<FindPlaceState> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')

  await requireRoleInTenant(ctx.tenantId, SETTINGS_ROLES)

  const admin = createAdminClient()
  const { data: tenant } = await admin
    .from('tenants')
    .select('name, dba, address, city, state, zip')
    .eq('id', ctx.tenantId)
    .maybeSingle()
  if (!tenant) return { error: 'profile_incomplete', gaps: ['name', 'address'] }

  const gaps = shopProfileGaps(tenant)
  const query = placeSearchQuery(tenant)
  if (!query) return { error: 'profile_incomplete', gaps }

  // 5 lookups per shop per rolling hour — every lookup is an audit row.
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString()
  const { count } = await admin
    .from('audit_log')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', ctx.tenantId)
    .eq('action', 'google_place_lookup')
    .gte('created_at', since)
  if ((count ?? 0) >= PLACE_LOOKUPS_PER_HOUR) return { error: 'rate_limited' }

  // Same key as the reviews sync: the shop's own key, else the platform's.
  const apiKey =
    (await getTenantSecret(ctx.tenantId, 'google_places_api_key')) ??
    process.env.GOOGLE_PLACES_API_KEY ??
    ''
  if (!apiKey) return { error: 'no_api_key' }

  const result = await searchPlaces({ query, apiKey })

  await logAudit({
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    action: 'google_place_lookup',
    tableName: 'settings',
    recordId: ctx.tenantId,
    changes: {
      query,
      ...('error' in result
        ? { error: result.error }
        : { place_ids: result.matches.map((m) => m.placeId) }),
    },
  })

  if ('error' in result) return { error: result.error }
  if (result.matches.length === 0) return { error: 'no_match' }
  return { matches: result.matches }
}

/**
 * Test-connection action — fires a single Places API call and writes
 * the result to tenant_google_reviews. Operator-driven smoke test
 * that doesn't wait for cache TTL or a real visitor.
 */
export type TestConnectionState = {
  ok?: boolean
  error?: string
  rating?: number | null
  totalReviewCount?: number | null
}

export async function testGoogleReviewsConnectionAction(
  _prev: TestConnectionState,
  _formData: FormData,
): Promise<TestConnectionState> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')

  await requireRoleInTenant(ctx.tenantId, SETTINGS_ROLES)

  const row = await refreshReviews(ctx.tenantId)
  if (!row) return { error: 'no_place_id_or_settings' }
  if (row.last_error) return { error: row.last_error }

  revalidatePath('/settings/integrations')
  revalidatePath('/settings/integrations/google-reviews')

  return {
    ok: true,
    rating: row.rating,
    totalReviewCount: row.total_review_count,
  }
}
