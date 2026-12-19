#!/usr/bin/env node
/**
 * Real-browser smoke over the staff surface.
 *
 * Drives installed Chrome (or Edge) through playwright-core against a running
 * dev server, as a genuinely authenticated session. Unlike an HTTP-level check
 * this catches what only a browser sees: hydration mismatches, client-component
 * crashes, uncaught exceptions, console errors and failed subresource requests.
 *
 * Usage:
 *   npm run dev                       # or dev:raw, in another terminal
 *   npm run smoke:browser             # all routes
 *   npm run smoke:browser -- --gates  # also flip the feature-4 module gates on
 *                                     # for the run, then restore them
 *   SMOKE_HEADED=1 npm run smoke:browser   # watch it drive
 *   SMOKE_FULL_PAGE=1 …                    # screenshots of the whole page
 *
 * Env (.env.local): NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY,
 *                   SUPABASE_SERVICE_ROLE_KEY
 *
 * READ-ONLY on business data — it only navigates. With --gates it writes the two
 * settings booleans and restores them in a finally block.
 *
 * Exit 0 when every route is clean; exit 1 on any failure.
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient as createJsClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'
import { chromium } from 'playwright-core'

const __dirname = dirname(fileURLToPath(import.meta.url))
const projectRoot = resolve(__dirname, '..')
const BASE = process.env.SMOKE_BASE ?? 'http://localhost:3060'
const WITH_GATES = process.argv.includes('--gates')
const HEADED = process.env.SMOKE_HEADED === '1'
// --only=<substring> narrows the run to matching routes; --verbose keeps the
// whole React hydration diff instead of the first line.
const ONLY = (process.argv.find((a) => a.startsWith('--only=')) ?? '').slice(7)
const ERR_CHARS = process.argv.includes('--verbose') ? 4000 : 220
const REPEAT = Number((process.argv.find((a) => a.startsWith('--repeat=')) ?? '').slice(9)) || 1
const OUT_DIR = process.env.SMOKE_OUT ?? resolve(projectRoot, '.smoke')

// ── words on the screen, in English OR Spanish ─────────────────────────────
// The screen speaks the signed-in person's language (profiles.language), so a
// selector names the ENGLISH text and these helpers match it in either
// language, straight from the dictionaries: a changed translation never
// breaks the run, and a text that is not in en.ts fails loudly.
const { en: EN_DICT } = await import('../src/lib/i18n/en.ts')
const { es: ES_DICT } = await import('../src/lib/i18n/es.ts')
const PAIRS = []
;(function pairs(e, s) {
  for (const k of Object.keys(e)) {
    if (typeof e[k] === 'string' && typeof s?.[k] === 'string') PAIRS.push([e[k], s[k]])
    else if (e[k] && typeof e[k] === 'object') pairs(e[k], s?.[k] ?? {})
  }
})(EN_DICT, ES_DICT)
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** The text and its Spanish translation(s). */
function words(text) {
  const out = new Set([text])
  for (const [e, s] of PAIRS) if (e === text) out.add(s)
  if (!PAIRS.some(([e]) => e === text)) throw new Error(`smoke: "${text}" is not a text in en.ts`)
  return [...out]
}
/** EN or ES, anywhere in the text, any case (how Playwright matches a string). */
const T = (text) => new RegExp(words(text).map(esc).join('|'), 'i')
/** EN or ES, the whole text (a string with exact: true). */
const TX = (text) => new RegExp(`^(?:${words(text).map(esc).join('|')})$`)
/** A dictionary template ('Charge {amount}') in either language; each {x} is
 *  the regex source in `vars` (default: anything). `whole` anchors it. */
function TP(template, vars = {}, whole = false) {
  const alts = words(template).map((w) =>
    w.split(/(\{[a-zA-Z_]+\})/).map((part) => {
      const m = /^\{([a-zA-Z_]+)\}$/.exec(part)
      return m ? (vars[m[1]] ?? '.*?') : esc(part)
    }).join(''))
  return new RegExp(whole ? `^(?:${alts.join('|')})$` : alts.join('|'))
}
/** A CSS selector for an aria-label in either language (+ what is inside it). */
const ARIA = (text, inside = '') => words(text).map((w) => `[aria-label="${w}"]${inside}`).join(', ')

// ── env ────────────────────────────────────────────────────────────────────
const envFile = resolve(projectRoot, '.env.local')
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}
const SUPA_URL = process.env.NEXT_PUBLIC_SUPABASE_URL
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
const SVC = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!SUPA_URL || !ANON || !SVC) {
  console.error('smoke-browser: missing Supabase env in .env.local')
  process.exit(1)
}

// ── find a browser ─────────────────────────────────────────────────────────
function findBrowser() {
  const pf = process.env['ProgramFiles'] ?? 'C:\\Program Files'
  const pf86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)'
  const local = process.env['LOCALAPPDATA'] ?? ''
  const candidates = [
    `${pf}\\Google\\Chrome\\Application\\chrome.exe`,
    `${pf86}\\Google\\Chrome\\Application\\chrome.exe`,
    `${local}\\Google\\Chrome\\Application\\chrome.exe`,
    `${pf}\\Microsoft\\Edge\\Application\\msedge.exe`,
    `${pf86}\\Microsoft\\Edge\\Application\\msedge.exe`,
    '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ]
  return candidates.find((p) => existsSync(p)) ?? null
}

// ── session ────────────────────────────────────────────────────────────────
const admin = createJsClient(SUPA_URL, SVC, { auth: { persistSession: false } })

const { data: profs, error: profErr } = await admin
  .from('profiles').select('id, tenant_id, role').eq('role', 'superadmin')
if (profErr) throw new Error('profiles: ' + profErr.message)
if (!profs?.length) throw new Error('no superadmin profile to sign in as')

const { data: userList } = await admin.auth.admin.listUsers({ perPage: 200 })
const target = userList.users.find((u) => u.id === profs[0].id)
if (!target) throw new Error('superadmin profile has no matching auth user')

const { data: memberships } = await admin
  .from('user_tenants').select('tenant_id, role')
  .eq('user_id', target.id).eq('is_active', true)
// Only a store that is active and not deleted (patches/0200).
const { data: liveStores } = await admin
  .from('tenants').select('id')
  .in('id', (memberships ?? []).map((m) => m.tenant_id))
  .eq('is_active', true).is('deleted_at', null)
const live = new Set((liveStores ?? []).map((s) => s.id))
// SMOKE_TENANT_ID=<uuid> acts in that shop (one the user belongs to).
const tenantId =
  process.env.SMOKE_TENANT_ID ??
  memberships?.find((m) => m.role === 'owner' && live.has(m.tenant_id))?.tenant_id ?? profs[0].tenant_id
if (!tenantId) throw new Error('no tenant to act in')

const { data: link, error: linkErr } = await admin.auth.admin.generateLink({
  type: 'magiclink', email: target.email,
})
if (linkErr) throw new Error('generateLink: ' + linkErr.message)

const anonClient = createJsClient(SUPA_URL, ANON, {
  auth: { persistSession: false, autoRefreshToken: false, flowType: 'implicit' },
})
const { data: otp, error: otpErr } = await anonClient.auth.verifyOtp({
  token_hash: link.properties.hashed_token, type: 'magiclink',
})
if (otpErr) throw new Error('verifyOtp: ' + otpErr.message)

// Let @supabase/ssr produce the cookies rather than hand-rolling its format.
const jar = new Map()
const ssr = createServerClient(SUPA_URL, ANON, {
  cookies: {
    getAll: () => [...jar.entries()].map(([name, value]) => ({ name, value })),
    setAll: (list) => list.forEach(({ name, value }) => jar.set(name, value)),
  },
})
await ssr.auth.setSession({
  access_token: otp.session.access_token,
  refresh_token: otp.session.refresh_token,
})
jar.set('pawn-active-tenant', tenantId)
// This run's own sign-in (the "sign-in ended" step ends it, and only it).
const userId = target.id
const smokeAccessToken = otp.session.access_token
const smokeSessionId = JSON.parse(Buffer.from(smokeAccessToken.split('.')[1], 'base64url').toString()).session_id

// ── real record ids for the detail routes ──────────────────────────────────
const pickId = async (table) => {
  const { data } = await admin.from(table).select('id').eq('tenant_id', tenantId).limit(1)
  return data?.[0]?.id ?? null
}
const ids = {
  customer: await pickId('customers'),
  sale: await pickId('sales'),
  loan: await pickId('loans'),
  // SMOKE_ITEM_ID=<uuid> checks one inventory item instead of any.
  item: process.env.SMOKE_ITEM_ID ?? (await pickId('inventory_items')),
  // SMOKE_REPAIR_ID=<uuid> checks one ticket (its PDFs and label) instead of any.
  repair: process.env.SMOKE_REPAIR_ID ?? (await pickId('repair_tickets')),
  consignor: await pickId('consignors'),
  // SMOKE_LAYAWAY_ID=<uuid> checks one layaway instead of any.
  layaway: process.env.SMOKE_LAYAWAY_ID ?? (await pickId('layaways')),
  // An open repair draft whose first item has 2+ photos (photo move step).
  repairDraftPhotos: await (async () => {
    const { data } = await admin.from('repair_drafts').select('id, payload').eq('tenant_id', tenantId).is('deleted_at', null).limit(50)
    return (data ?? []).find((d) => (d.payload?.line_items?.[0]?.photos?.length ?? 0) >= 2)?.id ?? null
  })(),
  // A store type (menu style step).
  storeType: (await admin.from('store_types').select('id').is('deleted_at', null).order('name').limit(1)).data?.[0]?.id ?? null,
  quote: await pickId('custom_quotes'),
  // A customer with store credit (the Charge popup's store credit box).
  creditCustomer: (
    await admin.from('customers').select('id').eq('tenant_id', tenantId).is('deleted_at', null).gt('store_credit_balance', 5).order('store_credit_balance', { ascending: false }).limit(1)
  ).data?.[0]?.id ?? null,
  receipt: await pickId('inventory_receipts'),
  vendor: await pickId('vendors'),
  // Layaways for the return-items steps (Eddy, 2026-12-09): an open one with
  // two or more items, and a paid-off one.
  openLayawayMulti: await (async () => {
    const { data } = await admin.from('layaways').select('id, sale_id').eq('tenant_id', tenantId).eq('status', 'active').is('deleted_at', null).limit(200)
    for (const l of data ?? []) {
      const { count } = await admin.from('sale_items').select('id', { count: 'exact', head: true }).eq('sale_id', l.sale_id).is('deleted_at', null).gt('quantity', 0)
      if ((count ?? 0) >= 2) return l.id
    }
    return null
  })(),
  paidLayaway: (
    await admin.from('layaways').select('id, sale:sales!inner(status)').eq('tenant_id', tenantId).eq('status', 'completed').eq('sale.status', 'completed').is('deleted_at', null).limit(1)
  ).data?.[0]?.id ?? null,
  // A sale with a return (patches/0212): the Returns panel + Undo dialog.
  returnSale: (
    await admin.from('returns').select('sale_id').eq('tenant_id', tenantId).is('deleted_at', null).order('created_at', { ascending: false }).limit(1)
  ).data?.[0]?.sale_id ?? null,
  metalSale: (
    await admin.from('sales').select('id').eq('tenant_id', tenantId).eq('sale_kind', 'metal').limit(1)
  ).data?.[0]?.id ?? null,
}

