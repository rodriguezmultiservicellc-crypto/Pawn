/**
 * Hand-written types for `texting_setups` (patches/0301) — the generated
 * src/types/database.ts is made from the LIVE schema (scripts/db-types.mjs)
 * and the table does not exist there until 0301 is applied. After it is,
 * `npm run db:types` brings the table into database.ts; this file can then
 * be replaced by the generated Row type (keep the column list in step with
 * the migration until then).
 */

export type TextingSetupStatus = 'draft' | 'running' | 'waiting_review' | 'approved' | 'failed' | 'cancelled'

export type TextingSetupRow = {
  id: string
  tenant_id: string
  status: TextingSetupStatus
  current_step: string | null
  steps_done: string[]
  lease_until: string | null
  review: unknown
  submitted_at: string | null
  submitted_by: string | null
  subaccount_sid: string | null
  api_key_sid: string | null
  address_sid: string | null
  customer_profile_sid: string | null
  business_info_sid: string | null
  rep1_sid: string | null
  rep2_sid: string | null
  address_document_sid: string | null
  trust_product_sid: string | null
  messaging_profile_sid: string | null
  brand_registration_sid: string | null
  messaging_service_sid: string | null
  campaign_sid: string | null
  phone_number_sid: string | null
  phone_number: string | null
  number_mode: 'buy' | 'existing' | null
  number_previous: unknown
  brand_status: string | null
  campaign_status: string | null
  reviewed_at: string | null
  last_error: string | null
  last_error_at: string | null
  /** Sending moved to this setup's subaccount + number (patches/0307), once. */
  sending_switched_at: string | null
  sending_switched_by: string | null
  /** What sending used before the switch (SIDs and numbers only, never a token). */
  sending_previous: unknown
  /** The MARKETING registration for text campaigns (patches/0310). */
  marketing_review: unknown
  marketing_submitted_at: string | null
  marketing_submitted_by: string | null
  marketing_status: 'none' | 'running' | 'waiting_review' | 'approved' | 'failed'
  marketing_steps_done: string[]
  marketing_lease_until: string | null
  marketing_service_sid: string | null
  marketing_campaign_sid: string | null
  marketing_number_sid: string | null
  marketing_number: string | null
  marketing_campaign_status: string | null
  marketing_reviewed_at: string | null
  marketing_last_error: string | null
  marketing_last_error_at: string | null
  /** Rejected marketing campaigns replaced by a resubmit (patches/0321), oldest first; append-only. */
  marketing_failed_campaigns: unknown[]
  created_at: string
  created_by: string | null
  updated_at: string
  updated_by: string | null
}

/** The columns a step may write (results + bookkeeping). */
export type TextingSetupPatch = Partial<Omit<TextingSetupRow, 'id' | 'tenant_id' | 'created_at' | 'created_by'>>

/** A Database-shaped type with only this table, for a typed service-role client. */
export type TextingDatabase = {
  public: {
    Tables: {
      texting_setups: {
        Row: TextingSetupRow
        Insert: Partial<TextingSetupRow> & { tenant_id: string }
        Update: TextingSetupPatch
        Relationships: []
      }
    }
    Views: { [_ in never]: never }
    Functions: { [_ in never]: never }
    Enums: { [_ in never]: never }
    CompositeTypes: { [_ in never]: never }
  }
}
