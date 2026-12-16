import 'server-only'

/**
 * What Settings → Customer portal shows. Call only after the owner check
 * (the page / actions do it): read with the service role.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { appBaseUrl } from '@/lib/store/orders'
import { portalLinkUrl, type PortalAccess } from './access'
import { loadPortalAccess } from './access-server'

export type PortalSettingsView = {
  access: PortalAccess
  /** tenants.public_slug — the portal link needs it. */
  slug: string | null
  /** The address a website's "My account" button opens; null = no link (plan or slug). */
  linkUrl: string | null
}

export async function loadPortalSettings(tenantId: string): Promise<PortalSettingsView> {
  const [access, { data: t, error }] = await Promise.all([
    loadPortalAccess(tenantId),
    createAdminClient().from('tenants').select('public_slug').eq('id', tenantId).maybeSingle(),
  ])
  if (error) throw new Error(`portal_settings: ${error.message}`)
  const slug = t?.public_slug ?? null
  return {
    access,
    slug,
    linkUrl: access.link && slug ? portalLinkUrl({ appBase: appBaseUrl(), slug }) : null,
  }
}
