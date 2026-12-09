#!/usr/bin/env node
/**
 * Set Supabase Auth `site_url` + `uri_allow_list` for Pawn. Required for the
 * sign-in / magic-link / password-reset / portal-invite flows — Supabase falls
 * back to site_url when redirect_to isn't in the allowlist.
 *
 * site_url = the production address (app.soljewelrysuite.com since
 * 2026-12-09). The allow list KEEPS every entry already there (adds, never
 * removes): the old pawn-three.vercel.app links in emails sent before the
 * switch must still work.
 *
 * Usage: node scripts/set-auth-urls.mjs          (shows what it would do)
 *        node scripts/set-auth-urls.mjs --apply  (writes it)
 */

import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const projectRoot = resolve(__dirname, '..')
const envFile = resolve(projectRoot, '.env.local')

function loadEnvFile() {
  if (!existsSync(envFile)) return
  const text = readFileSync(envFile, 'utf8')
  for (const line of text.split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line)
    if (!m) continue
    const [, key, raw] = m
    if (process.env[key]) continue
    process.env[key] = raw.replace(/^["']|["']$/g, '')
  }
}

loadEnvFile()

const projectId = process.env.SUPABASE_PROJECT_ID
const accessToken = process.env.SUPABASE_ACCESS_TOKEN
if (!projectId || !accessToken) {
  console.error('SUPABASE_PROJECT_ID + SUPABASE_ACCESS_TOKEN required')
  process.exit(2)
}

const PROD_URL = 'https://app.soljewelrysuite.com'
/** Earlier production addresses: still allowed, never the site_url. */
const OLD_URLS = ['https://pawn-three.vercel.app']
const DEV_URL = 'http://localhost:3060'

const api = `https://api.supabase.com/v1/projects/${projectId}/config/auth`
const headers = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }

const current = await fetch(api, { headers })
if (!current.ok) {
  console.error(`GET HTTP ${current.status}`, await current.text())
  process.exit(1)
}
const before = await current.json()
console.log('site_url before       :', before.site_url)
console.log('uri_allow_list before :', before.uri_allow_list)

const list = (before.uri_allow_list ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)
for (const u of [PROD_URL, ...OLD_URLS, DEV_URL]) {
  if (!list.includes(`${u}/**`)) list.push(`${u}/**`)
}
const body = { site_url: PROD_URL, uri_allow_list: list.join(',') }
console.log('\nwill set:', JSON.stringify(body, null, 2))

if (!process.argv.includes('--apply')) {
  console.log('\n(dry run — add --apply to write it)')
  process.exit(0)
}

const res = await fetch(api, { method: 'PATCH', headers, body: JSON.stringify(body) })
const text = await res.text()
if (!res.ok) {
  console.error(`HTTP ${res.status}`, text)
  process.exit(1)
}
console.log(`HTTP ${res.status} OK`)
const cfg = JSON.parse(text)
console.log('site_url now       :', cfg.site_url)
console.log('uri_allow_list now :', cfg.uri_allow_list)
