/**
 * Connect Instagram — callback (patches/0335). The redirect URL saved on the
 * login configuration of Sol's Meta app: <app URL>/api/social/instagram/callback.
 *
 * Before the code is used (checkCallback, oauth.ts): the owner said yes, the
 * state is the cookie's nonce, the cookie's Sol store is the active one, and
 * the person is still its owner / chain_admin. Then the code becomes a token
 * (Vault only) and the account is connected — or, when several were shared,
 * the owner picks one on the settings page.
 */

import { NextRequest, NextResponse } from 'next/server'
import { getCtx } from '@/lib/supabase/ctx'
import { SOCIAL_COOKIE_PATH, SOCIAL_SETTINGS_PATH, SOCIAL_STATE_COOKIE } from '@/lib/social/config'
import { checkCallback, decodeStateCookie } from '@/lib/social/oauth'
import { finishInstagramOAuth } from '@/lib/social/channels-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function done(req: NextRequest, key: 'error' | 'connected', value: string) {
  const u = new URL(SOCIAL_SETTINGS_PATH, req.url)
  u.searchParams.set(key, value)
  const res = NextResponse.redirect(u)
  // One use: the cookie goes whatever happened.
  res.cookies.set(SOCIAL_STATE_COOKIE, '', { maxAge: 0, path: SOCIAL_COOKIE_PATH })
  return res
}

export async function GET(req: NextRequest) {
  const ctx = await getCtx()
  if (!ctx) return NextResponse.redirect(new URL('/login', req.url))
  if (!ctx.tenantId) return done(req, 'error', 'missing')
  if (ctx.tenantRole !== 'owner' && ctx.tenantRole !== 'chain_admin') return done(req, 'error', 'forbidden')

  const check = checkCallback({
    params: new URL(req.url).searchParams,
    cookie: decodeStateCookie(req.cookies.get(SOCIAL_STATE_COOKIE)?.value),
    activeTenantId: ctx.tenantId,
  })
  if (!check.ok) return done(req, 'error', check.error)

  try {
    const r = await finishInstagramOAuth({ tenantId: ctx.tenantId, userId: ctx.userId, code: check.code })
    return r.ok ? done(req, 'connected', r.state) : done(req, 'error', r.error)
  } catch (err) {
    console.error('[social.callback]', err instanceof Error ? err.message : err)
    return done(req, 'error', 'generic')
  }
}
