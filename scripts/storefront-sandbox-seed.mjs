#!/usr/bin/env node
/**
 * Photos for the Storefront API sandbox's demo shop, "Sol Demo Jewelers"
 * (patches/0267 made the shop, its tax lines and its 12 DEMO-… pieces).
 *
 * Every DEMO- piece with no photo gets one: a plain placeholder drawn here
 * (sharp, from an SVG — a soft background, a simple shape for its category,
 * "DEMO" and its SKU). No real photo, no customer or shop data. Uploaded to
 * the PRIVATE bucket inventory-photos at <tenant>/<item>/<uuid>.png, one
 * inventory_item_photos row (main photo), exactly like an uploaded photo.
 *
 * Idempotent: a piece that has a photo is left alone. Touches the demo shop
 * ONLY (storefront_sandbox_tenant()).
 *
 * Usage: node scripts/storefront-sandbox-seed.mjs
 * Env (.env.local): NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 */

import { existsSync, readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import sharp from 'sharp'

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const envFile = resolve(projectRoot, '.env.local')
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key) {
  console.error('[sandbox-seed] NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing')
  process.exit(2)
}
const db = createClient(url, key, { auth: { persistSession: false } })
const BUCKET = 'inventory-photos'

const COLORS = {
  gold: ['#f6e7b4', '#c9a227'],
  white_gold: ['#eef1f5', '#9aa5b1'],
  rose_gold: ['#f7ded6', '#c97b63'],
  silver: ['#eceff3', '#8a96a3'],
  stainless_steel: ['#e6e9ed', '#6b7785'],
}

function shape(category, color) {
  switch (category) {
    case 'ring':
      return `<circle cx="600" cy="560" r="230" fill="none" stroke="${color}" stroke-width="70"/><circle cx="600" cy="320" r="70" fill="#ffffff" stroke="${color}" stroke-width="16"/>`
    case 'chain':
    case 'necklace':
      return Array.from({ length: 9 }, (_, i) => {
        const x = 220 + i * 95
        const y = 420 + Math.sin(i / 2.5) * 120
        return `<ellipse cx="${x}" cy="${y}" rx="55" ry="34" fill="none" stroke="${color}" stroke-width="22"/>`
      }).join('')
    case 'bracelet':
      return `<ellipse cx="600" cy="560" rx="300" ry="190" fill="none" stroke="${color}" stroke-width="60"/>`
    case 'earrings':
      return `<circle cx="440" cy="560" r="150" fill="none" stroke="${color}" stroke-width="40"/><circle cx="760" cy="560" r="150" fill="none" stroke="${color}" stroke-width="40"/>`
    case 'pendant':
      return `<rect x="560" y="300" width="80" height="420" rx="16" fill="${color}"/><rect x="440" y="400" width="320" height="80" rx="16" fill="${color}"/>`
    case 'watch':
      return `<rect x="520" y="180" width="160" height="760" rx="40" fill="${color}" opacity="0.55"/><circle cx="600" cy="560" r="190" fill="#ffffff" stroke="${color}" stroke-width="40"/><line x1="600" y1="560" x2="600" y2="440" stroke="#1e293b" stroke-width="14"/><line x1="600" y1="560" x2="690" y2="600" stroke="#1e293b" stroke-width="10"/>`
    default:
      return `<circle cx="600" cy="560" r="250" fill="${color}"/><circle cx="600" cy="560" r="200" fill="none" stroke="#ffffff" stroke-width="10"/>`
  }
}

function svgFor(item) {
  const [bg, fg] = COLORS[item.metal] ?? COLORS.silver
  const sku = String(item.sku).replace(/[<&>]/g, '')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" viewBox="0 0 1200 1200">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="${bg}"/></linearGradient></defs>
  <rect width="1200" height="1200" fill="url(#g)"/>
  ${shape(item.category, fg)}
  <text x="600" y="1010" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="64" font-weight="700" fill="#1e293b">DEMO</text>
  <text x="600" y="1080" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="40" fill="#475569">${sku}</text>
</svg>`
}

const { data: tenantId, error: tErr } = await db.rpc('storefront_sandbox_tenant')
if (tErr) throw new Error(`storefront_sandbox_tenant: ${tErr.message}`)
if (!tenantId) {
  console.error('[sandbox-seed] no demo shop — apply patches/0267 first')
  process.exit(1)
}

const { data: items, error: iErr } = await db
  .from('inventory_items')
  .select('id, sku, category, metal')
  .eq('tenant_id', tenantId)
  .like('sku', 'DEMO-%')
  .is('deleted_at', null)
if (iErr) throw new Error(`inventory_items: ${iErr.message}`)

let added = 0
for (const item of items ?? []) {
  const { count, error: cErr } = await db
    .from('inventory_item_photos')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
    .eq('item_id', item.id)
    .is('deleted_at', null)
  if (cErr) throw new Error(`inventory_item_photos: ${cErr.message}`)
  if ((count ?? 0) > 0) continue
  const png = await sharp(Buffer.from(svgFor(item))).png().toBuffer()
  const path = `${tenantId}/${item.id}/${randomUUID()}.png`
  const up = await db.storage.from(BUCKET).upload(path, png, { contentType: 'image/png', upsert: false })
  if (up.error) throw new Error(`upload ${item.sku}: ${up.error.message}`)
  const { error: pErr } = await db.from('inventory_item_photos').insert({
    tenant_id: tenantId,
    item_id: item.id,
    storage_path: path,
    mime_type: 'image/png',
    byte_size: png.length,
    position: 0,
    is_primary: true,
  })
  if (pErr) {
    await db.storage.from(BUCKET).remove([path])
    throw new Error(`photo row ${item.sku}: ${pErr.message}`)
  }
  added++
  console.log(`[sandbox-seed] ${item.sku}: photo added`)
}
console.log(`[sandbox-seed] done — ${added} photo(s) added, ${(items ?? []).length} demo pieces`)
