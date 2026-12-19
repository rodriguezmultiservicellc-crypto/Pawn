import { createAdminClient } from './supabase/admin'
import type { Database } from '@/types/database'

type AuditChanges = Database['public']['Tables']['audit_log']['Insert']['changes']

/**
 * Audit-log writer. Every mutation on a tenant-scoped table goes through
 * here so we have a complete, immutable history (audit_log has a write-
 * once trigger from 0001-foundation.sql — no UPDATE, no DELETE).
 *
 * RLS on audit_log defines a staff SELECT policy but no INSERT policy,
 * so client-scoped inserts would be blocked. We always go through the
 * admin (service-role) client. Callers MUST verify staff/role access
 * before invoking — this helper only writes; it does not gate.
 *
 * Failures are swallowed silently. An audit-log insert that fails (e.g.,
 * transient network error) MUST NOT break the user-facing action. We log
 * to console for diagnostics.
 */

export type AuditAction =
  // Generic CRUD
  | 'create'
  | 'update'
  | 'soft_delete'
  // Settings rows nothing references (a deactivated loan rate). Never a
  // financial record — those are voided or soft-deleted (rule 2).
  | 'hard_delete'
  // A soft-deleted row brought back (stock, customers — patches/0159).
  | 'restore'
  // A deleted customer's ID files removed after the retention window.
  | 'purge_files'
  // Google Reviews "Find my shop" — also the per-shop hourly lookup count.
  | 'google_place_lookup'
  // Customer-specific
  | 'ban'
  | 'unban'
  | 'doc_upload'
  | 'doc_delete'
  // Inventory-specific
  | 'photo_upload'
  | 'photo_delete'
  | 'photo_set_primary'
  | 'photo_reorder'
  | 'photo_replace'
  | 'stone_add'
  | 'stone_delete'
  | 'stone_update'
  // Transfer-specific
  | 'transfer_request'
  | 'transfer_accept'
  | 'transfer_reject'
  | 'transfer_cancel'
  // Repair-specific
  | 'quote_set'
  | 'approve_quote'
  | 'collect_deposit'
  | 'start_work'
  | 'mark_needs_parts'
  | 'parts_received'
  | 'mark_complete'
  | 'record_pickup'
  | 'mark_abandoned'
  | 'void'
  | 'assign_technician'
  | 'claim_ticket'
  | 'send_to_qa'
  | 'approve_qa'
  | 'return_from_qa'
  | 'add_note'
  | 'remove_note'
  // Customer alerts (patches/0222)
  | 'customer_alert_add'
  | 'customer_alert_remove'
  | 'customer_alert_override'
  // ID for card payments (patches/0284)
  | 'card_id_override'
  | 'card_id_evidence_failed'
  // Chain warnings (patches/0224)
  | 'chain_flag_file'
  | 'chain_flag_review'
  | 'chain_flag_revoke'
  | 'chain_flag_ack'
  | 'chain_flag_review_request'
  | 'chain_flag_review_decide'
  // Text consent + per-transaction message stop (patches/0142)
  | 'text_consent_set'
  | 'auto_messages_stop'
  | 'auto_messages_resume'
  | 'add_part'
  | 'remove_part'
  | 'add_stone_repair'
  | 'remove_stone_repair'
  | 'photo_upload_repair'
  | 'photo_delete_repair'
  | 'photo_replace_repair'
  | 'photo_caption'
  | 'timer_start'
  | 'timer_stop'
  | 'abandoned_to_inventory'
  // POS-specific
  | 'sale_create'
  | 'sale_complete'
  | 'sale_void'
  | 'sale_payment_add'
  | 'return_create'
  | 'return_undo' // written by return_undo() (patches/0212)
  | 'return_card_refund_sent' // the card part of a return, sent at the end of the day (0212)
  | 'return_void'
  | 'layaway_create'
  | 'layaway_payment_add'
  | 'layaway_cancel'
  | 'layaway_complete'
  | 'register_open'
  | 'register_close'
  | 'register_reconcile'
  | 'card_present_succeeded'
  // A pawn / layaway payment sent to the card reader (patches/0184)
  | 'reader_charge_start'
  // A tip added on the card reader, credited to an employee (patches/0096)
  | 'card_tip_recorded'
  // Stripe Terminal reader at the counter (patches/0086)
  | 'card_present_failed'
  | 'terminal_reader_pair'
  | 'terminal_reader_remove'
  | 'stripe_charge_mode_change'
  // A Stripe card refund that failed on void / return — nothing was voided
  | 'card_refund_failed'
  // Reports / compliance
  | 'export'
  // Buy-outright (gold-buying / wholesale buy-side)
  | 'buy_outright'
  // SaaS billing (platform-side)
  | 'tenant_plan_change'
  // The owner set / took back "cancel at the end of the period" on Billing.
  | 'tenant_subscription_cancel'
  | 'tenant_active_change'
  | 'tenant_deleted'
  | 'tenant_restored'
  | 'data_export_requested'
  | 'data_export_downloaded'
  // Stripe Connect per-tenant onboarding (patches/0069)
  | 'stripe_connect_account_create'
  | 'stripe_connect_status_sync'
  // Appraisal-specific
  | 'appraisal_create'
  | 'appraisal_update'
  | 'appraisal_finalize'
  | 'appraisal_void'
  | 'appraisal_print'
  | 'appraisal_photo_upload'
  | 'appraisal_photo_delete'
  | 'appraisal_stone_upsert'
  | 'appraisal_stone_delete'
  // Spot prices
  | 'spot_price_refresh'
  | 'spot_price_override_change'
  | 'spot_price_sell_rate_change'
  // Metal counter — scrap / bullion SOLD (patches/0064-0065). A real sale
  // row; never a compliance_log row.
  | 'metal_sale_create'
  // Google Reviews (Phase 10 A)
  | 'google_reviews_refresh'
  // eBay listing publisher (Phase 10, Path B)
  | 'ebay_oauth_connected'
  | 'ebay_oauth_disconnected'
  | 'ebay_listing_create'
  | 'ebay_listing_publish'
  | 'ebay_listing_update'
  | 'ebay_listing_end'
  | 'ebay_listing_sync'
  // Customer portal invites (Phase 5 onboarding self-link flow)
  | 'portal_invite_sent'
  | 'portal_invites_revoked'
  | 'portal_invite_consumed'
  // Email campaigns (Phase 10 A)
  | 'email_campaign_create'
  | 'email_campaign_update'
  | 'email_campaign_schedule'
  | 'email_campaign_cancel'
  | 'email_campaign_dispatch'
  | 'email_campaign_unsubscribe'
  | 'email_campaign_bounce'
  | 'email_campaign_complaint'
  // OFAC screening (patches/0051)
  | 'ofac_screen'
  | 'ofac_review'
  // Store credit (patches/0052-0053)
  | 'store_credit_issue'
  | 'store_credit_adjust'
  | 'store_credit_redeem'
  | 'store_credit_redeem_undo'
  | 'store_credit_restore'
  // Consignment (patches/0054)
  | 'consignor_create'
  | 'consignor_update'
  | 'consignment_payout'
  | 'consignment_item_returned'
  // Memo stock from vendors (patches/0325).
  | 'memo_start'
  | 'memo_edit'
  | 'memo_end'
  // Undo of a memo end or change (patches/0332).
  | 'memo_undo'
  | 'vendor_memo_terms'
  // Repair send-outs to an outside workshop (patches/0331).
  | 'repair_sendout_create'
  | 'repair_sendout_update'
  | 'repair_sendout_receive'
  | 'repair_sendout_close'
  // Repair handoff R3, Sol store to Sol store (patches/0334).
  | 'repair_partnership_create'
  | 'repair_partnership_end'
  | 'repair_partner_quote_approve'
  | 'repair_partner_ship_back'
  | 'repair_partner_pause'
  | 'repair_partner_charge_pay'
  | 'repair_partner_charge_payment_void'
  // Social posting (patches/0335): a store's Instagram connection.
  | 'social_channel_connect'
  | 'social_channel_disconnect'
  | 'social_channel_needs_reconnect'
  | 'social_post_create'
  // Shipping labels (patches/0339)
  | 'shipping_label_buy'
  | 'shipping_label_void'
  | 'shipping_label_ring_up'
  | 'shipping_label_settings'
  | 'social_post_decide'
  | 'social_post_publish'
  | 'social_settings_save'
  | 'repair_workshop_save'
  | 'repair_workshop_mode'
  // Repair tracking link + customer-facing stages (patches/0061)
  | 'repair_tracking_link_send'
  | 'repair_tracking_link_regenerate'
  | 'repair_tracking_link_revoke'
  | 'repair_stage_set'
  | 'repair_stages_update'
  | 'repair_stages_reset'
  | 'repair_notify_setting'
  | 'repair_labor_rate'
  | 'repair_item_received'
  | 'repair_item_finished'
  // Bench materials (patches/0136)
  | 'repair_material_create'
  | 'repair_material_update'
  | 'repair_material_issue'
  | 'repair_material_take_back'
  | 'repair_material_count'
  | 'repair_material_mark'
  | 'repair_material_unmark'
  | 'repair_material_weigh'
  | 'repair_material_flag'
  | 'repair_material_resolve'
  | 'repair_ticket_print'
  // Custom-piece quotes (patches/0063)
  | 'custom_quote_create'
  | 'custom_quote_update'
  | 'custom_quote_send'
  | 'custom_quote_accept'
  | 'custom_quote_decline'
  | 'custom_quote_void'
  | 'custom_quote_convert'
  | 'custom_quote_duplicate'
  | 'custom_quote_link_send'
  | 'custom_quote_link_regenerate'
  | 'custom_quote_link_revoke'
  | 'custom_quote_print'
  | 'custom_quote_settings'
  // Laser nameplate orders (patches/0070)
  | 'laser_order_send'
  | 'laser_order_cancel'
  | 'laser_order_status'
  | 'orocut_settings'
  // LeadsOnline web service login (patches/0123)
  | 'leadsonline_settings'
  // Tickets sent to the LeadsOnline web service
  | 'leadsonline_send'
  | 'leadsonline_late_report'
  // LeadsOnline Do Not Buy check at a pawn / buy: a refused match, or the
  // list not answering (the ticket went through unchecked)
  | 'do_not_buy_match'
  | 'do_not_buy_unavailable'
  // Days sent to LeadsOnline as "no transactions" (patches/0124)
  | 'leadsonline_no_transaction_days'
  // The customer page link of a pawn ticket (patches/0127)
  | 'pawn_link_create'
  | 'pawn_link_revoke'
  | 'pawn_link_send'
  | 'layaway_link_create'
  | 'layaway_link_revoke'
  | 'layaway_link_send'
  // Item tags (patches/0074)
  | 'tag_print'
  | 'tag_template_save'
  | 'tag_template_delete'
  | 'tag_cost_code_set'
  // Count sessions (patches/0075)
  | 'count_start'
  | 'count_close'
  | 'count_cancel'
  | 'count_exception_resolve'
  // Stripe charge that could not be applied (closed loan, overpayment)
  | 'stripe_payment_needs_refund'
  // Online orders (patches/0078)
  | 'online_order_paid'
  | 'online_order_release'
  | 'online_order_advance'
  // Live sale (patches/0152): a clerk held a piece for a TikTok buyer.
  | 'live_hold'
  | 'live_text_pay_link'
  // FFL gun log (patches/0153): the book is written by the database; these
  // record who asked for each staff step.
  | 'ffl_release'
  | 'ffl_sale_check'
  | 'ffl_transfer_in'
  | 'ffl_transfer_out'
  | 'ffl_correction'
  | 'ffl_license'
  // Police hold on a pawn ticket (patches/0157).
  | 'police_hold_place'
  | 'police_hold_release'
  // Shop roles and per-person extras (patches/0191).
  | 'shop_role_save'
  | 'shop_role_delete'
  | 'member_extras'
  // Storefront API (patches/0253): a shop's website and its API tokens.
  // Never the token or a secret in `changes` — the hint and the site only.
  | 'storefront_site_save'
  | 'storefront_site_style'
  // Which pieces the website shows (patches/0259): old / new.
  | 'storefront_site_pieces'
  | 'storefront_site_delete'
  | 'website_wish_link'
  | 'website_wish_dismiss'
  | 'storefront_token_create'
  | 'storefront_site_approval_request'
  | 'storefront_site_approval_decide'
  | 'storefront_token_revoke'
  | 'storefront_webhook_save'
  | 'storefront_webhook_secret'
  // The website registered (PUT) or removed (DELETE) its own webhook through
  // the Storefront API (patches/0260): user_id NULL, changes.by = 'site',
  // the url without its query string — never the secret.
  | 'storefront_webhook_registered'
  // The website set its own hosts / order page / product page through the
  // Storefront API (PUT /site, T-3): user_id NULL, changes.by = 'site', the
  // token id, old / new. Only when something changed.
  | 'storefront_site_registered'
  // "Create my website" (T-4, patches/0269): Sol asked its own website builder
  // (Tocoloro) to build the site — site id, result code, url, retry, the
  // token's hint. NEVER the token.
  | 'storefront_site_built'
  // Sales channels — Shopify / WooCommerce (patches/0275): pieces published
  // to / removed from a channel (channel id, counts), an order booked as a
  // sale or left Needs attention (the database's reason), and staff's
  // "Try again" / "Mark handled" on one (with the note).
  | 'channel_publish'
  | 'channel_remove'
  | 'channel_order_booked'
  | 'channel_order_needs_attention'
  | 'channel_order_retry'
  | 'channel_order_resolve'
  // Shopify (patches/0276): the store connected (domain, location, scopes —
  // NEVER a token), disconnected (by an owner, or the app uninstalled in
  // Shopify), "Link existing products by SKU" (counts), a privacy request
  // received from Shopify (topic + delivery id only), the token refused.
  | 'channel_connect'
  | 'channel_disconnect'
  | 'channel_link'
  // "Import products" from Shopify / WooCommerce (rule 73): one row per run —
  // channel, products imported, piece ids, linked / unlinked + why, products
  // that changed since the preview, photos copied / refused.
  | 'channel_import'
  | 'channel_privacy_request'
  | 'channel_token_refused'
  // Websites add-on (patches/0257): every change of the add-on items on the
  // shop's Sol subscription (codes, quantities, cents, Stripe ids), a change
  // Stripe refused or Sol could not finish, and the billing suspension.
  | 'website_addon_sync'
  | 'website_addon_sync_failed'
  | 'website_billing_suspend'
  // Admin > Websites billing (platform rows, tenant_id NULL): a price saved
  // (cents before / after, Stripe ids), subscribers moved to the current
  // prices, the style catalog read by hand.
  | 'website_addon_price'
  // Admin > Store types: which store type a Sol plan's stores show (patches/0292).
  | 'plan_store_type'
  // Admin > Admin updates: an update shown to stores too / taken off (platform_settings 'whats_new_pushed').
  | 'admin_update_push'
  // Admin > Contact: Sol's own logo uploaded / removed.
  | 'platform_logo'
  // Admin > Contact: the websites' contact key made / revoked (never the key).
  | 'platform_contact_key'
  | 'promo_settings'
  | 'promo_price'
  | 'promo_review'
  | 'website_addon_move'
  | 'website_style_catalog_refresh'
  // RFID tags (patches/0261): a tag linked, replaced (link on a piece that had
  // one) or removed; the store's RFID switch.
  | 'rfid_tag_link'
  | 'rfid_tag_replace'
  | 'rfid_tag_retire'
  | 'rfid_setting'
  // The store floor plan saved (patches/0304).
  | 'floor_plan_save'
  // Pieces whose shelf name was not on the plan moved into a tray (patches/0305).
  | 'floor_plan_move_pieces'
  | 'floor_plan_place_piece'
  // The customer portal on the shop's own address (patches/0273): added to
  // Sol's Vercel project, its state changed (pending ↔ live), removed. The
  // host and the Vercel status line — never a token.
  | 'portal_domain_add'
  | 'portal_domain_state'
  | 'portal_domain_remove'
  // "Set up texting" (patches/0301), superadmin: the review saved / submitted
  // / cancelled / reopened, each Twilio step run, and the review status the
  // daily job read. Never the EIN in full (last 4) and never a secret.
  | 'texting_setup_save'
  // Sending moved to the store's own registered number (patches/0307).
  | 'texting_switch_sending'
  | 'texting_setup_submit'
  | 'texting_setup_cancel'
  | 'texting_setup_reopen'
  | 'texting_setup_step'
  | 'texting_setup_review'
  // WhatsApp through Kapso (patches/0302, rule 80)
  | 'whatsapp_connect_started'
  | 'whatsapp_connected'
  | 'whatsapp_disconnected'
  // The WhatsApp business profile (about, address, email, websites…) sent to Meta.
  | 'whatsapp_profile_saved'
  // Text campaigns + the text credit (patches/0310, rule 83). Never a customer's number.
  | 'text_credit_settings'
  | 'text_credit_low_line'
  | 'text_credit_adjust'
  | 'text_credit_checkout'
  | 'text_credit_topup'
  | 'text_campaign_save'
  | 'text_campaign_audience'
  | 'text_campaign_start'
  | 'text_campaign_control'
  | 'text_campaign_delete'
  | 'text_campaign_leave_out'
  | 'text_campaign_template_save'
  | 'text_campaign_template_remove'
  // The store's MARKETING texting registration (second Messaging Service + campaign + number).
  | 'texting_marketing_submit'
  | 'texting_marketing_resubmit'
  | 'texting_marketing_step'

