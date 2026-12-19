/**
 * Connect Instagram — callback (patches/0335). The redirect URL saved on the
 * login configuration of Sol's Meta app: <app URL>/api/social/instagram/callback.
 *
 * Before the code is used (checkCallback, oauth.ts): the owner said yes, the
 * state is the cookie's nonce, the cookie's Sol store is the active one, and
 * the person is still its owner / chain_admin. Then the code becomes a token
 * (Vault only) and the account is connected — or, when several were shared,
 * the owner picks one on the settings page.
 *
 * A sign-in started on Admin > Instagram (the cookie says `platform`,
 * patches/0337) is one of SOL'S OWN accounts: the superadmin, no store, and
 * it always ends on the pick list of /admin/social.
 */

import { NextRequest, NextResponse } from 'next/server'
import { getCtx } from '@/lib/supabase/ctx'
import { SOCIAL_ADMIN_PATH, SOCIAL_COOKIE_PATH, SOCIAL_SETTINGS_PATH, SOCIAL_STATE_COOKIE } from '@/lib/social/config'
import { checkCallback, checkPlatformCallback, decodeStateCookie } from '@/lib/social/oauth'
import { finishInstagramOAuth, finishPlatformOAuth } from '@/lib/social/channels-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function done(req: NextRequest, key: 'error' | 'connected', value: string, path: string = SOCIAL_SETTINGS_PATH) {
  const u = new URL(path, req.url)
  u.searchParams.set(key, value)
  const res = NextResponse.redirect(u)
  // One use: the cookie goes whatever happened.
  res.cookies.set(SOCIAL_STATE_COOKIE, '', { maxAge: 0, path: SOCIAL_COOKIE_PATH })
  return res
}

export async function GET(req: NextRequest) {
  const ctx = await getCtx()
  if (!ctx) return NextResponse.redirect(new URL('/login', req.url))
  const params = new URL(req.url).searchParams
  const cookie = decodeStateCookie(req.cookies.get(SOCIAL_STATE_COOKIE)?.value)

  if (cookie && 'platform' in cookie) {
    if (ctx.globalRole !== 'superadmin') return done(req, 'error', 'forbidden')
    const check = checkPlatformCallback({ params, cookie })
    if (!check.ok) return done(req, 'error', check.error, SOCIAL_ADMIN_PATH)
    try {
      const r = await finishPlatformOAuth({ userId: ctx.userId, code: check.code })
      return r.ok ? done(req, 'connected', r.state, SOCIAL_ADMIN_PATH) : done(req, 'error', r.error, SOCIAL_ADMIN_PATH)
    } catch (err) {
      console.error('[social.callback] platform', err instanceof Error ? err.message : err)
      return done(req, 'error', 'generic', SOCIAL_ADMIN_PATH)
    }
  }

  if (!ctx.tenantId) return done(req, 'error', 'missing')
  if (ctx.tenantRole !== 'owner' && ctx.tenantRole !== 'chain_admin') return done(req, 'error', 'forbidden')

  const check = checkCallback({ params, cookie, activeTenantId: ctx.tenantId })
  if (!check.ok) return done(req, 'error', check.error)

  try {
    const r = await finishInstagramOAuth({ tenantId: ctx.tenantId, userId: ctx.userId, code: check.code })
    return r.ok ? done(req, 'connected', r.state) : done(req, 'error', r.error)
  } catch (err) {
    console.error('[social.callback]', err instanceof Error ? err.message : err)
    return done(req, 'error', 'generic')
  }
}
