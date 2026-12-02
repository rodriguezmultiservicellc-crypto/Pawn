'use server'

import { cookies } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { ACTIVE_TENANT_COOKIE } from '@/lib/supabase/middleware'
import { resolveTenantRole } from '@/lib/supabase/tenant-role'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Switch the active tenant (the TenantSwitcher and Admin → Tenants "Open").
 *
 * A server action, not an /api route: an action posts to the page's own
 * path, so the proxy refreshes the session first. The old
 * /api/tenant/switch was outside the proxy and answered "unauthorized" on
 * the live site once the access token had expired (Eddy, 2026-11-28).
 *
 * Defense in depth: the user must belong to the target tenant (direct
 * user_tenants membership, or chain_admin at its parent) BEFORE the cookie
 * is set. The proxy also reads the role from the cookie, so a forged cookie
 * only lands on /no-tenant — but we refuse it here first.
 */
export async function switchTenantAction(tenantId: string): Promise<{ ok?: true; error?: string }> {
  if (typeof tenantId !== 'string' || !UUID.test(tenantId)) return { error: 'invalid_tenant' }

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'unauthorized' }

  // Own membership, or chain_admin at the shop's HQ — the same rule getCtx uses.
  const allowed = (await resolveTenantRole(supabase, user.id, tenantId)) !== null
  if (!allowed) return { error: 'forbidden' }

  const cookieStore = await cookies()
  cookieStore.set(ACTIVE_TENANT_COOKIE, tenantId, {
    httpOnly: false, // cosmetic only — the cookie is read on the server too
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 365, // 1 year
  })
  return { ok: true }
}