export async function logAudit(args: {
  tenantId: string
  /** null is allowed for system-initiated events (Stripe webhooks, cron
   *  jobs, etc.) where no human user is acting. The audit_log column
   *  itself is nullable. */
  userId: string | null
  action: AuditAction
  tableName: string
  recordId: string
  changes?: Record<string, unknown> | null
}): Promise<void> {
  try {
    const admin = createAdminClient()
    // Supabase types changes as the Json union; Record<string, unknown> is
    // too loose. JSON-roundtrip narrows it without runtime cost (the values
    // we pass in are always JSON-serializable already).
    const changes: AuditChanges =
      args.changes == null
        ? null
        : (JSON.parse(JSON.stringify(args.changes)) as AuditChanges)
    const { error } = await admin.from('audit_log').insert({
      tenant_id: args.tenantId,
      user_id: args.userId,
      action: args.action,
      table_name: args.tableName,
      record_id: args.recordId,
      changes,
    })
    if (error) {
      console.error('[audit] insert failed', error.message, {
        action: args.action,
        table: args.tableName,
        record: args.recordId,
      })
    }
  } catch (err) {
    console.error('[audit] unexpected error', err)
  }
}


/**
 * An audit row about the PLATFORM, not one store (tenant_id and record_id
 * NULL): Sol's own prices and catalog on Admin screens. Staff never read these
 * (their policy is per store); the superadmin reads them with the service role.
 */
export async function logPlatformAudit(args: {
  userId: string | null
  action: AuditAction
  tableName: string
  changes?: Record<string, unknown> | null
}): Promise<void> {
  try {
    const changes: AuditChanges =
      args.changes == null ? null : (JSON.parse(JSON.stringify(args.changes)) as AuditChanges)
    const { error } = await createAdminClient().from('audit_log').insert({
      tenant_id: null,
      user_id: args.userId,
      action: args.action,
      table_name: args.tableName,
      record_id: null,
      changes,
    })
    if (error) console.error('[audit] platform insert failed', error.message, { action: args.action })
  } catch (err) {
    console.error('[audit] platform unexpected error', err)
  }
}
