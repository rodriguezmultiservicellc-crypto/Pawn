/**
 * Social posting (patches/0335) — Sol's own Meta app (rule 17: never another
 * app's). Read from the environment on the server only; with any of the three
 * unset the screens say "Not set up yet" and nothing calls Meta.
 *
 * Checked against Meta's docs on 2026-12-19 (Instagram API with Unified
 * Login: get-started, authentication, permissions). Upgrading the Graph
 * version = read the changelog from this version on, then bump it here.
 */

export const META_GRAPH_VERSION = 'v27.0'
export const META_GRAPH = `https://graph.facebook.com/${META_GRAPH_VERSION}`
export const META_DIALOG = 'https://www.facebook.com/dialog/oauth'

// What Sol asks for is set on the login CONFIGURATION in the App Dashboard
// (Unified Login has no `scope` parameter; `config_id` carries the permissions):
// instagram_basic + instagram_content_publish.

export const SOCIAL_SETTINGS_PATH = '/settings/social'
/** Admin > Instagram: Sol's own accounts and posts (patches/0337). */
export const SOCIAL_ADMIN_PATH = '/admin/social'
export const SOCIAL_STATE_COOKIE = 'sol_social_state'
export const SOCIAL_COOKIE_PATH = '/api/social'

export type MetaAppConfig = { appId: string; appSecret: string; igConfigId: string; appUrl: string }

export function metaAppConfig(env: Record<string, string | undefined> = process.env): MetaAppConfig | null {
  const appId = env.META_APP_ID?.trim()
  const appSecret = env.META_APP_SECRET?.trim()
  const igConfigId = env.META_IG_CONFIG_ID?.trim()
  const appUrl = env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, '')
  if (!appId || !appSecret || !igConfigId || !appUrl) return null
  if (!/^\d{5,30}$/.test(appId) || !/^\d{5,30}$/.test(igConfigId)) return null
  if (!/^https:\/\//.test(appUrl) && !/^http:\/\/localhost(:\d+)?$/.test(appUrl)) return null
  return { appId, appSecret, igConfigId, appUrl }
}
