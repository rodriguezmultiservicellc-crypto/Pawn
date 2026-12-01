#!/usr/bin/env node
/**
 * Copy a shop's customers, stock and setup into another shop (Eddy,
 * 2026-12-01: "the test shop is going to be the actual real shop … transfer
 * as much as possible except sales, pawns, repairs and payments — only
 * inventory and customers").
 *
 * Usage:
 *   node scripts/copy-shop.mjs dry-run --from <uuid> --to <uuid> --user <uuid>
 *   node scripts/copy-shop.mjs commit  --from <uuid> --to <uuid> --user <uuid>
 *   node scripts/copy-shop.mjs files   --from <uuid> --to <uuid>
 *
 * dry-run runs the whole copy and ends in RAISE, so nothing stays; its error
 * message carries the totals. commit is ONE transaction that checks its own
 * totals and aborts on any difference. It refuses a target that already has
 * customers or stock, so it can never run twice. files copies the storage
 * objects the copied rows point at (ID scans, signatures, item photos) —
 * safe to run again.
 *
 * COPIED (the source shop keeps everything it has):
 *   - every customer (deleted / merged ones too, so the xPawn loan importer,
 *     which follows customer_merges, finds the same people), with
 *     legacy_ref, text consent + its history, ID documents. A portal login
 *     (auth_user_id) stays with the source shop: one login = one customer.
 *   - stock that is AVAILABLE, not a firearm (a firearm enters a shop only
 *     through its gun log — rule 43) and not held for an order, with its
 *     photos and stones and its SKU. Links to receipts, loans, repairs,
 *     consignors are dropped: those records are not copied.
 *   - settings (except Twilio — rule 17 — Stripe, and the tax total, which
 *     the tax_rates trigger owns), the LeadsOnline password, message
 *     templates, label templates, quick-sale buttons, metal price
 *     multipliers, bench materials (list only, no balances), vendors, the
 *     business profile, Google reviews cache.
 *   - counters: inventory SKU (copied SKUs never collide with new ones) and
 *     the buy ticket at xPawn's count (21667, rule 30). The pawn ticket
 *     counter is left to the xPawn loan importer, which sets it.
 * MOVED: shop name / DBA (the two shops swap names), the online store
 *   (public_slug, pages, hours), LeadsOnline agency store number, FFL
 *   license fields, has_firearms, share_market_data.
 * NOT COPIED: pawns, buys, sales, layaways, repairs, payments, receipts and
 *   vendor payments, compliance_log, the gun log, message history.
 */

import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const envFile = resolve(projectRoot, '.env.local')
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const mode = process.argv[2]
const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? process.argv[i + 1] : undefined
}
const from = arg('from')
const to = arg('to')
const user = arg('user')
if (!['dry-run', 'commit', 'files'].includes(mode) || !UUID.test(from ?? '') || !UUID.test(to ?? '')
    || (mode !== 'files' && !UUID.test(user ?? '')) || from === to) {
  console.error('usage: node scripts/copy-shop.mjs dry-run|commit|files --from <uuid> --to <uuid> [--user <uuid>]')
  process.exit(2)
}

async function sql(query) {
  const res = await fetch(
    `https://api.supabase.com/v1/projects/${process.env.SUPABASE_PROJECT_ID}/database/query`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.SUPABASE_ACCESS_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query }),
    },
  )
  const body = await res.text()
  if (!res.ok) throw new Error(body)
  return JSON.parse(body)
}

// ── The copy: one statement list = one transaction ────────────────────────