const ROUTES = [
  ['F1 jurisdiction rules', '/settings/compliance'],
  ['F1 loan rate menu', '/settings/loan-rates'],
  ['F1 pawn calculator', '/pawn/calculator'],
  ['F2 comms automations', '/settings/communications'],
  ['F3 pawn intake (OFAC)', '/pawn/new'],
  ['F3 buy intake (OFAC)', '/buy/new'],
  ['F4 store-credit settings', '/settings/store-credit'],
  ['F4 consignment settings', '/settings/consignment'],
  ['F4 consignors list', '/consignors'],
  ['F4 consignor new', '/consignors/new'],
  ['F4 consignor detail', ids.consignor && `/consignors/${ids.consignor}`],
  ['F4 customer detail', ids.customer && `/customers/${ids.customer}`],
  ['F4 sale detail', ids.sale && `/pos/sales/${ids.sale}`],
  ['POS new sale', '/pos/sales/new'],
  // Charge opens the payment popup (Eddy, 2026-12-08). Read-only: a quick
  // sale line, Charge, cash $100 shows the change, Split shows the tenders,
  // then Cancel — no sale is written.
  ['POS charge popup', '/pos/sales/new', async (page) => {
    const quick = page.getByRole('button', { name: /·\s*\$[1-9]/ }).first()
    if ((await quick.count()) === 0) return
    await quick.click()
    await page.getByRole('button', { name: TP('Charge {amount}', { amount: '\\$' }) }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('radio', { name: T('Cash') }).waitFor()
    await dialog.getByLabel(T('Cash received')).fill('100')
    await dialog.getByText(TX('Change')).waitFor()
    await page.waitForTimeout(300)
    await page.screenshot({ path: resolve(OUT_DIR, 'pos-charge-popup-cash.png') })
    await dialog.getByRole('radio', { name: T('Split payment') }).click()
    await page.screenshot({ path: resolve(OUT_DIR, 'pos-charge-popup-split.png') })
    await dialog.getByRole('button', { name: T('Cancel') }).click()
  }],
  // Store credit in the Charge popup (Eddy, 2026-12-14). Read-only: nothing is
  // charged — it opens the popup for a customer with credit, uses it, cancels.
  ['POS charge popup store credit', ids.creditCustomer && `/pos/sales/new?customer=${ids.creditCustomer}`, async (page) => {
    const fail = (m) => { throw new Error(m) }
    const quick = page.getByRole('button', { name: /·\s*\$[1-9]/ }).first()
    if ((await quick.count()) === 0) return
    await quick.click()
    await page.getByRole('button', { name: TP('Charge {amount}', { amount: '\\$' }) }).click()
    const dialog = page.getByRole('dialog')
    const box = dialog.getByLabel(T('Store credit to use'))
    await box.waitFor({ timeout: 15000 })
    await dialog.getByRole('button', { name: TP('Use {amount}', { amount: '\\$' }) }).click()
    if (!(await box.inputValue())) fail('"Use" did not fill the store credit amount')
    await dialog.getByText(T('Left to pay')).first().waitFor()
    await page.waitForTimeout(300)
    await page.screenshot({ path: resolve(OUT_DIR, 'pos-charge-popup-store-credit.png') })
    await box.fill('999999')
    await dialog.getByText(TP('Use {amount} at most.', { amount: '\\$[0-9.,]+' })).waitFor()
    await dialog.getByRole('button', { name: T('Cancel') }).click()
  }],
  // New sale → Return: find the sale (Eddy, 2026-12-09). Read-only: search, close.
  ['POS return find', '/pos/sales/new', async (page) => {
    await page.getByRole('button', { name: TX('Return') }).click()
    const dialog = page.getByRole('dialog')
    // Nothing typed: the recent sales (walk-in cash sales have no customer).
    await dialog.getByText(TX('Recent sales')).waitFor({ timeout: 20000 })
    await page.screenshot({ path: resolve(OUT_DIR, 'pos-return-find-recent.png') })
    // What was sold (patches/0213): karat + weight.
    await dialog.getByRole('searchbox').fill('anillo 14 kilates 8 gramos')
    await dialog.locator('li button').first().or(dialog.getByText(T('No sale that can still be returned matches.'))).first().waitFor({ timeout: 20000 })
    await page.screenshot({ path: resolve(OUT_DIR, 'pos-return-find-item.png') })
    // A date range (patches/0215): 14k sold on 12/04 only.
    await dialog.getByLabel(TX('From')).fill('2026-12-04')
    await dialog.getByLabel(TX('To')).fill('2026-12-04')
    await dialog.getByRole('searchbox').fill('14k')
    await dialog.locator('li button').first().or(dialog.getByText(T('No sale that can still be returned matches.'))).first().waitFor({ timeout: 20000 })
    await page.screenshot({ path: resolve(OUT_DIR, 'pos-return-find-dates.png') })
    // A wide range lists more than 20: Show more adds 50.
    await dialog.getByLabel(TX('From')).fill('2026-09-07')
    await dialog.getByLabel(TX('To')).fill('2026-10-14')
    await dialog.getByRole('searchbox').fill('')
    await dialog.getByRole('button', { name: T('Show more') }).click()
    await dialog.locator('li button').nth(40).waitFor({ timeout: 20000 })
    await dialog.getByRole('button', { name: T('Show more') }).scrollIntoViewIfNeeded()
    await page.screenshot({ path: resolve(OUT_DIR, 'pos-return-find-more.png') })
    await dialog.getByRole('button', { name: T('Clear dates') }).click()
    await dialog.getByRole('searchbox').fill('996')
    await dialog.locator('li button').first().or(dialog.getByText(T('No sale that can still be returned matches.'))).first().waitFor({ timeout: 20000 })
    await page.screenshot({ path: resolve(OUT_DIR, 'pos-return-find-dialog.png') })
    await dialog.getByRole('button', { name: T('Close') }).click()
  }],
  // Supplier catalog (patches/0217): read-only, the page opens.
  // Fill ONE item from Quality Gold's public page (rule 60), then Clear: nothing saved.
  // Inventory by item (patches/0223; Eddy, 2026-12-10). Read-only: the list is
  // one row per item, "N pieces" opens that item's pieces, "Every piece" shows
  // one row per piece.
  ['inventory by item', '/inventory', async (page) => {
    const fail = (m) => { throw new Error(m) }
    const byItem = page.getByRole('button', { name: T('By item') })
    if ((await byItem.getAttribute('aria-pressed')) !== 'true') fail('not grouped by default')
    const PIECES = TP('{n} pieces', { n: '\\d+' }, true)
    const piecesBtn = page.getByRole('button', { name: PIECES }).first()
    await piecesBtn.waitFor({ timeout: 15000 })
    const n = Number((await piecesBtn.innerText()).match(/\d+/)[0])
    await piecesBtn.click()
    await page.getByText(TP('All {n} pieces of this item', { n: String(n) })).waitFor({ timeout: 15000 })
    const rows = await page.locator('tbody tr').count()
    console.log(`   item with ${n} pieces → ${rows} rows`)
    if (n <= 50 && rows !== n) fail(`expected ${n} rows, got ${rows}`)
    await page.screenshot({ path: resolve(OUT_DIR, 'inventory-item-pieces.png') })
    await page.getByRole('button', { name: T('Back to the list') }).click()
    await byItem.waitFor()
    await page.getByRole('button', { name: T('Every piece') }).click()
    await page.waitForURL(/pieces=1/)
    if (await page.getByRole('button', { name: PIECES }).count()) fail('every-piece view still grouped')
  }],
  // The Online filter (patches/0240): only rows the online store shows, by
  // item and by piece. Read-only. Skipped where the store has nothing online
  // (the button is not offered).
  ['inventory online filter', '/inventory', async (page) => {
    const fail = (m) => { throw new Error(m) }
    const online = page.getByRole('button', { name: TX('Online') })
    if (!(await online.count())) { console.log('   no Online button: nothing online at this store'); return }
    await online.click()
    await page.waitForURL(/online=1/)
    const check = async (what) => {
      await page.locator('tbody tr').first().waitFor({ timeout: 15000 })
      const rows = await page.locator('tbody tr').count()
      const badged = await page.locator('tbody tr', { has: page.getByText(TX('Online')) }).count()
      console.log(`   ${what}: ${rows} rows, ${badged} with the Online badge`)
      if (rows === 0) fail(`${what}: no rows`)
      if (badged !== rows) fail(`${what}: ${rows - badged} rows without the badge`)
    }
    await check('by item')
    await page.getByRole('button', { name: T('Every piece') }).click()
    await page.waitForURL(/pieces=1/)
    if (!/online=1/.test(page.url())) fail('the filter was lost on Every piece')
    await check('every piece')
    await page.screenshot({ path: resolve(OUT_DIR, 'inventory-online.png') })
  }],
  // Layaway payment: the amount typed STAYS when the method changes (Eddy,
  // 2026-12-10, layaway 45). Read-only: the popup is closed, nothing recorded.
  ['layaway payment keeps amount', ids.openLayawayMulti && `/pos/layaways/${ids.openLayawayMulti}`, async (page) => {
    const fail = (m) => { throw new Error(m) }
    await page.getByRole('button', { name: T('Take payment') }).first().click()
    const dialog = page.getByRole('dialog')
    const amount = dialog.locator('label', { has: page.locator('input[inputmode="decimal"]') }).filter({ hasText: new RegExp(`^(?:${[...words('Amount'), ...words('Apply to the layaway')].map(esc).join('|')})`) }).locator('input').first()
    await dialog.getByRole('radio', { name: T('Check') }).click()
    await amount.fill('50')
    for (const m of ['Cash', 'Other', 'Check']) {
      await dialog.getByRole('radio', { name: TX(m) }).click()
      const v = await amount.inputValue()
      if (v !== '50') fail(`after ${m} the amount is ${v}, not 50`)
    }
    await page.keyboard.press('Escape')
  }],
  // Employee page (Eddy, 2026-12-10): Team → Edit opens the person's page
  // with their sign-in and PIN. Read-only: nothing is saved.
  ['employee page', '/team', async (page) => {
    await page.getByRole('link', { name: /^(Edit|Editar)$/ }).first().click()
    await page.waitForURL(/\/team\/[0-9a-f-]{36}$/)
    await page.getByRole('heading', { name: /^(Sign-in and PIN|Acceso y PIN)$/ }).waitFor({ timeout: 15000 })
    await page.getByRole('button', { name: /^(Set PIN|Poner PIN)$/ }).waitFor()
    await page.getByRole('heading', { name: /^(Role|Rol)$/ }).waitFor()
    await page.screenshot({ path: resolve(OUT_DIR, 'employee-page.png') })
  }],
  // Devices (patches/0225): your employee page and My sign-in list where you
  // are signed in, this device marked. Read-only: nothing is signed out.
  ['sign-in devices', `/team/${userId}`, async (page) => {
    await page.getByRole('heading', { name: /^(Signed in on|Sesiones abiertas en)$/ }).waitFor({ timeout: 15000 })
    await page.getByText(/^(This device|Este dispositivo)$/).first().waitFor()
    await page.getByRole('button', { name: /^(Sign out everywhere|Cerrar sesión en todos)$/ }).first().waitFor()
    console.log('   devices:', await page.locator('li').filter({ hasText: /Entró|Signed in/ }).count())
    await page.screenshot({ path: resolve(OUT_DIR, 'sign-in-devices.png') })
    await page.getByTitle(/^(My sign-in|Mi acceso)$/).click()
    await page.getByRole('dialog').getByText(/^(This device|Este dispositivo)$/).waitFor({ timeout: 15000 })
    await page.screenshot({ path: resolve(OUT_DIR, 'my-sign-in-devices.png') })
  }],
  // A screen left open after its sign-in was ended goes to the sign-in page
  // and says why (SessionWatcher). Ends ONLY this smoke run's own sign-in —
  // run it alone or last: every step after it is signed out.
  ['sign-in ended', '/dashboard', async (page) => {
    const { error: eErr } = await admin.from('session_ends').insert({
      user_id: userId, session_id: smokeSessionId, reason: 'everywhere',
    })
    if (eErr) throw new Error('session_ends: ' + eErr.message)
    const { error: oErr } = await admin.auth.admin.signOut(smokeAccessToken, 'local')
    if (oErr) throw new Error('signOut: ' + oErr.message)
    // The window "comes back" — the watcher asks at once.
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await page.waitForURL(/\/login\?ended=everywhere/, { timeout: 45000 })
    await page.getByText(/You were signed out on every device|Se cerró su sesión en todos/).waitFor()
    await page.screenshot({ path: resolve(OUT_DIR, 'sign-in-ended.png') })
  }],
  // The same through a click: the proxy finds the sign-in refused and the
  // sign-in page says it ended. Ends ONLY this run's sign-in — alone or last.
  ['sign-out: next click', '/dashboard', async (page) => {
    const { error: oErr } = await admin.auth.admin.signOut(smokeAccessToken, 'local')
    if (oErr) throw new Error('signOut: ' + oErr.message)
    await page.goto(`${BASE}/customers`)
    await page.waitForURL(/\/login\?.*ended=gone/, { timeout: 15000 })
    await page.getByText(/Your sign-in on this device ended|Su sesión en este dispositivo terminó/).waitFor()
  }],
  // Storefront API (patches/0253): the Websites page opens read-only (nothing
  // pressed), and the API answers 401 JSON without a token — never a
  // redirect, never a CORS header.
  ['storefront websites', '/settings/store/websites', async (page) => {
    const fail = (m) => { throw new Error(m) }
    await page.getByRole('heading', { name: T('Websites'), level: 1 }).waitFor({ timeout: 15000 })
    // No website yet: the add form is open ("Add your website" heading); else the "Add another website" button.
    const addOpen = (await page.getByRole('heading', { name: T('Add your website') }).count()) > 0
    if (!addOpen && !(await page.getByRole('button', { name: T('Add another website') }).count())) fail('no Add another website button')
    const r = await fetch(`${BASE}/api/storefront/v1/shop`, { redirect: 'manual' })
    if (r.status !== 401) fail(`storefront API without a token answered ${r.status}`)
    if ((await r.json()).error !== 'unauthorized') fail('storefront API error code')
    if (r.headers.get('access-control-allow-origin')) fail('storefront API sent a CORS header')
    if (!r.headers.get('x-request-id')) fail('storefront API sent no X-Request-Id')
    // Pings (patches/0254): every website card has the webhook section
    // (nothing pressed), and the delivery cron refuses a call without the
    // cron secret (401: it claims and sends nothing).
    const sites = await page.getByRole('button', { name: T('Delete website') }).count()
    const sections = await page.getByRole('heading', { name: T('Updates to the website') }).count()
    if (sections !== sites) fail(`${sites} website card(s) but ${sections} webhook section(s)`)
    if (sites && (await page.getByRole('button', { name: T('Save address') }).count()) !== sites) fail('no Save address button')
    if (!sites) console.log('   no website connected: webhook section not shown')
    const c = await fetch(`${BASE}/api/cron/storefront-deliver`, { redirect: 'manual' })
    if (c.status !== 401) fail(`storefront-deliver without the cron secret answered ${c.status}`)
    // Style (patches/0256): every card has a Style section; the add form
    // shows the picker (3 styles, Luxe · Noir chosen, the demos link).
    // Read-only: a style is clicked (browser state only) and the form is
    // CANCELLED — Save website is never pressed.
    const styles = await page.getByRole('heading', { name: TX('Style') }).count()
    if (styles !== sites) fail(`${sites} website card(s) but ${styles} style section(s)`)
    if (!addOpen) {
      await page.getByRole('button', { name: T('Add another website') }).click()
      await page.getByRole('heading', { name: T('Add another website') }).waitFor({ timeout: 10000 })
    }
    const group = page.getByRole('radiogroup', { name: T('Website style') })
    await group.waitFor({ timeout: 10000 })
    if ((await group.getByRole('radio').count()) !== 3) fail('style picker: not 3 styles')
    if ((await group.getByRole('radio', { checked: true }).textContent())?.match(T('Luxe')) == null) fail('style picker: Luxe not chosen')
    const demo = page.getByRole('link', { name: T('See the styles') }).last()
    if ((await demo.getAttribute('href')) !== 'https://soljewelrysuite.com/storefronts') fail('See the styles link')
    if ((await demo.getAttribute('target')) !== '_blank' || !(await demo.getAttribute('rel'))?.includes('noopener')) fail('See the styles link target / rel')
    const colors = page.getByRole('radiogroup', { name: T('Colors') }).last()
    if ((await colors.getByRole('radio').count()) !== 3) fail('style picker: not 3 colors')
    await page.screenshot({ path: resolve(OUT_DIR, 'storefront-websites-style.png'), fullPage: true })
    await page.getByRole('button', { name: TX('Cancel') }).last().click()
    await page.screenshot({ path: resolve(OUT_DIR, 'storefront-websites.png') })
  }],
  // Customer alerts (patches/0222): the Alerts section and its add form open.
  // Read-only: the form is cancelled, nothing is saved.
  // The customer's Sales CRM page (patches/0241; its own page since
  // 2026-12-15, /customers/<id>/sales-crm). Read-only: it opens the page from
  // the customer page's Sales CRM button and looks, then checks an old
  // `?tab=crm` link lands there. Skipped where the store has the Sales CRM
  // off (no button).
  ['customer sales crm page', ids.customer && `/customers/${ids.customer}`, async (page) => {
    const fail = (m) => { throw new Error(m) }
    if (await page.getByRole('tab', { name: T('Sales CRM') }).count()) fail('the customer page still has a Sales CRM tab')
    const button = page.locator(`a[href="/customers/${ids.customer}/sales-crm"]`)
    if (!(await button.count())) { console.log('   no Sales CRM button: the store has it off'); return }
    await button.first().click()
    await page.waitForURL(/\/sales-crm$/, { timeout: 20000 })
    await page.getByRole('heading', { name: T('Sales CRM'), level: 1 }).waitFor({ timeout: 15000 })
    for (const title of ['Salesperson', 'Contact', 'Opportunities', 'Follow-ups', 'Important dates', 'What they like', 'Wish list', 'Timeline']) {
      if (!(await page.getByRole('heading', { name: T(title) }).count())) fail(`section missing: ${title}`)
    }
    if (!(await page.getByRole('button', { name: T('Save preferences') }).count())) fail('no Save preferences button')
    // Sales CRM phase 4 (patches/0247): the Opportunities card. The form is NOT opened.
    if (!(await page.getByRole('button', { name: T('Add opportunity') }).count())) fail('no Add opportunity button')
    // Sales CRM phase 5 (patches/0248): the Wish list card. The form is NOT opened.
    if (!(await page.getByRole('button', { name: T('Add to wish list') }).count())) fail('no Add to wish list button')
    // Sales CRM phase 3 (patches/0245). Read-only: the log form is opened and
    // cancelled; the message form is NOT opened here and Send is never pressed.
    for (const name of ['Log a call or visit', 'Send text or email']) {
      if (!(await page.getByRole('button', { name: T(name) }).count())) fail(`no button: ${name}`)
    }
    await page.getByRole('button', { name: T('Log a call or visit') }).click()
    await page.getByText(T('How it went')).first().waitFor({ timeout: 10000 })
    await page.getByRole('button', { name: TX('Cancel') }).first().click()
    // The timeline loads once it is seen: wait for a line or "Nothing yet."
    await page.getByRole('heading', { name: T('Timeline') }).scrollIntoViewIfNeeded()
    await page.waitForFunction((src) => !new RegExp(src, 'i').test(document.body.innerText), T('Loading…').source, { timeout: 20000 })
    const tabText = await page.locator('body').innerText()
    if (T('The timeline could not be loaded.').test(tabText)) fail('the timeline did not load')
    const gaps = tabText.match(/(?:Could not load|No se pudo cargar): [^\n]+/)
    if (gaps) fail(`timeline gaps: ${gaps[0]}`)
    await page.screenshot({ path: resolve(OUT_DIR, 'customer-sales-crm.png'), fullPage: true })
    // An old link to the tab (a bookmark, a follow-up's Log) opens the page,
    // with the rest of the address: the log form is ready. Nothing is saved.
    await page.goto(`${BASE}/customers/${ids.customer}?tab=crm&do=log`, { waitUntil: 'networkidle', timeout: 45000 })
    if (!/\/sales-crm\?do=log$/.test(page.url())) fail(`old ?tab=crm link landed on ${page.url()}`)
    await page.getByText(T('How it went')).first().waitFor({ timeout: 10000 })
  }],
  // Sales CRM phase 2 (patches/0243): My day and the team page. Read-only.
  // At a store with the Sales CRM off both redirect to the dashboard, which
  // the run reports as a redirect: expected there.
  ['sales crm my day', '/clienteling'],
  ['sales crm team', '/clienteling/team'],
  // Sales CRM phase 4 (patches/0247): the Pipeline. Read-only.
  ['sales crm pipeline', '/clienteling/pipeline'],
  ['sales crm pipeline won', '/clienteling/pipeline?show=won'],
  // Sales CRM phases 3 + 6: Settings > Sales CRM — the automatic follow-ups
  // (patches/0251) and the ready-made messages. Read-only: Save is never pressed.
  // At a store with the Sales CRM off it redirects to the dashboard.
  ['sales crm settings', '/settings/clienteling', async (page) => {
    const fail = (m) => { throw new Error(m) }
    if (!/\/settings\/clienteling$/.test(page.url())) { console.log('   redirected: the store has the Sales CRM off'); return }
    await page.getByRole('heading', { name: T('Automatic follow-ups') }).waitFor({ timeout: 15000 })
    const text = await page.locator('body').innerText()
    if (T('The automatic follow-ups could not be loaded. Reload the page.').test(text)) fail('the automatic follow-ups did not load')
    for (const name of ['Birthday coming', 'Thank you after a sale', 'Wish list piece in stock', 'Opportunity going cold']) {
      if (!T(name).test(text)) fail(`rule missing: ${name}`)
    }
    if (!(await page.getByRole('button', { name: T('Save automatic follow-ups') }).count())) fail('no Save automatic follow-ups button')
    if (!(await page.getByRole('heading', { name: T('Ready-made messages') }).count())) fail('no Ready-made messages section')
    await page.screenshot({ path: resolve(OUT_DIR, 'sales-crm-settings.png'), fullPage: true })
  }],
  ['customer alerts panel', ids.customer && `/customers/${ids.customer}`, async (page) => {
    await page.getByRole('heading', { name: T('Alerts') }).waitFor({ timeout: 15000 })
    await page.getByRole('button', { name: T('Add alert') }).click()
    await page.getByText(T('Block the transaction until someone allowed to override approves it')).waitFor()
    await page.screenshot({ path: resolve(OUT_DIR, 'customer-alerts-form.png') })
    await page.getByRole('button', { name: TX('Cancel') }).click()
  }],
  // Item detail redesign (Eddy, 2026-12-10): margin line, below-melt notice,
  // pinned header, phone width. Read-only: nothing is saved.
  ['item detail layout', ids.item && `/inventory/${ids.item}`, async (page) => {
    const fail = (m) => { throw new Error(m) }
    await page.screenshot({ path: resolve(OUT_DIR, 'item-detail-top.png') })
    const body = await page.locator('body').innerText()
    console.log('   margin:', body.match(/Margin at list\s*\n?\s*([^\n]+)/)?.[1] ?? '(none)')
    console.log('   below melt:', body.match(/Below melt[^\n]*/)?.[0] ?? '(none)')
    const list = page.getByLabel(TX('List price'))
    const before = await list.inputValue()
    await list.fill('99999')
    if (await page.getByText(TP('Below melt. List price is {amount} under the full melt value.')).count()) fail('below-melt notice stayed above melt')
    await list.fill(before)
    await page.getByRole('tab', { name: T('Online store') }).click()
    if (await page.getByLabel(TX('Description')).isVisible()) fail('Details panel still shown on the Online store tab')
    await page.locator('textarea[name=online_description]').fill('Test text, not saved.')
    await page.screenshot({ path: resolve(OUT_DIR, 'item-detail-online-tab.png') })
    await page.locator('textarea[name=online_description]').fill('')
    await page.getByRole('tab', { name: T('Details') }).click()
    await page.mouse.move(800, 500)
    await page.mouse.wheel(0, 1600)
    await page.waitForTimeout(400)
    const save = page.getByRole('button', { name: T('Save changes') })
    const box = await save.boundingBox()
    if (!box || box.y < 0 || box.y > 120) fail('Save is not pinned at the top: ' + JSON.stringify(box))
    await page.screenshot({ path: resolve(OUT_DIR, 'item-detail-scrolled.png') })
    await page.mouse.wheel(0, -5000)
    await page.getByRole('button', { name: T('More') }).click()
    await page.screenshot({ path: resolve(OUT_DIR, 'item-detail-more.png') })
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForTimeout(400)
    const wide = await page.evaluate(() => document.documentElement.scrollWidth)
    if (wide > 400) fail('page wider than the phone: ' + wide)
    await page.screenshot({ path: resolve(OUT_DIR, 'item-detail-phone.png'), fullPage: true })
    await page.setViewportSize({ width: 1440, height: 900 })
  }],
  // A photo taken for the wrong repair item moves to a new item (Eddy,
  // 2026-12-10). Read-only: the draft is opened, never saved.
  ['repair photo move', ids.repairDraftPhotos && `/repair/new?draft=${ids.repairDraftPhotos}`, async (page) => {
    const fail = (m) => { throw new Error(m) }
    const rows = page.locator('table tbody tr')
    const before = await rows.count()
    await page.locator('table button', { hasText: T('Edit') }).first().click()
    await page.locator('dialog[open] nav button').first().click()
    const moves = page.locator(`dialog[open] select[aria-label="${EN_DICT.common.photoStrip.moveToLabel}"], dialog[open] select[aria-label="${ES_DICT.common.photoStrip.moveToLabel}"]`)
    const photos = await moves.count()
    console.log('   photos on item 1:', photos, '| rows before:', before)
    if (photos < 2) fail('no Move to… list on the photos')
    await moves.last().selectOption({ index: (await moves.last().locator('option').count()) - 1 })
    await page.waitForTimeout(500)
    const left = await moves.count()
    // The clerk stays on this item's photos to keep sorting.
    if ((await page.locator('dialog[open]').count()) !== 1) fail('the popup closed on the move')
    await page.screenshot({ path: resolve(OUT_DIR, 'repair-photo-move.png') })
    await page.keyboard.press('Escape')
    const after = await rows.count()
    console.log('   photos left:', left, '| rows after:', after)
    if (left !== photos - 1) fail('the photo did not leave item 1')
    if (after !== before + 1) fail('no new item for the photo')
  }],
  // Photo drag on the item page (Eddy, 2026-12-10: "doesn't work"). WRITES:
  // moves photo 2 to first, then puts it back.
  ['item photo drag', ids.item && `/inventory/${ids.item}`, async (page) => {
    const thumbs = page.locator(ARIA('Show this photo large'))
    const count = await thumbs.count()
    console.log('   thumbs:', count)
    // Nothing to drag on an item with fewer than two photos.
    if (count < 2) return
    const srcs = async () => page.locator(ARIA('Show this photo large', ' img')).evaluateAll((els) => els.map((e) => e.getAttribute('src').split('?')[0].slice(-12)))
    console.log('   before:', (await srcs()).join(' '))
    // Mouse: photo 2 onto photo 1.
    await thumbs.nth(1).dragTo(thumbs.nth(0))
    await page.waitForTimeout(3000)
    console.log('   mouse :', (await srcs()).join(' '))
    // A finger (touch events through CDP): photo 2 onto the large photo.
    const cdp = await page.context().newCDPSession(page)
    const from = await thumbs.nth(1).boundingBox()
    const to = await page.locator('[data-photo-drop="__main__"]').boundingBox()
    const pt = (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })
    const p0 = pt(from), p1 = pt(to)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p0] })
    for (let i = 1; i <= 10; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: p0.x + ((p1.x - p0.x) * i) / 10, y: p0.y + ((p1.y - p0.y) * i) / 10 }] })
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.waitForTimeout(3000)
    console.log('   touch :', (await srcs()).join(' '))
    console.log('   error :', await page.getByText(/not saved/).count())
    await page.screenshot({ path: resolve(OUT_DIR, 'item-photo-drag.png') })
  }],
  ['supplier catalog', '/inventory/supplier-catalog', async (page) => {
    // A saved item opens again with Edit (all its pictures); nothing is saved.
    const edit = page.getByRole('button', { name: TX('Edit') }).nth(1)
    if (await edit.count()) {
      await edit.click()
      const pic2 = new RegExp(`^(?:${words('Picture').map(esc).join('|')}) 2$`)
      await page.getByRole('button', { name: pic2 }).waitFor({ timeout: 20000 })
      await page.getByRole('button', { name: pic2 }).click()
      await page.waitForTimeout(1500)
      await page.screenshot({ path: resolve(OUT_DIR, 'supplier-catalog-edit.png') })
      await page.getByRole('button', { name: TX('Clear') }).click()
    }
    const style = page.getByLabel(TX('Style number'))
    if (!(await style.count())) return
    await style.fill('Y4479CAM')
    await page.getByRole('button', { name: T('Fill from Quality Gold') }).click()
    await page.getByLabel(TX('Description')).and(page.locator('input')).first().waitFor({ timeout: 20000 })
    await page.waitForFunction(() => [...document.querySelectorAll('input')].some((i) => i.value.includes('Cameo')), null, { timeout: 20000 })
    await page.locator('section img').first().evaluate((img) => img.complete || new Promise((r) => img.addEventListener('load', r, { once: true }))).catch(() => {})
    await page.screenshot({ path: resolve(OUT_DIR, 'supplier-catalog-fill.png'), fullPage: true })
    await page.getByRole('button', { name: TX('Clear') }).click()
  }],
  // Receive inventory → Add by item number (supplier catalog / Quality Gold). Read-only: never received.
  ['receiving by item number', '/inventory/receiving/new', async (page) => {
    const vendor = page.locator('select').first()
    const qg = await vendor.locator('option', { hasText: /quality ?gold/i }).first().getAttribute('value').catch(() => null)
    if (!qg) return
    await vendor.selectOption(qg)
    await page.getByRole('button', { name: T('Next') }).click()
    await page.getByLabel(T('Add by item number')).fill('Y4479CAM')
    await page.getByRole('button', { name: TX('Add item') }).click()
    const added = [
      TP('{style} added from Quality Gold. Check it below.', { style: 'Y4479CAM' }),
      TP('{style} added from your supplier catalog. Check it below.', { style: 'Y4479CAM' }),
    ]
    await page.getByText(new RegExp(added.map((r) => r.source).join('|'))).waitFor({ timeout: 20000 })
    await page.screenshot({ path: resolve(OUT_DIR, 'receiving-by-number.png'), fullPage: true })
  }],
  ['POS layaways', '/pos/layaways'],
  ['POS layaway detail', ids.layaway && `/pos/layaways/${ids.layaway}`],
  // Return items from an open layaway (patches/0210). Read-only: tick one
  // item, open the dialog, wait for the database's preview, Cancel.
  ['layaway return items (open)', ids.openLayawayMulti && `/pos/layaways/${ids.openLayawayMulti}`, async (page) => {
    await page.getByRole('checkbox', { name: new RegExp(`^(?:${words('Return').map(esc).join('|')}): `) }).first().check()
    await page.getByRole('button', { name: TP('Return selected ({n})', { n: '1' }) }).click()
    const dialog = page.getByRole('dialog')
    // exact: 'Working out the new total…' must not count as loaded.
    await dialog.getByText(TX('New total')).waitFor({ timeout: 20000 })
    await page.screenshot({ path: resolve(OUT_DIR, 'layaway-return-items-open.png') })
    await dialog.getByRole('button', { name: T('Cancel') }).click()
  }],
  // A paid-off layaway: Return all items opens the return screen, filled in.
  // Read-only: the return is never submitted.
  ['layaway return items (paid off)', ids.paidLayaway && `/pos/layaways/${ids.paidLayaway}`, async (page) => {
    await page.getByRole('button', { name: T('Return all items') }).click()
    await page.waitForURL(/\/pos\/returns\/new/)
    await page.getByText(T('Back to layaway')).waitFor()
    await page.screenshot({ path: resolve(OUT_DIR, 'layaway-return-items-paid.png') })
    // Split refund (patches/0211): a second way takes the rest. Read-only.
    await page.getByRole('button', { name: T('Split refund') }).click()
    await page.getByRole('button', { name: T('Remove') }).first().waitFor()
    await page.screenshot({ path: resolve(OUT_DIR, 'layaway-return-split.png') })
  }],
  // Undo a return (patches/0212). Read-only: open the dialog, Cancel.
  ['sale returns + undo dialog', ids.returnSale && `/pos/sales/${ids.returnSale}`, async (page) => {
    await page.getByRole('button', { name: T('Undo return') }).first().click()
    const dialog = page.getByRole('dialog')
    await dialog.getByText(TX('Take back from the customer')).or(dialog.getByText(T('Nothing to take back from the customer.'))).first().waitFor()
    await page.screenshot({ path: resolve(OUT_DIR, 'sale-return-undo.png') })
    await dialog.getByRole('button', { name: T('Cancel') }).click()
  }],
  ['POS live sale', '/pos/live'],
  // Help & updates (patches/0229): What's new lists entries; the report tab
  // shows the form. Read-only.
  ['help', '/help', async (page) => {
    const fail = (m) => { throw new Error(m) }
    const n = await page.locator('main ul > li').count()
    console.log("   what's new entries:", n)
    if (n === 0) fail("no What's new entries")
    await page.locator('nav button', { hasText: T('Report a problem') }).click()
    await page.locator('main select').first().waitFor({ timeout: 10000 })
    for (const r of await page.locator('main a[href^="/help/tickets/"]').allInnerTexts()) console.log('   report:', r.replace(/\s+/g, ' '))
  }],
  ['admin tickets', '/admin/tickets'],
  // Admin > Websites billing (patches/0257). READ-ONLY: never presses Save,
  // Move, Refresh or a comp switch (each calls Stripe or writes).
  ['admin websites billing', '/admin/billing/websites', async (page) => {
    const fail = (m) => { throw new Error(m) }
    await page.locator('main h1', { hasText: T('Websites billing') }).waitFor({ timeout: 10000 })
    if (await page.locator('main [role=alert]').count()) fail('the screen could not read its data')
    const prices = await page.locator('main section').first().locator('tbody tr').count()
    console.log('   price rows:', prices, '| stores:', await page.locator('main section').nth(2).locator('tbody tr').count())
    if (prices < 2) fail('the website + style prices are missing')
  }],
  // Admin > System health (patches/0234): the checks show; "Run a checkup
  // now" saves one checkup row (no email).
  ['admin health', '/admin/health', async (page) => {
    const fail = (m) => { throw new Error(m) }
    const cards = await page.locator('main section article').count()
    console.log('   checks:', cards, '| jobs:', await page.locator('main table').first().locator('tbody tr').count())
    if (cards < 10) fail('the checks are missing')
    await page.locator('main button', { hasText: T('Run a checkup now') }).click()
    await page.locator('main [role=status]', { hasText: /Saved:|Guardado:/ }).waitFor({ timeout: 60000 })
    console.log('   ' + (await page.locator('main [role=status]').first().innerText()).replace(/s+/g, ' '))
  }],
  // The help assistant (patches/0235, rule 67). The admin page is read-only.
  ['admin assistant', '/admin/assistant', async (page) => {
    const tabs = await page.locator('main [role=tab]').count()
    console.log('   tabs:', tabs)
    if (tabs !== 5) throw new Error('the assistant admin tabs are missing')
  }],
  // SMOKE_ASSISTANT=1 ASKS THE REAL MODEL (costs a few cents) at a store whose
  // assistant is on: opens the chat, asks, prints each answer and its buttons.
  // SMOKE_ASSISTANT_Q holds your own questions, separated by "|".
  ['assistant round trip', process.env.SMOKE_ASSISTANT === '1' && '/dashboard', async (page) => {
    const fail = (m) => { throw new Error(m) }
    const opener = page.locator(ARIA('Ask the assistant')).first()
    if (!(await opener.count())) fail('no assistant button in the header (is the store switch on?)')
    await opener.click()
    const panel = page.locator('section', { has: page.locator(ARIA('Ask a question…')) })
    const box = panel.locator('textarea')
    const questions = (process.env.SMOKE_ASSISTANT_Q ?? 'How do I close the register at the end of the day?')
      .split('|').map((q) => q.trim()).filter(Boolean)
    for (const [i, q] of questions.entries()) {
      const t0 = Date.now()
      await box.fill(q)
      await box.press('Enter')
      // The thumbs appear once the answer is saved.
      await panel.locator(ARIA('This helped')).nth(i).waitFor({ timeout: 120000 })
      if (await panel.locator('[role=alert]').count()) fail('the assistant answered with an error')
      const answer = await panel.locator('div.space-y-2:has(> div.rounded-xl)').nth(i).innerText()
      console.log(`   Q: ${q}\n   A (${((Date.now() - t0) / 1000).toFixed(1)}s): ${answer.replace(/\n+/g, '\n      ')}`)
    }
    await page.screenshot({ path: resolve(OUT_DIR, 'assistant-chat.png') })
    // Close and open again at once: the chat is still there. "New chat" clears it.
    await panel.locator(ARIA('Close')).click()
    await opener.click()
    if (!(await panel.locator(ARIA('This helped')).count())) fail('the chat was gone right after closing the panel')
    await panel.locator('button', { hasText: T('New chat') }).click()
    if (await panel.locator(ARIA('This helped')).count()) fail('"New chat" did not clear the chat')
    await panel.locator(ARIA('Close')).click()
    await opener.click()
    if (await panel.locator(ARIA('This helped')).count()) fail('the cleared chat came back')
    await page.screenshot({ path: resolve(OUT_DIR, 'assistant-chat-new.png') })
  }],
  // SMOKE_ASSISTANT=1, the same real model: on New repair ticket with NO customer
  // picked, "why can't I save this?" — the assistant must look at the screen
  // and say the customer is missing, and must NOT send a problem report.
  ['assistant reads the screen', process.env.SMOKE_ASSISTANT === '1' && '/repair/new', async (page) => {
    const fail = (m) => { throw new Error(m) }
    const opener = page.locator(ARIA('Ask the assistant')).first()
    if (!(await opener.count())) fail('no assistant button in the header (is the store switch on?)')
    await opener.click()
    const panel = page.locator('section', { has: page.locator(ARIA('Ask a question…')) })
    const box = panel.locator('textarea')
    const t0 = Date.now()
    await box.fill(process.env.SMOKE_ASSISTANT_STUCK ?? 'Why can\'t I save this ticket?')
    await box.press('Enter')
    await panel.locator(ARIA('This helped')).first().waitFor({ timeout: 120000 })
    if (await panel.locator('[role=alert]').count()) fail('the assistant answered with an error')
    const answer = await panel.locator('div.space-y-2:has(> div.rounded-xl)').first().innerText()
    console.log(`   A (${((Date.now() - t0) / 1000).toFixed(1)}s): ${answer.replace(/\n+/g, '\n      ')}`)
    await page.screenshot({ path: resolve(OUT_DIR, 'assistant-reads-screen.png') })
    if (!/customer|cliente/i.test(answer)) fail('the answer does not mention the missing customer')
    if (await panel.locator('button', { hasText: T('Open the report') }).count()) fail('a problem report was sent for something the screen explains')
    await panel.locator('button', { hasText: T('New chat') }).click()
  }],
  // How-to videos (patches/0233). Read-only.
  ['help videos', '/help/videos'],
  ['admin tutorials', '/admin/tutorials'],
  // Sol's own Instagram: accounts + posts (patches/0337).
  ['admin instagram', '/admin/social'],
  // SMOKE_ADMIN_SOCIAL=1 WRITES then removes: one photo through the upload
  // route (the bytes are checked, turned into a JPEG and kept in the private
  // platform-social bucket), then the file is taken out again.
  ['admin instagram photo upload', process.env.SMOKE_ADMIN_SOCIAL === '1' && '/admin/social', async (page) => {
    const fail = (m) => { throw new Error(m) }
    const up = await page.evaluate(async () => {
      const c = document.createElement('canvas')
      c.width = 640
      c.height = 480
      const g = c.getContext('2d')
      g.fillStyle = '#c9a227'
      g.fillRect(0, 0, 640, 480)
      const blob = await new Promise((r) => c.toBlob(r, 'image/png'))
      const body = new FormData()
      body.append('file', blob, 'smoke.png')
      const res = await fetch('/api/admin/social/photo', { method: 'POST', body })
      return { status: res.status, json: await res.json() }
    })
    if (up.status !== 200 || !up.json.ok || !/^platform\/[0-9a-f-]{36}\.jpg$/.test(up.json.path)) fail(`upload: ${JSON.stringify(up)}`)
    const { data: file, error } = await admin.storage.from('platform-social').download(up.json.path)
    if (error || !file) fail(`the photo is not in the bucket: ${error?.message}`)
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (!(bytes[0] === 0xff && bytes[1] === 0xd8)) fail('the stored photo is not a JPEG')
    const rm = await admin.storage.from('platform-social').remove([up.json.path])
    if (rm.error) fail(`could not remove the smoke photo: ${rm.error.message}`)
  }],
  // SMOKE_TUTORIAL=1 WRITES then removes: add a video, see it on the staff page.
  ['tutorial round trip', process.env.SMOKE_TUTORIAL === '1' && '/admin/tutorials', async (page) => {
    const fail = (m) => { throw new Error(m) }
    const title = `Smoke video ${Date.now()}`
    await page.locator('main button', { hasText: T('Add a video') }).click()
    await page.locator('main section input').first().fill('https://youtu.be/aqz-KE-bpKQ')
    await page.locator('main section input').nth(2).fill(title)
    await page.locator('main section button', { hasText: T('Save video') }).click()
    await page.locator('main li', { hasText: title }).waitFor({ timeout: 15000 })
    await page.goto(`${BASE}/help/videos`)
    const card = page.locator('main li', { hasText: title })
    if ((await card.count()) !== 1) fail('the video is not on How-to videos')
    await card.locator('button').first().click()
    await card.locator('iframe').waitFor({ timeout: 10000 })
    await page.screenshot({ path: resolve(OUT_DIR, 'help-videos-playing.png') })
    await page.goto(`${BASE}/admin/tutorials`)
    const row = page.locator('main li', { hasText: title })
    await row.locator('button[aria-label]').last().click()
    await row.locator('button', { hasText: T('Yes, remove') }).click()
    await row.waitFor({ state: 'detached', timeout: 15000 })
  }],
  // Admin > Login history (patches/0232): this run's own sign-in is on it.
  ['admin login history', '/admin/login-history', async (page) => {
    const fail = (m) => { throw new Error(m) }
    const rows = await page.locator('main tbody tr').count()
    console.log('   rows:', rows)
    if (rows < 2) fail('no sign-ins listed')
  }],
  // The header button: a picture of the page, then the form with it attached.
  // Writes nothing (the form is not sent).
  ['report problem button', '/dashboard', async (page) => {
    const fail = (m) => { throw new Error(m) }
    await page.locator(ARIA('Report a problem')).first().click()
    await page.locator('dialog[open] button', { hasText: T('Take the picture') }).click()
    await page.waitForURL(/\/help\?tab=report/, { timeout: 30000 })
    await page.locator('main section img').first().waitFor({ timeout: 15000 })
    const pics = await page.locator('main section img').count()
    console.log('   pictures on the form:', pics)
    if (pics !== 1) fail('the screen picture is not on the form')
    await page.screenshot({ path: resolve(OUT_DIR, 'report-problem-button.png') })
  }],
  // Admin > Tenants > Menu: the Settings page cards control. Read-only.
  ['admin settings cards', `/admin/tenants/${tenantId}/menu`, async (page) => {
    const fail = (m) => { throw new Error(m) }
    const boxes = await page.locator('input[id^="card-"]').count()
    console.log('   cards:', boxes)
    if (boxes < 20) fail('the Settings cards control is missing')
  }],
  // Menu style (patches/0231): a theme click repaints the preview. Not saved.
  ['admin menu style', ids.storeType && `/admin/store-types/${ids.storeType}`, async (page) => {
    const fail = (m) => { throw new Error(m) }
    await page.locator('button[aria-pressed]', { hasText: T('Rose') }).click()
    const bg = await page.locator('nav[aria-label="Primary"]').last().evaluate((el) => getComputedStyle(el).backgroundColor)
    console.log('   preview background:', bg)
    if (bg !== 'rgb(74, 29, 47)') fail('the preview did not take the Rose colors')
    await page.locator('nav[aria-label="Primary"]').last().scrollIntoViewIfNeeded()
    await page.screenshot({ path: resolve(OUT_DIR, 'admin-menu-style.png') })
  }],
  // SMOKE_SETTINGS_CARDS=1 WRITES then puts it back: hide Tags, check the
  // Settings page, Show all again.
  ['settings cards hide + restore', process.env.SMOKE_SETTINGS_CARDS === '1' && `/admin/tenants/${tenantId}/menu`, async (page) => {
    const fail = (m) => { throw new Error(m) }
    const box = page.locator('input[id="card-/settings/tags"]')
    await box.uncheck()
    await page.locator('button', { hasText: T('Save cards') }).click()
    await page.locator('[role=status]', { hasText: T('Settings cards saved.') }).waitFor({ timeout: 15000 })
    await page.goto(`${BASE}/settings`)
    const hidden = await page.locator('main a[href="/settings/tags"]').count()
    await page.screenshot({ path: resolve(OUT_DIR, 'settings-cards-hidden.png') })
    await page.goto(`${BASE}/admin/tenants/${tenantId}/menu`)
    await page.locator('section:has(input[id^="card-"]) button', { hasText: T('Show all') }).click()
    await page.locator('button', { hasText: T('Save cards') }).click()
    await page.locator('[role=status]', { hasText: T('Settings cards saved.') }).waitFor({ timeout: 15000 })
    await page.goto(`${BASE}/settings`)
    const back = await page.locator('main a[href="/settings/tags"]').count()
    console.log('   tags card hidden:', hidden, '| back:', back)
    if (hidden !== 0) fail('the Tags card still showed')
    if (back !== 1) fail('the Tags card did not come back')
  }],
  // SMOKE_HELP_TICKET=1 WRITES + EMAILS: files a report, answers it on Admin >
  // Tickets, checks the reporter sees the answer, then closes it.
  ['help ticket round trip', process.env.SMOKE_HELP_TICKET === '1' && '/help?tab=report', async (page) => {
    const fail = (m) => { throw new Error(m) }
    const stamp = `Smoke test ${new Date().toISOString()}`
    await page.locator('main input:not([type=file])').first().fill(stamp)
    await page.locator('main textarea').first().fill('Automatic test of Help & updates. Please ignore.')
    await page.locator('main input[type=file]').first().setInputFiles(resolve(OUT_DIR, 'repair-photo-move.png'))
    await page.waitForTimeout(1500)
    await page.locator('main button', { hasText: T('Send to Sol Pawn') }).click()
    await page.locator('main a', { hasText: stamp }).waitFor({ timeout: 30000 })
    await page.locator('main a', { hasText: stamp }).click()
    await page.waitForURL(/\/help\/tickets\//)
    const ticketId = page.url().split('/').pop()
    if ((await page.locator('main img').count()) < 1) fail('the picture is not on the ticket')
    // Answer it as Sol Pawn.
    await page.goto(`${BASE}/admin/tickets/${ticketId}`)
    await page.locator('#ticket-reply').fill('Smoke answer from Sol Pawn.')
    await page.locator('main button', { hasText: TX('Send') }).click()
    // Sent = the box is empty again and the answer is in the conversation.
    await page.waitForFunction(() => document.querySelector('#ticket-reply')?.value === '', null, { timeout: 30000 })
    await page.locator('main li', { hasText: 'Smoke answer from Sol Pawn.' }).waitFor({ timeout: 30000 })
    // The reporter sees "New answer" on their list.
    await page.goto(`${BASE}/help?tab=report`)
    const row = page.locator('main a', { hasText: stamp })
    await row.waitFor({ timeout: 30000 })
    console.log('   reporter row:', (await row.innerText()).replace(/\s+/g, ' '))
    if ((await row.locator('span', { hasText: T('New answer') }).count()) !== 1) fail('no "New answer" on the report')
    await row.scrollIntoViewIfNeeded()
    await page.screenshot({ path: resolve(OUT_DIR, 'help-report.png') })
    // The banner on every page until the answer is opened.
    await page.goto(`${BASE}/dashboard`)
    const banner = page.locator('main [role=status]', { hasText: T('Read the answer') })
    if ((await banner.count()) !== 1) fail('no answer banner on the dashboard')
    await page.screenshot({ path: resolve(OUT_DIR, 'answer-banner.png') })
    await banner.locator('a', { hasText: T('Read the answer') }).click()
    await page.waitForURL(/\/help\/tickets\//)
    // Gone from the frame without a reload (the page refreshes it once).
    await page
      .locator('main [role=status]', { hasText: T('Read the answer') })
      .waitFor({ state: 'detached', timeout: 15000 })
      .catch(() => fail('the banner stayed after reading'))
    // Close it.
    await page.goto(`${BASE}/admin/tickets/${ticketId}`)
    await page.locator('aside select').selectOption('closed')
    await page.locator('aside button', { hasText: T('Save status') }).click()
    await page.locator('aside', { hasText: T('Saved.') }).waitFor({ timeout: 15000 })
    await page.screenshot({ path: resolve(OUT_DIR, 'admin-ticket.png') })
    console.log('   ticket:', ticketId)
  }],
  ['admin tenants', '/admin/tenants'],
  ['admin tenants deleted', '/admin/tenants?view=deleted'],
  ['admin tenant store', `/admin/tenants/${tenantId}`],
  ['admin tenant modules', `/admin/tenants/${tenantId}?tab=modules`],
  ['admin tenant chain', `/admin/tenants/${tenantId}?tab=chain`],
  ['admin tenant billing', `/admin/tenants/${tenantId}?tab=billing`],
  ['admin tenant data', `/admin/tenants/${tenantId}?tab=data`],
  ['settings data export', '/settings/data'],
  ['reports hub', '/reports'],
  ['police report', '/reports/police-report'],
  ['daily register', '/reports/daily-register'],
  ['sales tax report', '/reports/sales-tax'],
  ['inventory turn', '/reports/inventory-turn'],
  ['pawn aging', '/reports/pawn-aging'],
  ['pawn audit', '/reports/pawn-audit'],
  ['dashboard', '/dashboard'],
  ['receiving list', '/inventory/receiving'],
  ['receiving vendors', '/inventory/receiving/vendors'],
  ['receiving wizard', '/inventory/receiving/new'],
  ['receiving receipt', ids.receipt && `/inventory/receiving/${ids.receipt}`],
  ['receiving vendor account', ids.vendor && `/inventory/receiving/vendors/${ids.vendor}`],
  // Pay vendor: oldest-first fills the invoice; then $1 MORE than owed must
  // be refused by the database (vendor_payment_record rolls back — nothing
  // is written). Skipped when the vendor owes nothing.
  ['receiving pay dialog', ids.vendor && `/inventory/receiving/vendors/${ids.vendor}`, async (page) => {
    const pay = page.getByRole('button', { name: T('Pay vendor') })
    if ((await pay.count()) === 0) return
    await pay.click()
    const dialog = page.getByRole('dialog')
    const owedCell = dialog.locator('tbody tr').first().locator('td').nth(2)
    const owed = Number((await owedCell.innerText()).replace(/[$,]/g, ''))
    await dialog.getByLabel(TX('Amount')).fill(String(owed))
    await dialog.getByRole('button', { name: T('Apply oldest first') }).click()
    await page.screenshot({ path: resolve(OUT_DIR, 'receiving-pay-dialog.png') })
    const over = (owed + 1).toFixed(2)
    await dialog.getByLabel(TX('Amount')).fill(over)
    await dialog.locator('tbody input').first().fill(over)
    await dialog.getByRole('button', { name: T('Record payment') }).click()
    await dialog.getByText(T('That is more than what is left on an invoice.')).waitFor({ timeout: 15000 })
  }],
  // Eddy's case (2026-11-29): group by gram, "1.2g" typed with its unit, a
  // spare empty row. Read-only: stops on the Items step (needs a vendor).
  ['receiving wizard items', '/inventory/receiving/new', async (page) => {
    const vendor = page.locator('select').first()
    if ((await vendor.locator('option').count()) < 2) return
    await vendor.selectOption({ index: 1 })
    await page.getByRole('button', { name: T('Next') }).click()
    await page.getByRole('radio', { name: T('Group by gram') }).click()
    await page.getByPlaceholder('0.00').fill('70.00')
    await page.getByLabel(T('Group weight (g)')).fill('800')
    await page.getByLabel(TX('Description')).fill('Diamond Ring')
    await page.getByLabel(TX('Weight (g)')).fill('1.2g')
    await page.getByLabel(TX('List price')).fill('200.00')
    await page.getByRole('button', { name: T('Add piece') }).click()
    await page.getByText('$56,000.00').first().waitFor()
  }],
  // The QR flyer of the online store (Eddy, 2026-12-16): both layouts, both
  // languages; a picture of each, and the print view of the portrait one.
  ...[['portrait', 'en'], ['landscape', 'en'], ['portrait', 'es'], ['landscape', 'es']].map(([layout, lang]) => [
    `qr flyer ${layout} ${lang}`,
    `/pos/online-store/flyer?layout=${layout}&lang=${lang}`,
    async (page) => {
      const sheet = page.locator('.flyer-sheet')
      if (!(await sheet.count())) return // the online store is not public in this shop: the page says so
      await sheet.screenshot({ path: resolve(OUT_DIR, `flyer-${layout}-${lang}.png`) })
      if (layout === 'portrait' && lang === 'en') {
        await page.emulateMedia({ media: 'print' })
        await page.screenshot({ path: resolve(OUT_DIR, 'flyer-portrait-en-print.png'), fullPage: true })
        await page.emulateMedia({ media: 'screen' })
      }
    },
  ]),
  // The dashboard's online store buttons (top right) open the flyer; Settings → Online store has them too.
  ['dashboard online store buttons', '/dashboard', async (page) => {
    const flyer = page.getByRole('link', { name: T('Print QR flyer') })
    if (!(await flyer.count())) return // online store not public here
    await page.getByRole('link', { name: T('QR flyer — landscape') }).waitFor()
    await page.getByRole('link', { name: T('View public store') }).waitFor()
    await page.screenshot({ path: resolve(OUT_DIR, 'dashboard-header-online-store.png'), clip: { x: 0, y: 0, width: 1440, height: 260 } })
    await flyer.click()
    await page.locator('.flyer-sheet').waitFor()
  }],
  ['settings online store buttons', '/settings/store', async (page) => {
    if (!(await page.getByRole('link', { name: T('Print QR flyer') }).count())) return
    await page.getByRole('link', { name: T('View public store') }).waitFor()
    await page.screenshot({ path: resolve(OUT_DIR, 'settings-store-header-online-store.png') })
  }],
  // The metal calculator opens at the buying rates; type 1 oz t of 14K.
  ['dashboard metal calculator', '/dashboard', async (page) => {
    await page.getByTitle(/^(Open the metal calculator|Abrir la calculadora de metales)$/).first().click()
    await page.getByRole('dialog').locator('tbody input').nth(3).fill('1')
  }],
  ['customers', '/customers'],
  ['customers merge', '/customers/merge'],
  ['sale history', '/pos/sales'],
  ['sale history (customer)', ids.customer && `/pos/sales?customer=${ids.customer}&status=completed`],
  // The header search's "See all" links (customer name / ticket number).
  ['sale history search', '/pos/sales?q=eddy'],
  ['inventory', '/inventory'],
  ['inventory detail', ids.item && `/inventory/${ids.item}`],
  ['pawn', '/pawn'],
  ['loan detail', ids.loan && `/pawn/${ids.loan}`],
  ['repair', '/repair'],
  ['repair detail', ids.repair && `/repair/${ids.repair}`],
  ['repair search', '/repair?q=eddy&status=all&showAll=1'],
  ['repair board', '/repair/board'],
  ['repair my jobs', '/repair/my-jobs'],
  ['repair bench stock', '/repair/bench-stock'],
  ['repair new', '/repair/new'],
  // Brief Phase 0 (spot prices: fallback chain, fetch log, stale banner).
  ['P0 spot prices', '/inventory/spot-prices'],
  // Brief Phase 1 (tracking link + stages) and Phase 2 (custom quotes).
  ['P1 repair stages settings', '/settings/repair-stages'],
  ['P2 quotes list', '/repair/quotes'],
  ['P2 quote new', '/repair/quotes/new'],
  ['P2 quote detail', ids.quote && `/repair/quotes/${ids.quote}`],
  ['P2 quote edit', ids.quote && `/repair/quotes/${ids.quote}/edit`],
  ['P2 quote settings', '/settings/custom-quotes'],
  // Brief Phase 4.1 (bench calculators) + 4.2 (inventory fields).
  ['P4 bench tools', '/tools'],
  // Gem Chase: press Start and play a few seconds before the screenshot.
  ['P4 game', '/tools/game', async (page) => {
    await page.getByRole('button', { name: /^(Start|Empezar)$/ }).click()
    for (const key of ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown']) {
      await page.keyboard.press(key)
      await page.waitForTimeout(1200)
    }
  }],
  // Gem Solitaire: deal, turn the stock, tap the column tops, drag one, undo.
  ['P4 solitaire', '/tools/solitaire', async (page) => {
    await page.getByRole('button', { name: /^(Deal the cards|Repartir)$/ }).click()
    const stock = page.locator('button[aria-label^="Stock"], button[aria-label^="Mazo"]')
    for (let i = 0; i < 3; i++) await stock.click()
    for (let c = 0; c < 7; c++) {
      const top = page.locator(`[data-drop="t${c}"] > div`).last()
      await top.click({ force: true })
    }
    const from = page.locator('[data-drop="t6"] > div').last()
    const to = page.locator('[data-drop="t0"]')
    const a = await from.boundingBox(); const b = await to.boundingBox()
    if (a && b) {
      await page.mouse.move(a.x + a.width / 2, a.y + 10)
      await page.mouse.down()
      await page.mouse.move(b.x + b.width / 2, b.y + 40, { steps: 8 })
      await page.mouse.up()
    }
    await page.getByRole('button', { name: /^(Undo|Deshacer)$/ }).click()
    console.log('    solitaire tab title:', await page.title())
  }],
  // Repair quick intake (phone): read-only — typing a number, never Generate
  // or Save (both would write in the real shop).
  ['repair quick intake', '/repair/quick', async (page) => {
    await page.getByRole('textbox').first().fill('9999')
    await page.getByRole('button', { name: /^(Next: photos|Siguiente: fotos)$/ }).click()
  }],
  ['P4 inventory new', '/inventory/new'],
  ['P4 settings general', '/settings/general'],
  ['P4 collections', '/collections'],
  // Brief Phase 3 (two-way metal counter: buy + sell).
  ['P3 sell metal', '/buy/sell'],
  ['P3 metal sale receipt', ids.metalSale && `/buy/sell/${ids.metalSale}`],
  // PDF routes: Chrome's viewer renders them; the harness only sees status + console.
  ['print repair ticket PDF', ids.repair && `/api/print/repair/${ids.repair}`],
  ['print quote PDF', ids.quote && `/api/print/quote/${ids.quote}`],
  // PLAN-2026-11-13 Phase 1 — item tags (test=1: never stamps tag_printed_at).
  ['T1 tags settings', '/settings/tags'],
  ['T1 needs-tag filter', '/inventory?tag=needed'],
  ['T1 item saved prompt', ids.item && `/inventory/${ids.item}?saved=1`],
  ['T1 item tag PDF', ids.item && `/api/print/tags?kind=inventory&test=1&ids=${ids.item}`],
  ['T1 collateral labels PDF', ids.loan && `/api/print/tags?kind=collateral&loan=${ids.loan}`],
  ['T1 repair label PDF', ids.repair && `/api/print/tags?kind=repair&ticket=${ids.repair}`],
  // PLAN-2026-11-13 Phase 2a — count sessions (read-only pages; no count is started).
  ['T2 counts', '/inventory/counts'],
  ['T2 counts report', '/reports/counts'],
  ['T2 counts report PDF', '/api/reports/counts/pdf'],
  // PLAN-2026-11-13 Phase 3 — online store (staff side; read-only).
  ['T3 online orders', '/pos/online-orders'],
  ['T3 online orders all', '/pos/online-orders?tab=all'],
  ['T3 store settings', '/settings/store'],
  ['Storefront websites', '/settings/store/websites'],
  ['Quick sale buttons', '/settings/quick-sale'],
  ['Card reader', '/settings/card-reader'],
  ['T3 daily register', '/reports/daily-register'],
  ['pos', '/pos'],
  ['settings hub', '/settings'],
  ['team', '/team'],
  ['audit', '/audit'],
]
  .filter(([, p]) => p)
  .filter(([label, p]) => !ONLY || p.includes(ONLY) || label.includes(ONLY))
  .flatMap((r) => Array.from({ length: REPEAT }, () => r))

// A leaked dictionary key rendered as text: lowercase head, 3+ dotted segments.
const KEY_RE = /^[a-z][a-zA-Z0-9]*(?:\.[a-zA-Z][a-zA-Z0-9]*){2,}$/

const exe = findBrowser()
if (!exe) {
  console.error('smoke-browser: no Chrome/Edge found. Install one, or set SMOKE_EXE.')
  process.exit(1)
}
console.log(`browser : ${exe}`)
console.log(`base    : ${BASE}`)
console.log(`user    : ${target.email}  (superadmin)`)
console.log(`tenant  : ${tenantId}`)
console.log(`ids     : ${JSON.stringify(ids)}`)

let gatesBefore = null
if (WITH_GATES) {
  const { data } = await admin.from('settings')
    .select('store_credit_enabled, consignment_enabled')
    .eq('tenant_id', tenantId).maybeSingle()
  gatesBefore = data
  await admin.from('settings')
    .update({ store_credit_enabled: true, consignment_enabled: true })
    .eq('tenant_id', tenantId)
  console.log(`gates   : forced ON for this run (were ${JSON.stringify(data)})`)
}

mkdirSync(OUT_DIR, { recursive: true })

const results = []
// --auto-accept-this-tab-capture: the header's Report a problem picture
// (getDisplayMedia) is accepted without the share prompt.
const browser = await chromium.launch({ executablePath: exe, headless: !HEADED, args: ['--auto-accept-this-tab-capture'] })
try {
  // SMOKE_WIDTH=390 checks phone width.
  const context = await browser.newContext({ viewport: { width: Number(process.env.SMOKE_WIDTH) || 1440, height: 900 } })
  await context.addCookies(
    [...jar.entries()].map(([name, value]) => ({
      name, value, domain: 'localhost', path: '/',
    })),
  )

  // The steps that END this run's sign-in go last: every step after them
  // would run signed out (the 2026-12-10 full run redirected every later
  // route to /login).
  const SIGNS_OUT = new Set(['sign-in ended', 'sign-out: next click'])
  const ordered = [...ROUTES.filter(([l]) => !SIGNS_OUT.has(l)), ...ROUTES.filter(([l]) => SIGNS_OUT.has(l))]
  for (const [label, path, act] of ordered) {
    const consoleErrors = []
    const pageErrors = []
    const badRequests = []
    const page = await context.newPage()

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text().slice(0, ERR_CHARS))
    })
    page.on('pageerror', (err) => pageErrors.push(String(err.message).slice(0, ERR_CHARS)))
    page.on('response', (res) => {
      const u = res.url()
      if (res.status() >= 400 && u.startsWith(BASE)) {
        badRequests.push(`${res.status()} ${u.replace(BASE, '')}`)
      }
    })

    const t0 = Date.now()
    let status = '?'
    let landed = path
    try {
      const res = await page.goto(BASE + path, { waitUntil: 'networkidle', timeout: 45000 })
      status = res?.status() ?? '?'
      // Path + query: routes with a query string must not read as redirects.
      const u = new URL(page.url())
      landed = u.pathname + u.search
      // Give hydration a beat to throw if it is going to.
      await page.waitForTimeout(400)
      // A route may also drive the page before its screenshot.
      if (act) await act(page)
    } catch (e) {
      status = 'NAV'
      pageErrors.push('navigation: ' + e.message.slice(0, 160))
    }
    const ms = Date.now() - t0

    // Scan rendered text for untranslated dictionary keys.
    let echoes = []
    try {
      echoes = await page.evaluate((src) => {
        const re = new RegExp(src)
        const out = new Set()
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          const t = n.textContent.trim()
          if (t && t.length < 90 && re.test(t)) out.add(t)
        }
        return [...out].slice(0, 5)
      }, KEY_RE.source)
    } catch { /* page already torn down */ }

    let shot = ''
    try {
      shot = resolve(OUT_DIR, `${label.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png`)
      await page.screenshot({ path: shot, fullPage: process.env.SMOKE_FULL_PAGE === '1' })
    } catch { shot = '' }

    await page.close()

    const problems = []
    if (typeof status === 'number' && status >= 400) problems.push(`HTTP ${status}`)
    if (landed !== path) problems.push(`redirected -> ${landed}`)
    if (pageErrors.length) problems.push(`UNCAUGHT: ${pageErrors[0]}`)
    if (consoleErrors.length) problems.push(`console(${consoleErrors.length}): ${consoleErrors[0]}`)
    if (badRequests.length) problems.push(`req: ${[...new Set(badRequests)].slice(0, 2).join(', ')}`)
    if (echoes.length) problems.push(`i18n echo: ${echoes.join(', ')}`)

    results.push({ label, path, status, ms, problems, shot })
    const mark = problems.length ? '!!' : '  '
    console.log(
      `${mark} ${String(status).padEnd(4)} ${String(ms + 'ms').padStart(7)}  ${label.padEnd(26)} ${problems.length ? problems.join(' | ') : 'clean'}`,
    )
  }
} finally {
  await browser.close()
  // This run's sign-in ends with it — it would sit on the account's list of
  // devices (patches/0225). Already gone after "sign-in ended": ignored.
  await admin.auth.admin.signOut(smokeAccessToken, 'local').catch(() => {})
  if (WITH_GATES) {
    await admin.from('settings')
      .update({
        store_credit_enabled: gatesBefore?.store_credit_enabled ?? false,
        consignment_enabled: gatesBefore?.consignment_enabled ?? false,
      })
      .eq('tenant_id', tenantId)
    const { data: after } = await admin.from('settings')
      .select('store_credit_enabled, consignment_enabled')
      .eq('tenant_id', tenantId).maybeSingle()
    console.log(`gates   : restored -> ${JSON.stringify(after)}`)
  }
}

const bad = results.filter((r) => r.problems.length)
console.log(`\n${results.length - bad.length}/${results.length} clean · screenshots in ${OUT_DIR}`)
if (bad.length) {
  console.log('\nfailures:')
  for (const r of bad) {
    console.log(`  ${r.path}\n    ${r.problems.join('\n    ')}`)
    if (r.shot) console.log(`    shot: ${r.shot}`)
  }
}
process.exit(bad.length ? 1 : 0)
