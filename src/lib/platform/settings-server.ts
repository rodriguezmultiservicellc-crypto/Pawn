import 'server-only'
import type { Json } from '@/types/database'
import { createAdminClient } from '@/lib/supabase/admin'

/**
 * Platform-wide key / value settings (patches/0173). RLS on with NO policy:
 * read and written only with the service-role client. Writers check
 * requireSuperAdmin() first; readers only expose what a public page may show
 * (the contact block, the legal text).
 *
 * Keys in use: 'contact' (src/lib/platform/contact.ts),
 * 'legal_pages' (src/lib/legal/content.ts), 'assistant' (the help
 * assistant's model, daily cap and memory — src/lib/assistant/config.ts),
 * 'whats_new_pushed' (admin updates shown to stores too —
 * src/lib/help/store-updates.ts), 'logo' (Sol's own logo file —
 * src/lib/platform/logo-server.ts), 'contact_api' (the SHA-256 of the key
 * that opens GET /api/tocoloro/v1/contact — src/lib/platform/contact-api.ts).
 */
export type PlatformSettingKey = 'contact' | 'legal_pages' | 'assistant' | 'whats_new_pushed' | 'logo' | 'contact_api' | 'easypost'

export async function getPlatformSetting(
  key: PlatformSettingKey,
): Promise<{ value: unknown; updatedAt: string | null }> {
  const { data } = await createAdminClient()
    .from('platform_settings')
    .select('value, updated_at')
    .eq('key', key)
    .maybeSingle()
  return { value: data?.value ?? null, updatedAt: data?.updated_at ?? null }
}

export async function setPlatformSetting(
  key: PlatformSettingKey,
  value: NonNullable<Json>,
  userId: string,
): Promise<{ ok: boolean }> {
  const { error } = await createAdminClient()
    .from('platform_settings')
    .upsert({ key, value, updated_by: userId }, { onConflict: 'key' })
  return { ok: !error }
}