function copySql(dry) {
  return `
DO $copy$
DECLARE
  F UUID := '${from}';
  T UUID := '${to}';
  U UUID := '${user}';
  rF tenants%ROWTYPE;
  v_set TEXT;
  v_secret TEXT;
  v_expected JSONB;
  v_got JSONB;
BEGIN
  IF EXISTS (SELECT 1 FROM customers WHERE tenant_id = T)
     OR EXISTS (SELECT 1 FROM inventory_items WHERE tenant_id = T) THEN
    RAISE EXCEPTION 'copy_shop_target_not_empty';
  END IF;
  SELECT * INTO rF FROM tenants WHERE id = F;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM tenants WHERE id = T) THEN
    RAISE EXCEPTION 'copy_shop_tenant_not_found';
  END IF;

  -- Customers keep their consent (patches/0142: the guard lets this
  -- transaction write it; the history rows are copied with it).
  PERFORM set_config('app.text_consent_write', 'on', true);

  CREATE TEMP TABLE cmap ON COMMIT DROP AS
    SELECT id AS old_id, gen_random_uuid() AS new_id FROM customers WHERE tenant_id = F;
  CREATE TEMP TABLE imap ON COMMIT DROP AS
    SELECT id AS old_id, gen_random_uuid() AS new_id FROM inventory_items
     WHERE tenant_id = F AND status = 'available' AND deleted_at IS NULL
       AND NOT coalesce(is_firearm, false) AND reserved_order_id IS NULL;

  v_expected := jsonb_build_object(
    'customers', (SELECT count(*) FROM cmap),
    'customer_merges', (SELECT count(*) FROM customer_merges WHERE tenant_id = F),
    'consent_events', (SELECT count(*) FROM customer_text_consent_events WHERE tenant_id = F),
    'customer_documents', (SELECT count(*) FROM customer_documents WHERE tenant_id = F),
    'inventory', (SELECT count(*) FROM imap),
    'photos', (SELECT count(*) FROM inventory_item_photos p JOIN imap m ON m.old_id = p.item_id WHERE p.deleted_at IS NULL),
    'stones', (SELECT count(*) FROM inventory_item_stones s JOIN imap m ON m.old_id = s.item_id WHERE s.deleted_at IS NULL));

  -- ── Customers ──
  INSERT INTO customers
  SELECT (jsonb_populate_record(NULL::customers, to_jsonb(c) || jsonb_build_object(
      'id', m.new_id, 'tenant_id', T, 'auth_user_id', NULL,
      'referred_by_customer_id', NULL, 'merged_into_id', NULL,
      'email_unsubscribe_token',
        CASE WHEN c.email_unsubscribe_token IS NULL THEN NULL ELSE gen_random_uuid() END))).*
    FROM customers c JOIN cmap m ON m.old_id = c.id;

  UPDATE customers n
     SET referred_by_customer_id = mr.new_id, merged_into_id = mm.new_id
    FROM customers o
    JOIN cmap m ON m.old_id = o.id
    LEFT JOIN cmap mr ON mr.old_id = o.referred_by_customer_id
    LEFT JOIN cmap mm ON mm.old_id = o.merged_into_id
   WHERE n.id = m.new_id
     AND (o.referred_by_customer_id IS NOT NULL OR o.merged_into_id IS NOT NULL);

  INSERT INTO customer_merges
  SELECT (jsonb_populate_record(NULL::customer_merges, to_jsonb(x) || jsonb_build_object(
      'id', gen_random_uuid(), 'tenant_id', T, 'winner_id', w.new_id, 'loser_id', l.new_id))).*
    FROM customer_merges x
    JOIN cmap w ON w.old_id = x.winner_id
    JOIN cmap l ON l.old_id = x.loser_id
   WHERE x.tenant_id = F;

  INSERT INTO customer_text_consent_events
  SELECT (jsonb_populate_record(NULL::customer_text_consent_events, to_jsonb(e) || jsonb_build_object(
      'id', gen_random_uuid(), 'tenant_id', T, 'customer_id', m.new_id))).*
    FROM customer_text_consent_events e JOIN cmap m ON m.old_id = e.customer_id
   WHERE e.tenant_id = F;

  INSERT INTO customer_documents
  SELECT (jsonb_populate_record(NULL::customer_documents, to_jsonb(d) || jsonb_build_object(
      'id', gen_random_uuid(), 'tenant_id', T, 'customer_id', m.new_id,
      'storage_path', regexp_replace(d.storage_path, '^' || F::text, T::text)))).*
    FROM customer_documents d JOIN cmap m ON m.old_id = d.customer_id
   WHERE d.tenant_id = F;

  -- ── Stock ──
  INSERT INTO inventory_items
  SELECT (jsonb_populate_record(NULL::inventory_items, to_jsonb(i) || jsonb_build_object(
      'id', m.new_id, 'tenant_id', T,
      'receipt_id', NULL, 'receipt_line_id', NULL, 'source_loan_id', NULL,
      'source_repair_id', NULL, 'source_collateral_item_id', NULL,
      'consignor_id', NULL, 'reserved_order_id', NULL,
      'acquired_from_customer_id', ac.new_id))).*
    FROM inventory_items i
    JOIN imap m ON m.old_id = i.id
    LEFT JOIN cmap ac ON ac.old_id = i.acquired_from_customer_id;

  INSERT INTO inventory_item_photos
  SELECT (jsonb_populate_record(NULL::inventory_item_photos, to_jsonb(p) || jsonb_build_object(
      'id', gen_random_uuid(), 'tenant_id', T, 'item_id', m.new_id,
      'storage_path', regexp_replace(p.storage_path, '^' || F::text, T::text)))).*
    FROM inventory_item_photos p JOIN imap m ON m.old_id = p.item_id
   WHERE p.deleted_at IS NULL
   ORDER BY p.is_primary DESC, p.position;

  INSERT INTO inventory_item_stones
  SELECT (jsonb_populate_record(NULL::inventory_item_stones, to_jsonb(s) || jsonb_build_object(
      'id', gen_random_uuid(), 'tenant_id', T, 'item_id', m.new_id))).*
    FROM inventory_item_stones s JOIN imap m ON m.old_id = s.item_id
   WHERE s.deleted_at IS NULL;

  INSERT INTO tenant_counters (tenant_id, counter_name, last_value, updated_at)
  SELECT T, counter_name,
         CASE counter_name WHEN 'buy_ticket' THEN 21667 ELSE last_value END, now()
    FROM tenant_counters
   WHERE tenant_id = F AND counter_name IN ('inventory_sku', 'buy_ticket')
  ON CONFLICT (tenant_id, counter_name) DO UPDATE SET last_value = EXCLUDED.last_value;

  -- ── Setup ──
  SELECT string_agg(format('%I = src.%I', column_name, column_name), ', ')
    INTO v_set
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'settings'
     AND column_name NOT IN ('tenant_id', 'created_at', 'updated_at', 'default_tax_rate')
     AND column_name NOT LIKE 'twilio\\_%' AND column_name NOT LIKE 'stripe\\_%';
  EXECUTE format('UPDATE settings s SET %s, updated_at = now() FROM settings src
                   WHERE s.tenant_id = $1 AND src.tenant_id = $2', v_set) USING T, F;

  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets
   WHERE name = 'tenant:' || F || ':leadsonline_api_password';
  IF v_secret IS NOT NULL THEN
    PERFORM set_tenant_secret(T, 'leadsonline_api_password', v_secret);
  END IF;

  UPDATE message_templates mt
     SET subject = s.subject, body = s.body, whatsapp_content_sid = s.whatsapp_content_sid,
         is_enabled = s.is_enabled, deleted_at = s.deleted_at, updated_by = U
    FROM message_templates s
   WHERE mt.tenant_id = T AND s.tenant_id = F
     AND mt.kind = s.kind AND mt.language = s.language AND mt.channel = s.channel;
  INSERT INTO message_templates
  SELECT (jsonb_populate_record(NULL::message_templates, to_jsonb(s) || jsonb_build_object(
      'id', gen_random_uuid(), 'tenant_id', T))).*
    FROM message_templates s
   WHERE s.tenant_id = F AND NOT EXISTS (
     SELECT 1 FROM message_templates mt WHERE mt.tenant_id = T
        AND mt.kind = s.kind AND mt.language = s.language AND mt.channel = s.channel);

  INSERT INTO label_templates
  SELECT (jsonb_populate_record(NULL::label_templates, to_jsonb(x) || jsonb_build_object(
      'id', gen_random_uuid(), 'tenant_id', T))).*
    FROM label_templates x WHERE x.tenant_id = F AND x.deleted_at IS NULL;

  INSERT INTO quick_sale_buttons
  SELECT (jsonb_populate_record(NULL::quick_sale_buttons, to_jsonb(x) || jsonb_build_object(
      'id', gen_random_uuid(), 'tenant_id', T, 'inventory_item_id', m.new_id))).*
    FROM quick_sale_buttons x LEFT JOIN imap m ON m.old_id = x.inventory_item_id
   WHERE x.tenant_id = F AND x.deleted_at IS NULL;

  INSERT INTO spot_price_overrides
  SELECT (jsonb_populate_record(NULL::spot_price_overrides, to_jsonb(x) || jsonb_build_object(
      'id', gen_random_uuid(), 'tenant_id', T))).*
    FROM spot_price_overrides x WHERE x.tenant_id = F
  ON CONFLICT (tenant_id, metal_type, purity) DO NOTHING;

  INSERT INTO repair_materials
  SELECT (jsonb_populate_record(NULL::repair_materials, to_jsonb(x) || jsonb_build_object(
      'id', gen_random_uuid(), 'tenant_id', T))).*
    FROM repair_materials x WHERE x.tenant_id = F AND x.deleted_at IS NULL;

  INSERT INTO vendors
  SELECT (jsonb_populate_record(NULL::vendors, to_jsonb(x) || jsonb_build_object(
      'id', gen_random_uuid(), 'tenant_id', T))).*
    FROM vendors x WHERE x.tenant_id = F AND x.deleted_at IS NULL;

  INSERT INTO tenant_business_profile
  SELECT (jsonb_populate_record(NULL::tenant_business_profile, to_jsonb(x) || jsonb_build_object(
      'tenant_id', T))).*
    FROM tenant_business_profile x WHERE x.tenant_id = F
  ON CONFLICT (tenant_id) DO NOTHING;

  INSERT INTO tenant_google_reviews
  SELECT (jsonb_populate_record(NULL::tenant_google_reviews, to_jsonb(x) || jsonb_build_object(
      'tenant_id', T))).*
    FROM tenant_google_reviews x WHERE x.tenant_id = F
  ON CONFLICT (tenant_id) DO NOTHING;

  -- ── The shops swap names; the public store, police store number and FFL
  --    license move to the target ──
  UPDATE tenants
     SET name = (SELECT name FROM tenants WHERE id = T),
         dba = (SELECT dba FROM tenants WHERE id = T),
         public_slug = NULL, public_catalog_enabled = false, public_landing_enabled = false,
         updated_at = now()
   WHERE id = F;
  UPDATE tenants
     SET name = rF.name, dba = rF.dba,
         public_slug = rF.public_slug, public_about = rF.public_about, public_hours = rF.public_hours,
         public_catalog_enabled = rF.public_catalog_enabled,
         public_landing_enabled = rF.public_landing_enabled,
         agency_store_id = rF.agency_store_id,
         ffl_number = rF.ffl_number, ffl_license_type = rF.ffl_license_type,
         ffl_expires_on = rF.ffl_expires_on, has_firearms = rF.has_firearms,
         share_market_data = rF.share_market_data,
         updated_at = now()
   WHERE id = T;

  INSERT INTO audit_log (tenant_id, user_id, action, table_name, record_id, changes) VALUES
    (T, U, 'create', 'tenants', T, jsonb_build_object('kind', 'copy_shop_in', 'from_tenant', F, 'totals', v_expected)),
    (F, U, 'update', 'tenants', F, jsonb_build_object('kind', 'copy_shop_out', 'to_tenant', T, 'totals', v_expected));

  -- ── Check our own totals ──
  v_got := jsonb_build_object(
    'customers', (SELECT count(*) FROM customers WHERE tenant_id = T),
    'customer_merges', (SELECT count(*) FROM customer_merges WHERE tenant_id = T),
    'consent_events', (SELECT count(*) FROM customer_text_consent_events WHERE tenant_id = T),
    'customer_documents', (SELECT count(*) FROM customer_documents WHERE tenant_id = T),
    'inventory', (SELECT count(*) FROM inventory_items WHERE tenant_id = T),
    'photos', (SELECT count(*) FROM inventory_item_photos WHERE tenant_id = T),
    'stones', (SELECT count(*) FROM inventory_item_stones WHERE tenant_id = T));
  IF v_got <> v_expected THEN
    RAISE EXCEPTION 'copy_shop_totals_differ expected % got %', v_expected, v_got;
  END IF;
  IF (SELECT count(*) FROM customers WHERE tenant_id = T AND text_consent = 'yes')
     <> (SELECT count(*) FROM customers WHERE tenant_id = F AND text_consent = 'yes') THEN
    RAISE EXCEPTION 'copy_shop_consent_differs';
  END IF;

  ${dry ? `RAISE EXCEPTION 'copy_shop_dry_run_ok %', v_got || jsonb_build_object(
    'settings_columns_copied', (SELECT count(*) FROM regexp_split_to_table(v_set, ', ')),
    'leadsonline_password', v_secret IS NOT NULL,
    'templates', (SELECT count(*) FROM message_templates WHERE tenant_id = T),
    'labels', (SELECT count(*) FROM label_templates WHERE tenant_id = T),
    'quick_sale', (SELECT count(*) FROM quick_sale_buttons WHERE tenant_id = T),
    'spot', (SELECT count(*) FROM spot_price_overrides WHERE tenant_id = T),
    'materials', (SELECT count(*) FROM repair_materials WHERE tenant_id = T),
    'vendors', (SELECT count(*) FROM vendors WHERE tenant_id = T),
    'counters', (SELECT jsonb_object_agg(counter_name, last_value) FROM tenant_counters WHERE tenant_id = T),
    'names', (SELECT jsonb_object_agg(id, name) FROM tenants WHERE id IN (F, T)));` : ''}
END
$copy$;

SELECT jsonb_build_object(
  'customers', (SELECT count(*) FROM customers WHERE tenant_id = '${to}'),
  'inventory', (SELECT count(*) FROM inventory_items WHERE tenant_id = '${to}'),
  'names', (SELECT jsonb_object_agg(id, name) FROM tenants WHERE id IN ('${from}', '${to}'))) AS result;
`
}

