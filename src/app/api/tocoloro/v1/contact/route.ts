import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { contactFromStored } from '@/lib/platform/contact'
import { bearerKey, contactApiBody, contactKeyMatches } from '@/lib/platform/contact-api'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * GET /api/tocoloro/v1/contact — Sol's own contact details (Admin > Contact)
 * for Sol's marketing websites, which Tocoloro runs (channel T-15; Eddy,
 * 2026-12-17: private to Tocoloro, not public).
 *
 * `Authorization: Bearer solc_…` — the ONE key made on Admin > Contact (only
 * its SHA-256 is stored, platform_settings 'contact_api'). No key, a wrong
 * key, or no key made yet = 401. Read-only; never cached by anyone
 * (`private, no-store`); no CORS headers (server to server).
 */
const noStore = { 'Cache-Control': 'private, no-store' }

export async function GET(req: NextRequest) {
  // One read, and a failed read is a 500 — never "no key" and never an empty
  // contact (the websites would blank their footer).
  const { data, error } = await createAdminClient()
    .from('platform_settings')
    .select('key, value, updated_at')
    .in('key', ['contact', 'contact_api'])
  if (error) {
    console.error('[tocoloro.contact] read', error.message)
    return NextResponse.json({ error: 'generic' }, { status: 500, headers: noStore })
  }
  const row = (k: string) => (data ?? []).find((r) => r.key === k) ?? null
  const hash = (row('contact_api')?.value as { hash?: unknown } | null)?.hash
  if (!contactKeyMatches(bearerKey(req.headers.get('authorization')), typeof hash === 'string' ? hash : null)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401, headers: { ...noStore, 'WWW-Authenticate': 'Bearer' } })
  }
  const contact = row('contact')
  return NextResponse.json(contactApiBody(contactFromStored(contact?.value ?? null), contact?.updated_at ?? null), { headers: noStore })
}