// ── Files: copy each storage object the copied rows point at ─────────────

async function copyFiles() {
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  })
  const rows = await sql(`
    SELECT 'customer-documents' AS bucket, storage_path FROM customer_documents WHERE tenant_id = '${to}'
    UNION ALL
    SELECT 'inventory-photos', storage_path FROM inventory_item_photos WHERE tenant_id = '${to}'`)
  let copied = 0
  let present = 0
  const missing = []
  for (const { bucket, storage_path: dest } of rows) {
    if (!dest.startsWith(`${to}/`)) continue
    const src = `${from}/${dest.slice(to.length + 1)}`
    const { error } = await supabase.storage.from(bucket).copy(src, dest)
    if (!error) copied++
    else if (/exists/i.test(error.message)) present++
    else missing.push(`${bucket}/${src}: ${error.message}`)
  }
  console.log(`[copy-shop] files: ${copied} copied, ${present} already there, ${missing.length} not copied`)
  for (const m of missing) console.log(`  - ${m}`)
}

try {
  if (mode === 'files') {
    await copyFiles()
  } else {
    const out = await sql(copySql(mode === 'dry-run'))
    console.log('[copy-shop] committed:', JSON.stringify(out, null, 2))
    await copyFiles()
  }
} catch (e) {
  const msg = String(e.message ?? e)
  if (mode === 'dry-run' && msg.includes('copy_shop_dry_run_ok')) {
    console.log('[copy-shop] DRY RUN OK (rolled back):')
    console.log(msg.slice(msg.indexOf('copy_shop_dry_run_ok')).replace(/\\"/g, '"'))
  } else {
    console.error('[copy-shop] FAILED — nothing was written:', msg)
    process.exit(1)
  }
}
