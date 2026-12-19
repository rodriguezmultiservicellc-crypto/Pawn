export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      admin_todos: {
        Row: {
          added_by_kind: string
          area: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          done_at: string | null
          id: string
          notes: string | null
          priority: string
          status: string
          title: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          added_by_kind?: string
          area?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          done_at?: string | null
          id?: string
          notes?: string | null
          priority?: string
          status?: string
          title: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          added_by_kind?: string
          area?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          done_at?: string | null
          id?: string
          notes?: string | null
          priority?: string
          status?: string
          title?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      announcement_reads: {
        Row: {
          announcement_id: string
          read_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          announcement_id: string
          read_at?: string
          user_id: string
        }
        Update: {
          announcement_id?: string
          read_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "announcement_reads_announcement_id_fkey"
            columns: ["announcement_id"]
            isOneToOne: false
            referencedRelation: "announcements"
            referencedColumns: ["id"]
          },
        ]
      }
      announcements: {
        Row: {
          body: string | null
          body_es: string | null
          created_at: string
          created_by: string | null
          display_mode: string
          expires_at: string | null
          id: string
          is_active: boolean
          link_label: string | null
          link_label_es: string | null
          link_url: string | null
          priority: string
          starts_at: string | null
          target_module: string | null
          target_tenant_ids: string[]
          target_type: string
          title: string
          title_es: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          body_es?: string | null
          created_at?: string
          created_by?: string | null
          display_mode?: string
          expires_at?: string | null
          id?: string
          is_active?: boolean
          link_label?: string | null
          link_label_es?: string | null
          link_url?: string | null
          priority?: string
          starts_at?: string | null
          target_module?: string | null
          target_tenant_ids?: string[]
          target_type?: string
          title: string
          title_es?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          body?: string | null
          body_es?: string | null
          created_at?: string
          created_by?: string | null
          display_mode?: string
          expires_at?: string | null
          id?: string
          is_active?: boolean
          link_label?: string | null
          link_label_es?: string | null
          link_url?: string | null
          priority?: string
          starts_at?: string | null
          target_module?: string | null
          target_tenant_ids?: string[]
          target_type?: string
          title?: string
          title_es?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      appraisal_photos: {
        Row: {
          appraisal_id: string
          caption: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          id: string
          kind: Database["public"]["Enums"]["appraisal_photo_kind"]
          position: number
          storage_path: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          appraisal_id: string
          caption?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          kind: Database["public"]["Enums"]["appraisal_photo_kind"]
          position?: number
          storage_path: string
          tenant_id: string
        }
        Update: {
          appraisal_id?: string
          caption?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["appraisal_photo_kind"]
          position?: number
          storage_path?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "appraisal_photos_appraisal_id_fkey"
            columns: ["appraisal_id"]
            isOneToOne: false
            referencedRelation: "appraisals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appraisal_photos_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appraisal_photos_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      appraisal_stones: {
        Row: {
          appraisal_id: string
          cert_lab: string | null
          cert_number: string | null
          certified: boolean
          clarity: string | null
          color: string | null
          count: number
          created_at: string
          cut: string | null
          deleted_at: string | null
          est_carat: number | null
          id: string
          notes: string | null
          position: number
          tenant_id: string
          type: string | null
        }
        ComputedFields: never
        Insert: {
          appraisal_id: string
          cert_lab?: string | null
          cert_number?: string | null
          certified?: boolean
          clarity?: string | null
          color?: string | null
          count?: number
          created_at?: string
          cut?: string | null
          deleted_at?: string | null
          est_carat?: number | null
          id?: string
          notes?: string | null
          position?: number
          tenant_id: string
          type?: string | null
        }
        Update: {
          appraisal_id?: string
          cert_lab?: string | null
          cert_number?: string | null
          certified?: boolean
          clarity?: string | null
          color?: string | null
          count?: number
          created_at?: string
          cut?: string | null
          deleted_at?: string | null
          est_carat?: number | null
          id?: string
          notes?: string | null
          position?: number
          tenant_id?: string
          type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "appraisal_stones_appraisal_id_fkey"
            columns: ["appraisal_id"]
            isOneToOne: false
            referencedRelation: "appraisals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appraisal_stones_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appraisal_stones_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      appraisals: {
        Row: {
          appraisal_number: string | null
          appraised_value: number
          appraiser_signature_storage_path: string | null
          appraiser_user_id: string
          comparable_data: Json | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          customer_signature_storage_path: string | null
          deleted_at: string | null
          finalized_at: string | null
          finalized_by: string | null
          id: string
          inventory_item_id: string | null
          is_printed: boolean
          item_description: string
          karat: number | null
          metal_type: Database["public"]["Enums"]["metal_type"] | null
          notes: string | null
          printed_at: string | null
          purpose: Database["public"]["Enums"]["appraisal_purpose"]
          replacement_value: number | null
          status: Database["public"]["Enums"]["appraisal_status"]
          tenant_id: string
          updated_at: string
          updated_by: string | null
          valid_from: string
          valid_until: string | null
          valuation_method: string | null
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
          weight_grams: number | null
        }
        ComputedFields: never
        Insert: {
          appraisal_number?: string | null
          appraised_value: number
          appraiser_signature_storage_path?: string | null
          appraiser_user_id: string
          comparable_data?: Json | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          customer_signature_storage_path?: string | null
          deleted_at?: string | null
          finalized_at?: string | null
          finalized_by?: string | null
          id?: string
          inventory_item_id?: string | null
          is_printed?: boolean
          item_description: string
          karat?: number | null
          metal_type?: Database["public"]["Enums"]["metal_type"] | null
          notes?: string | null
          printed_at?: string | null
          purpose: Database["public"]["Enums"]["appraisal_purpose"]
          replacement_value?: number | null
          status?: Database["public"]["Enums"]["appraisal_status"]
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          valid_from: string
          valid_until?: string | null
          valuation_method?: string | null
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
          weight_grams?: number | null
        }
        Update: {
          appraisal_number?: string | null
          appraised_value?: number
          appraiser_signature_storage_path?: string | null
          appraiser_user_id?: string
          comparable_data?: Json | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          customer_signature_storage_path?: string | null
          deleted_at?: string | null
          finalized_at?: string | null
          finalized_by?: string | null
          id?: string
          inventory_item_id?: string | null
          is_printed?: boolean
          item_description?: string
          karat?: number | null
          metal_type?: Database["public"]["Enums"]["metal_type"] | null
          notes?: string | null
          printed_at?: string | null
          purpose?: Database["public"]["Enums"]["appraisal_purpose"]
          replacement_value?: number | null
          status?: Database["public"]["Enums"]["appraisal_status"]
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          valid_from?: string
          valid_until?: string | null
          valuation_method?: string | null
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
          weight_grams?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "appraisals_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appraisals_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appraisals_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "public_catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appraisals_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appraisals_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_conversations: {
        Row: {
          id: string
          lang: string
          last_message_at: string
          started_at: string
          tenant_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          lang?: string
          last_message_at?: string
          started_at?: string
          tenant_id: string
          user_id: string
        }
        Update: {
          id?: string
          lang?: string
          last_message_at?: string
          started_at?: string
          tenant_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assistant_conversations_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_conversations_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_kb_entries: {
        Row: {
          body: string
          created_at: string
          created_by: string | null
          deleted_at: string | null
          id: string
          is_active: boolean
          sort_order: number
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          is_active?: boolean
          sort_order?: number
          title: string
          updated_at?: string
        }
        Update: {
          body?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          is_active?: boolean
          sort_order?: number
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      assistant_messages: {
        Row: {
          cache_read_tokens: number
          cache_write_tokens: number
          content: string
          conversation_id: string
          created_at: string
          feedback: number | null
          feedback_at: string | null
          guides_read: string[]
          id: string
          input_tokens: number
          missing_topic: string | null
          model: string | null
          output_tokens: number
          page_path: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          role: string
          tenant_id: string
          tools_used: string[]
          unanswered: boolean
        }
        ComputedFields: never
        Insert: {
          cache_read_tokens?: number
          cache_write_tokens?: number
          content: string
          conversation_id: string
          created_at?: string
          feedback?: number | null
          feedback_at?: string | null
          guides_read?: string[]
          id?: string
          input_tokens?: number
          missing_topic?: string | null
          model?: string | null
          output_tokens?: number
          page_path?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          role: string
          tenant_id: string
          tools_used?: string[]
          unanswered?: boolean
        }
        Update: {
          cache_read_tokens?: number
          cache_write_tokens?: number
          content?: string
          conversation_id?: string
          created_at?: string
          feedback?: number | null
          feedback_at?: string | null
          guides_read?: string[]
          id?: string
          input_tokens?: number
          missing_topic?: string | null
          model?: string | null
          output_tokens?: number
          page_path?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          role?: string
          tenant_id?: string
          tools_used?: string[]
          unanswered?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "assistant_messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "assistant_conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_messages_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_messages_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_log: {
        Row: {
          action: string
          changes: Json | null
          created_at: string
          id: string
          ip_address: string | null
          record_id: string | null
          table_name: string
          tenant_id: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          changes?: Json | null
          created_at?: string
          id?: string
          ip_address?: string | null
          record_id?: string | null
          table_name: string
          tenant_id?: string | null
          user_id?: string | null
        }
        Update: {
          action?: string
          changes?: Json | null
          created_at?: string
          id?: string
          ip_address?: string | null
          record_id?: string | null
          table_name?: string
          tenant_id?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_log_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "audit_log_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      auto_message_holds: {
        Row: {
          held_at: string
          held_by: string | null
          id: string
          layaway_id: string | null
          loan_id: string | null
          reason: string | null
          released_at: string | null
          released_by: string | null
          repair_ticket_id: string | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          held_at?: string
          held_by?: string | null
          id?: string
          layaway_id?: string | null
          loan_id?: string | null
          reason?: string | null
          released_at?: string | null
          released_by?: string | null
          repair_ticket_id?: string | null
          tenant_id: string
        }
        Update: {
          held_at?: string
          held_by?: string | null
          id?: string
          layaway_id?: string | null
          loan_id?: string | null
          reason?: string | null
          released_at?: string | null
          released_by?: string | null
          repair_ticket_id?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "auto_message_holds_layaway_id_fkey"
            columns: ["layaway_id"]
            isOneToOne: false
            referencedRelation: "layaways"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "auto_message_holds_loan_id_fkey"
            columns: ["loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "auto_message_holds_repair_ticket_id_fkey"
            columns: ["repair_ticket_id"]
            isOneToOne: false
            referencedRelation: "repair_tickets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "auto_message_holds_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "auto_message_holds_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      bench_calculations: {
        Row: {
          calculator: string
          created_at: string
          id: string
          inputs: NonNullable<Json>
          label: string
          result: NonNullable<Json>
          tenant_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          calculator: string
          created_at?: string
          id?: string
          inputs?: NonNullable<Json>
          label: string
          result?: NonNullable<Json>
          tenant_id: string
          user_id: string
        }
        Update: {
          calculator?: string
          created_at?: string
          id?: string
          inputs?: NonNullable<Json>
          label?: string
          result?: NonNullable<Json>
          tenant_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bench_calculations_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bench_calculations_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_addon_prices: {
        Row: {
          amount_monthly: number
          code: string
          stripe_price_monthly_id: string | null
          stripe_price_yearly_id: string | null
          stripe_product_id: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          amount_monthly: number
          code: string
          stripe_price_monthly_id?: string | null
          stripe_price_yearly_id?: string | null
          stripe_product_id?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          amount_monthly?: number
          code?: string
          stripe_price_monthly_id?: string | null
          stripe_price_yearly_id?: string | null
          stripe_product_id?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      billing_invoices: {
        Row: {
          amount_cents: number
          created_at: string
          currency: string
          due_date: string | null
          hosted_invoice_url: string | null
          id: string
          invoice_pdf_url: string | null
          paid_at: string | null
          period_end: string | null
          period_start: string | null
          status: string
          stripe_invoice_id: string | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string
          currency?: string
          due_date?: string | null
          hosted_invoice_url?: string | null
          id?: string
          invoice_pdf_url?: string | null
          paid_at?: string | null
          period_end?: string | null
          period_start?: string | null
          status: string
          stripe_invoice_id?: string | null
          tenant_id: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          currency?: string
          due_date?: string | null
          hosted_invoice_url?: string | null
          id?: string
          invoice_pdf_url?: string | null
          paid_at?: string | null
          period_end?: string | null
          period_start?: string | null
          status?: string
          stripe_invoice_id?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_invoices_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "billing_invoices_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      buy_payouts: {
        Row: {
          amount: number
          compliance_log_id: string | null
          created_at: string
          customer_id: string
          id: string
          paid_at: string
          paid_by: string | null
          payout_method: Database["public"]["Enums"]["payment_method"]
          reference_number: string | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          compliance_log_id?: string | null
          created_at?: string
          customer_id: string
          id?: string
          paid_at?: string
          paid_by?: string | null
          payout_method: Database["public"]["Enums"]["payment_method"]
          reference_number?: string | null
          tenant_id: string
        }
        Update: {
          amount?: number
          compliance_log_id?: string | null
          created_at?: string
          customer_id?: string
          id?: string
          paid_at?: string
          paid_by?: string | null
          payout_method?: Database["public"]["Enums"]["payment_method"]
          reference_number?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "buy_payouts_compliance_log_id_fkey"
            columns: ["compliance_log_id"]
            isOneToOne: false
            referencedRelation: "compliance_log"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "buy_payouts_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "buy_payouts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "buy_payouts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      card_id_checks: {
        Row: {
          approved_by: string | null
          card_amount: number
          checked_by: string
          created_at: string
          customer_id: string | null
          details_limit: number | null
          evidence: NonNullable<Json>
          how: string
          id: string
          id_limit: number
          kind: string
          payment_ref: string | null
          reason: string | null
          record_id: string | null
          tenant_id: string
          used_at: string | null
          via: string | null
        }
        ComputedFields: never
        Insert: {
          approved_by?: string | null
          card_amount: number
          checked_by: string
          created_at?: string
          customer_id?: string | null
          details_limit?: number | null
          evidence?: NonNullable<Json>
          how: string
          id?: string
          id_limit: number
          kind: string
          payment_ref?: string | null
          reason?: string | null
          record_id?: string | null
          tenant_id: string
          used_at?: string | null
          via?: string | null
        }
        Update: {
          approved_by?: string | null
          card_amount?: number
          checked_by?: string
          created_at?: string
          customer_id?: string | null
          details_limit?: number | null
          evidence?: NonNullable<Json>
          how?: string
          id?: string
          id_limit?: number
          kind?: string
          payment_ref?: string | null
          reason?: string | null
          record_id?: string | null
          tenant_id?: string
          used_at?: string | null
          via?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "card_id_checks_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "card_id_checks_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "card_id_checks_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      chain_customer_flag_acks: {
        Row: {
          acknowledged_at: string
          acknowledged_by: string
          customer_id: string
          flag_id: string
          id: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string
          acknowledged_by: string
          customer_id: string
          flag_id: string
          id?: string
          tenant_id: string
        }
        Update: {
          acknowledged_at?: string
          acknowledged_by?: string
          customer_id?: string
          flag_id?: string
          id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chain_customer_flag_acks_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chain_customer_flag_acks_flag_id_fkey"
            columns: ["flag_id"]
            isOneToOne: false
            referencedRelation: "chain_customer_flags"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chain_customer_flag_acks_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chain_customer_flag_acks_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      chain_customer_flag_reviews: {
        Row: {
          created_at: string
          flag_id: string
          id: string
          notes: string
          requested_by: string
          requesting_tenant_id: string
          review_notes: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          flag_id: string
          id?: string
          notes: string
          requested_by: string
          requesting_tenant_id: string
          review_notes?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
        }
        Update: {
          created_at?: string
          flag_id?: string
          id?: string
          notes?: string
          requested_by?: string
          requesting_tenant_id?: string
          review_notes?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "chain_customer_flag_reviews_flag_id_fkey"
            columns: ["flag_id"]
            isOneToOne: false
            referencedRelation: "chain_customer_flags"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chain_customer_flag_reviews_requesting_tenant_id_fkey"
            columns: ["requesting_tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chain_customer_flag_reviews_requesting_tenant_id_fkey"
            columns: ["requesting_tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      chain_customer_flags: {
        Row: {
          chain_id: string
          created_at: string
          date_of_birth: string | null
          email: string | null
          flagged_by: string
          full_name: string
          id: string
          id_number: string | null
          phone: string | null
          reason: string
          review_notes: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          revoke_notes: string | null
          revoked_at: string | null
          revoked_by: string | null
          source_customer_id: string | null
          source_tenant_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          chain_id: string
          created_at?: string
          date_of_birth?: string | null
          email?: string | null
          flagged_by: string
          full_name: string
          id?: string
          id_number?: string | null
          phone?: string | null
          reason: string
          review_notes?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          revoke_notes?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          source_customer_id?: string | null
          source_tenant_id: string
          status?: string
        }
        Update: {
          chain_id?: string
          created_at?: string
          date_of_birth?: string | null
          email?: string | null
          flagged_by?: string
          full_name?: string
          id?: string
          id_number?: string | null
          phone?: string | null
          reason?: string
          review_notes?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          revoke_notes?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          source_customer_id?: string | null
          source_tenant_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "chain_customer_flags_chain_id_fkey"
            columns: ["chain_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chain_customer_flags_chain_id_fkey"
            columns: ["chain_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chain_customer_flags_source_customer_id_fkey"
            columns: ["source_customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chain_customer_flags_source_tenant_id_fkey"
            columns: ["source_tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chain_customer_flags_source_tenant_id_fkey"
            columns: ["source_tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_events: {
        Row: {
          channel_id: string
          id: string
          outcome: string | null
          processed_at: string | null
          raw_body: string
          received_at: string
          remote_event_id: string
          tenant_id: string
          topic: string
        }
        ComputedFields: never
        Insert: {
          channel_id: string
          id?: string
          outcome?: string | null
          processed_at?: string | null
          raw_body: string
          received_at?: string
          remote_event_id: string
          tenant_id: string
          topic: string
        }
        Update: {
          channel_id?: string
          id?: string
          outcome?: string | null
          processed_at?: string | null
          raw_body?: string
          received_at?: string
          remote_event_id?: string
          tenant_id?: string
          topic?: string
        }
        Relationships: [
          {
            foreignKeyName: "channel_events_channel_id_tenant_id_fkey"
            columns: ["channel_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "sales_channels"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "channel_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_listings: {
        Row: {
          channel_id: string
          created_at: string
          enabled: boolean
          id: string
          inventory_item_id: string
          last_error: string | null
          last_error_at: string | null
          last_pushed_at: string | null
          published_at: string
          published_by: string | null
          pushed_hash: string | null
          pushed_quantity: number | null
          remote_inventory_item_id: string | null
          remote_product_id: string | null
          remote_variant_id: string | null
          removed_at: string | null
          removed_by: string | null
          status: string
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          channel_id: string
          created_at?: string
          enabled?: boolean
          id?: string
          inventory_item_id: string
          last_error?: string | null
          last_error_at?: string | null
          last_pushed_at?: string | null
          published_at?: string
          published_by?: string | null
          pushed_hash?: string | null
          pushed_quantity?: number | null
          remote_inventory_item_id?: string | null
          remote_product_id?: string | null
          remote_variant_id?: string | null
          removed_at?: string | null
          removed_by?: string | null
          status?: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          channel_id?: string
          created_at?: string
          enabled?: boolean
          id?: string
          inventory_item_id?: string
          last_error?: string | null
          last_error_at?: string | null
          last_pushed_at?: string | null
          published_at?: string
          published_by?: string | null
          pushed_hash?: string | null
          pushed_quantity?: number | null
          remote_inventory_item_id?: string | null
          remote_product_id?: string | null
          remote_variant_id?: string | null
          removed_at?: string | null
          removed_by?: string | null
          status?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "channel_listings_channel_id_tenant_id_fkey"
            columns: ["channel_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "sales_channels"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "channel_listings_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_listings_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "public_catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_listings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_listings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_order_items: {
        Row: {
          id: string
          inventory_item_id: string | null
          line_discount: number
          order_id: string
          position: number
          quantity: number
          remote_line_id: string | null
          sku: string | null
          tax: number | null
          tenant_id: string
          title: string
          unit_price: number
        }
        ComputedFields: never
        Insert: {
          id?: string
          inventory_item_id?: string | null
          line_discount: number
          order_id: string
          position: number
          quantity: number
          remote_line_id?: string | null
          sku?: string | null
          tax?: number | null
          tenant_id: string
          title: string
          unit_price: number
        }
        Update: {
          id?: string
          inventory_item_id?: string | null
          line_discount?: number
          order_id?: string
          position?: number
          quantity?: number
          remote_line_id?: string | null
          sku?: string | null
          tax?: number | null
          tenant_id?: string
          title?: string
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "channel_order_items_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_order_items_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "public_catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "channel_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_order_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_order_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_orders: {
        Row: {
          attention_detail: Json | null
          attention_reason: string | null
          channel_cancelled_at: string | null
          channel_id: string
          channel_refunded_at: string | null
          contact_email: string | null
          contact_name: string | null
          contact_phone: string | null
          created_at: string
          currency: string
          customer_id: string | null
          discount_total: number
          event_id: string | null
          id: string
          items_total: number
          remote_created_at: string | null
          remote_order_id: string
          remote_order_number: string | null
          resolved_at: string | null
          resolved_by: string | null
          resolved_note: string | null
          sale_id: string | null
          shipping_total: number
          status: string
          tax_total: number
          tenant_id: string
          total: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attention_detail?: Json | null
          attention_reason?: string | null
          channel_cancelled_at?: string | null
          channel_id: string
          channel_refunded_at?: string | null
          contact_email?: string | null
          contact_name?: string | null
          contact_phone?: string | null
          created_at?: string
          currency: string
          customer_id?: string | null
          discount_total: number
          event_id?: string | null
          id?: string
          items_total: number
          remote_created_at?: string | null
          remote_order_id: string
          remote_order_number?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          resolved_note?: string | null
          sale_id?: string | null
          shipping_total: number
          status?: string
          tax_total: number
          tenant_id: string
          total: number
          updated_at?: string
        }
        Update: {
          attention_detail?: Json | null
          attention_reason?: string | null
          channel_cancelled_at?: string | null
          channel_id?: string
          channel_refunded_at?: string | null
          contact_email?: string | null
          contact_name?: string | null
          contact_phone?: string | null
          created_at?: string
          currency?: string
          customer_id?: string | null
          discount_total?: number
          event_id?: string | null
          id?: string
          items_total?: number
          remote_created_at?: string | null
          remote_order_id?: string
          remote_order_number?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          resolved_note?: string | null
          sale_id?: string | null
          shipping_total?: number
          status?: string
          tax_total?: number
          tenant_id?: string
          total?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "channel_orders_channel_id_tenant_id_fkey"
            columns: ["channel_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "sales_channels"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "channel_orders_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_orders_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "channel_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_orders_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_orders_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_orders_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_outbox: {
        Row: {
          attempts: number
          channel_id: string
          claimed_at: string | null
          claimed_until: string | null
          created_at: string
          done_at: string | null
          failed_at: string | null
          first_tried_at: string | null
          id: string
          kind: string
          last_error: string | null
          listing_id: string
          next_try_at: string
          requeued_at: string | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          channel_id: string
          claimed_at?: string | null
          claimed_until?: string | null
          created_at?: string
          done_at?: string | null
          failed_at?: string | null
          first_tried_at?: string | null
          id?: string
          kind: string
          last_error?: string | null
          listing_id: string
          next_try_at?: string
          requeued_at?: string | null
          tenant_id: string
        }
        Update: {
          attempts?: number
          channel_id?: string
          claimed_at?: string | null
          claimed_until?: string | null
          created_at?: string
          done_at?: string | null
          failed_at?: string | null
          first_tried_at?: string | null
          id?: string
          kind?: string
          last_error?: string | null
          listing_id?: string
          next_try_at?: string
          requeued_at?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "channel_outbox_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "sales_channels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_outbox_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "channel_listings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_outbox_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_outbox_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      clienteling_rules: {
        Row: {
          created_at: string
          enabled_at: string | null
          is_enabled: boolean
          min_amount: number | null
          offset_days: number | null
          rule_key: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enabled_at?: string | null
          is_enabled?: boolean
          min_amount?: number | null
          offset_days?: number | null
          rule_key: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          enabled_at?: string | null
          is_enabled?: boolean
          min_amount?: number | null
          offset_days?: number | null
          rule_key?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "clienteling_rules_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "clienteling_rules_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      clienteling_snippets: {
        Row: {
          body_en: string
          body_es: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          id: string
          is_active: boolean
          tenant_id: string
          title: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          body_en: string
          body_es?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          is_active?: boolean
          tenant_id: string
          title: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          body_en?: string
          body_es?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          is_active?: boolean
          tenant_id?: string
          title?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "clienteling_snippets_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "clienteling_snippets_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      comm_automation_sends: {
        Row: {
          automation_key: string
          created_at: string
          customer_id: string | null
          id: string
          kind: Database["public"]["Enums"]["message_kind"]
          message_log_id: string | null
          reason: string | null
          related_loan_id: string | null
          status: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          automation_key: string
          created_at?: string
          customer_id?: string | null
          id?: string
          kind: Database["public"]["Enums"]["message_kind"]
          message_log_id?: string | null
          reason?: string | null
          related_loan_id?: string | null
          status: string
          tenant_id: string
        }
        Update: {
          automation_key?: string
          created_at?: string
          customer_id?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["message_kind"]
          message_log_id?: string | null
          reason?: string | null
          related_loan_id?: string | null
          status?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "comm_automation_sends_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comm_automation_sends_message_log_id_fkey"
            columns: ["message_log_id"]
            isOneToOne: false
            referencedRelation: "message_log"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comm_automation_sends_related_loan_id_fkey"
            columns: ["related_loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comm_automation_sends_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comm_automation_sends_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      comm_automations: {
        Row: {
          created_at: string
          is_enabled: boolean
          kind: Database["public"]["Enums"]["message_kind"]
          offset_days: number
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          is_enabled: boolean
          kind: Database["public"]["Enums"]["message_kind"]
          offset_days: number
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          is_enabled?: boolean
          kind?: Database["public"]["Enums"]["message_kind"]
          offset_days?: number
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "comm_automations_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comm_automations_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      commission_entries: {
        Row: {
          amount: number
          basis: number
          category: string | null
          created_at: string
          id: string
          rate: number
          reason: string
          repair_ticket_id: string | null
          sale_id: string | null
          sale_item_id: string | null
          source: string
          tenant_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          basis: number
          category?: string | null
          created_at?: string
          id?: string
          rate: number
          reason: string
          repair_ticket_id?: string | null
          sale_id?: string | null
          sale_item_id?: string | null
          source: string
          tenant_id: string
          user_id: string
        }
        Update: {
          amount?: number
          basis?: number
          category?: string | null
          created_at?: string
          id?: string
          rate?: number
          reason?: string
          repair_ticket_id?: string | null
          sale_id?: string | null
          sale_item_id?: string | null
          source?: string
          tenant_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "commission_entries_repair_ticket_id_fkey"
            columns: ["repair_ticket_id"]
            isOneToOne: false
            referencedRelation: "repair_tickets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commission_entries_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commission_entries_sale_item_id_fkey"
            columns: ["sale_item_id"]
            isOneToOne: false
            referencedRelation: "sale_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commission_entries_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commission_entries_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      commission_rates: {
        Row: {
          category: string | null
          id: string
          pct: number
          tenant_id: string
          updated_at: string
          updated_by: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          id?: string
          pct: number
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          user_id?: string | null
        }
        Update: {
          category?: string | null
          id?: string
          pct?: number
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "commission_rates_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commission_rates_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      commission_settings: {
        Row: {
          online_user_id: string | null
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          online_user_id?: string | null
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          online_user_id?: string | null
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "commission_settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commission_settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      compliance_export_batches: {
        Row: {
          created_at: string
          csv_body: string
          filename: string
          format: Database["public"]["Enums"]["police_report_format"]
          generated_by: string
          id: string
          range_end: string
          range_start: string
          row_count: number
          tenant_id: string
          transaction_count: number
          voided_after_report: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          csv_body: string
          filename: string
          format: Database["public"]["Enums"]["police_report_format"]
          generated_by?: string
          id?: string
          range_end: string
          range_start: string
          row_count?: number
          tenant_id: string
          transaction_count?: number
          voided_after_report?: NonNullable<Json>
        }
        Update: {
          created_at?: string
          csv_body?: string
          filename?: string
          format?: Database["public"]["Enums"]["police_report_format"]
          generated_by?: string
          id?: string
          range_end?: string
          range_start?: string
          row_count?: number
          tenant_id?: string
          transaction_count?: number
          voided_after_report?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "compliance_export_batches_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compliance_export_batches_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      compliance_log: {
        Row: {
          amount: number | null
          clerk: string | null
          created_at: string
          customer_snapshot: NonNullable<Json>
          event_type: string
          export_outcome: string | null
          exported_at: string | null
          exported_batch_id: string | null
          exported_format:
            | Database["public"]["Enums"]["police_report_format"]
            | null
          id: string
          items_snapshot: NonNullable<Json>
          occurred_at: string
          redeem_by: string | null
          reference_number: string | null
          source_id: string
          source_table: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          clerk?: string | null
          created_at?: string
          customer_snapshot: NonNullable<Json>
          event_type: string
          export_outcome?: string | null
          exported_at?: string | null
          exported_batch_id?: string | null
          exported_format?:
            | Database["public"]["Enums"]["police_report_format"]
            | null
          id?: string
          items_snapshot: NonNullable<Json>
          occurred_at?: string
          redeem_by?: string | null
          reference_number?: string | null
          source_id: string
          source_table: string
          tenant_id: string
        }
        Update: {
          amount?: number | null
          clerk?: string | null
          created_at?: string
          customer_snapshot?: NonNullable<Json>
          event_type?: string
          export_outcome?: string | null
          exported_at?: string | null
          exported_batch_id?: string | null
          exported_format?:
            | Database["public"]["Enums"]["police_report_format"]
            | null
          id?: string
          items_snapshot?: NonNullable<Json>
          occurred_at?: string
          redeem_by?: string | null
          reference_number?: string | null
          source_id?: string
          source_table?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "compliance_log_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compliance_log_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      consignment_payables: {
        Row: {
          commission_amount: number
          commission_pct: number
          consignor_id: string
          created_at: string
          gross_amount: number
          id: string
          inventory_item_id: string
          kind: string
          payable_amount: number
          payout_id: string | null
          reason: string | null
          return_item_id: string | null
          sale_id: string
          sale_item_id: string
          status: string
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          commission_amount: number
          commission_pct: number
          consignor_id: string
          created_at?: string
          gross_amount: number
          id?: string
          inventory_item_id: string
          kind: string
          payable_amount: number
          payout_id?: string | null
          reason?: string | null
          return_item_id?: string | null
          sale_id: string
          sale_item_id: string
          status?: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          commission_amount?: number
          commission_pct?: number
          consignor_id?: string
          created_at?: string
          gross_amount?: number
          id?: string
          inventory_item_id?: string
          kind?: string
          payable_amount?: number
          payout_id?: string | null
          reason?: string | null
          return_item_id?: string | null
          sale_id?: string
          sale_item_id?: string
          status?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "consignment_payables_consignor_id_fkey"
            columns: ["consignor_id"]
            isOneToOne: false
            referencedRelation: "consignors"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consignment_payables_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consignment_payables_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "public_catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consignment_payables_payout_id_fkey"
            columns: ["payout_id"]
            isOneToOne: false
            referencedRelation: "consignment_payouts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consignment_payables_return_item_id_fkey"
            columns: ["return_item_id"]
            isOneToOne: false
            referencedRelation: "return_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consignment_payables_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consignment_payables_sale_item_id_fkey"
            columns: ["sale_item_id"]
            isOneToOne: false
            referencedRelation: "sale_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consignment_payables_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consignment_payables_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      consignment_payouts: {
        Row: {
          amount: number
          consignor_id: string
          created_at: string
          id: string
          notes: string | null
          paid_at: string
          paid_by: string | null
          payout_method: Database["public"]["Enums"]["payment_method"]
          payout_number: string | null
          reference: string | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          consignor_id: string
          created_at?: string
          id?: string
          notes?: string | null
          paid_at?: string
          paid_by?: string | null
          payout_method?: Database["public"]["Enums"]["payment_method"]
          payout_number?: string | null
          reference?: string | null
          tenant_id: string
        }
        Update: {
          amount?: number
          consignor_id?: string
          created_at?: string
          id?: string
          notes?: string | null
          paid_at?: string
          paid_by?: string | null
          payout_method?: Database["public"]["Enums"]["payment_method"]
          payout_number?: string | null
          reference?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "consignment_payouts_consignor_id_fkey"
            columns: ["consignor_id"]
            isOneToOne: false
            referencedRelation: "consignors"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consignment_payouts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consignment_payouts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      consignors: {
        Row: {
          business_name: string | null
          consignor_number: string | null
          created_at: string
          created_by: string | null
          customer_id: string
          default_commission_pct: number
          default_payout_method: Database["public"]["Enums"]["payment_method"]
          deleted_at: string | null
          id: string
          notes: string | null
          status: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          business_name?: string | null
          consignor_number?: string | null
          created_at?: string
          created_by?: string | null
          customer_id: string
          default_commission_pct?: number
          default_payout_method?: Database["public"]["Enums"]["payment_method"]
          deleted_at?: string | null
          id?: string
          notes?: string | null
          status?: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          business_name?: string | null
          consignor_number?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string
          default_commission_pct?: number
          default_payout_method?: Database["public"]["Enums"]["payment_method"]
          deleted_at?: string | null
          id?: string
          notes?: string | null
          status?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "consignors_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consignors_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consignors_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      count_exceptions: {
        Row: {
          close_note: string | null
          code: string | null
          collateral_item_id: string | null
          created_at: string
          description: string | null
          id: string
          inventory_item_id: string | null
          kind: string
          loan_id: string | null
          reason: string | null
          resolution: string | null
          resolution_note: string | null
          resolved_at: string | null
          resolved_by: string | null
          session_id: string
          tenant_id: string
          value: number
        }
        ComputedFields: never
        Insert: {
          close_note?: string | null
          code?: string | null
          collateral_item_id?: string | null
          created_at?: string
          description?: string | null
          id?: string
          inventory_item_id?: string | null
          kind: string
          loan_id?: string | null
          reason?: string | null
          resolution?: string | null
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          session_id: string
          tenant_id: string
          value?: number
        }
        Update: {
          close_note?: string | null
          code?: string | null
          collateral_item_id?: string | null
          created_at?: string
          description?: string | null
          id?: string
          inventory_item_id?: string | null
          kind?: string
          loan_id?: string | null
          reason?: string | null
          resolution?: string | null
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          session_id?: string
          tenant_id?: string
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: "count_exceptions_collateral_item_id_fkey"
            columns: ["collateral_item_id"]
            isOneToOne: false
            referencedRelation: "loan_collateral_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "count_exceptions_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "count_exceptions_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "public_catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "count_exceptions_loan_id_fkey"
            columns: ["loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "count_exceptions_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "count_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "count_exceptions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "count_exceptions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      count_expected: {
        Row: {
          code: string
          collateral_item_id: string | null
          created_at: string
          description: string | null
          id: string
          inventory_item_id: string | null
          loan_id: string | null
          session_id: string
          sku_number: number | null
          state_at_start: string | null
          tenant_id: string
          value: number
        }
        ComputedFields: never
        Insert: {
          code: string
          collateral_item_id?: string | null
          created_at?: string
          description?: string | null
          id?: string
          inventory_item_id?: string | null
          loan_id?: string | null
          session_id: string
          sku_number?: number | null
          state_at_start?: string | null
          tenant_id: string
          value?: number
        }
        Update: {
          code?: string
          collateral_item_id?: string | null
          created_at?: string
          description?: string | null
          id?: string
          inventory_item_id?: string | null
          loan_id?: string | null
          session_id?: string
          sku_number?: number | null
          state_at_start?: string | null
          tenant_id?: string
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: "count_expected_collateral_item_id_fkey"
            columns: ["collateral_item_id"]
            isOneToOne: false
            referencedRelation: "loan_collateral_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "count_expected_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "count_expected_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "public_catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "count_expected_loan_id_fkey"
            columns: ["loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "count_expected_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "count_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "count_expected_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "count_expected_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      count_reads: {
        Row: {
          code: string
          collateral_item_id: string | null
          expected_id: string | null
          first_read_by: string | null
          first_seen_at: string
          id: string
          inventory_item_id: string | null
          last_seen_at: string
          read_count: number
          session_id: string
          source: string
          tag_status: string | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          code: string
          collateral_item_id?: string | null
          expected_id?: string | null
          first_read_by?: string | null
          first_seen_at?: string
          id?: string
          inventory_item_id?: string | null
          last_seen_at?: string
          read_count?: number
          session_id: string
          source?: string
          tag_status?: string | null
          tenant_id: string
        }
        Update: {
          code?: string
          collateral_item_id?: string | null
          expected_id?: string | null
          first_read_by?: string | null
          first_seen_at?: string
          id?: string
          inventory_item_id?: string | null
          last_seen_at?: string
          read_count?: number
          session_id?: string
          source?: string
          tag_status?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "count_reads_collateral_item_id_fkey"
            columns: ["collateral_item_id"]
            isOneToOne: false
            referencedRelation: "loan_collateral_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "count_reads_expected_id_fkey"
            columns: ["expected_id"]
            isOneToOne: false
            referencedRelation: "count_expected"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "count_reads_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "count_reads_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "public_catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "count_reads_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "count_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "count_reads_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "count_reads_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      count_sessions: {
        Row: {
          cancelled_at: string | null
          cancelled_by: string | null
          closed_at: string | null
          closed_by: string | null
          count_number: string
          created_at: string
          deleted_at: string | null
          expected_count: number | null
          id: string
          kind: string
          left_count: number | null
          missing_count: number | null
          missing_value: number | null
          note: string | null
          scope_category:
            | Database["public"]["Enums"]["inventory_category"]
            | null
          scope_location:
            | Database["public"]["Enums"]["inventory_location"]
            | null
          scope_shelf: string | null
          seen_count: number | null
          started_at: string
          started_by: string | null
          status: string
          tenant_id: string
          transfer_id: string | null
          unexpected_count: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cancelled_at?: string | null
          cancelled_by?: string | null
          closed_at?: string | null
          closed_by?: string | null
          count_number: string
          created_at?: string
          deleted_at?: string | null
          expected_count?: number | null
          id?: string
          kind: string
          left_count?: number | null
          missing_count?: number | null
          missing_value?: number | null
          note?: string | null
          scope_category?:
            | Database["public"]["Enums"]["inventory_category"]
            | null
          scope_location?:
            | Database["public"]["Enums"]["inventory_location"]
            | null
          scope_shelf?: string | null
          seen_count?: number | null
          started_at?: string
          started_by?: string | null
          status?: string
          tenant_id: string
          transfer_id?: string | null
          unexpected_count?: number | null
          updated_at?: string
        }
        Update: {
          cancelled_at?: string | null
          cancelled_by?: string | null
          closed_at?: string | null
          closed_by?: string | null
          count_number?: string
          created_at?: string
          deleted_at?: string | null
          expected_count?: number | null
          id?: string
          kind?: string
          left_count?: number | null
          missing_count?: number | null
          missing_value?: number | null
          note?: string | null
          scope_category?:
            | Database["public"]["Enums"]["inventory_category"]
            | null
          scope_location?:
            | Database["public"]["Enums"]["inventory_location"]
            | null
          scope_shelf?: string | null
          seen_count?: number | null
          started_at?: string
          started_by?: string | null
          status?: string
          tenant_id?: string
          transfer_id?: string | null
          unexpected_count?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "count_sessions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "count_sessions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "count_sessions_transfer_id_fkey"
            columns: ["transfer_id"]
            isOneToOne: false
            referencedRelation: "inventory_transfers"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_activities: {
        Row: {
          amount: number | null
          body: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          direction: string | null
          duration_min: number | null
          from_stage: string | null
          id: string
          kind: string
          lead_id: string
          occurred_at: string
          outcome: string | null
          subject: string | null
          to_stage: string | null
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          body?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          direction?: string | null
          duration_min?: number | null
          from_stage?: string | null
          id?: string
          kind: string
          lead_id: string
          occurred_at?: string
          outcome?: string | null
          subject?: string | null
          to_stage?: string | null
        }
        Update: {
          amount?: number | null
          body?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          direction?: string | null
          duration_min?: number | null
          from_stage?: string | null
          id?: string
          kind?: string
          lead_id?: string
          occurred_at?: string
          outcome?: string | null
          subject?: string | null
          to_stage?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "crm_activities_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "crm_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_leads: {
        Row: {
          address: string | null
          city: string | null
          company_name: string
          contact_name: string | null
          contact_title: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          do_not_contact: boolean
          email: string | null
          estimated_value: number | null
          expected_close_date: string | null
          id: string
          lost_reason: string | null
          next_follow_up_at: string | null
          notes: string | null
          owner_id: string | null
          phone: string | null
          priority: string
          source: string
          stage: string
          stage_changed_at: string
          state: string | null
          sunbiz_lead_id: string | null
          tags: string[]
          updated_at: string
          updated_by: string | null
          website: string | null
          won_amount: number | null
          won_at: string | null
          zip: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          city?: string | null
          company_name: string
          contact_name?: string | null
          contact_title?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          do_not_contact?: boolean
          email?: string | null
          estimated_value?: number | null
          expected_close_date?: string | null
          id?: string
          lost_reason?: string | null
          next_follow_up_at?: string | null
          notes?: string | null
          owner_id?: string | null
          phone?: string | null
          priority?: string
          source?: string
          stage?: string
          stage_changed_at?: string
          state?: string | null
          sunbiz_lead_id?: string | null
          tags?: string[]
          updated_at?: string
          updated_by?: string | null
          website?: string | null
          won_amount?: number | null
          won_at?: string | null
          zip?: string | null
        }
        Update: {
          address?: string | null
          city?: string | null
          company_name?: string
          contact_name?: string | null
          contact_title?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          do_not_contact?: boolean
          email?: string | null
          estimated_value?: number | null
          expected_close_date?: string | null
          id?: string
          lost_reason?: string | null
          next_follow_up_at?: string | null
          notes?: string | null
          owner_id?: string | null
          phone?: string | null
          priority?: string
          source?: string
          stage?: string
          stage_changed_at?: string
          state?: string | null
          sunbiz_lead_id?: string | null
          tags?: string[]
          updated_at?: string
          updated_by?: string | null
          website?: string | null
          won_amount?: number | null
          won_at?: string | null
          zip?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "crm_leads_sunbiz_lead_id_fkey"
            columns: ["sunbiz_lead_id"]
            isOneToOne: true
            referencedRelation: "sunbiz_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_letter_templates: {
        Row: {
          body: string
          created_at: string
          created_by: string | null
          deleted_at: string | null
          id: string
          kind: string
          language: string
          name: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          kind: string
          language: string
          name: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          body?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          kind?: string
          language?: string
          name?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      crm_letters: {
        Row: {
          body: string
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          id: string
          kind: string
          language: string
          lead_id: string
          letter_date: string
          mailed_at: string | null
          print_count: number
          printed_at: string | null
          recipient: string[]
          source: string
          template_id: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          kind: string
          language: string
          lead_id: string
          letter_date: string
          mailed_at?: string | null
          print_count?: number
          printed_at?: string | null
          recipient: string[]
          source: string
          template_id?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          body?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          kind?: string
          language?: string
          lead_id?: string
          letter_date?: string
          mailed_at?: string | null
          print_count?: number
          printed_at?: string | null
          recipient?: string[]
          source?: string
          template_id?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_letters_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "crm_leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_letters_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "crm_letter_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_tasks: {
        Row: {
          assigned_to: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          done_at: string | null
          done_by: string | null
          due_at: string
          id: string
          lead_id: string
          title: string
        }
        ComputedFields: never
        Insert: {
          assigned_to?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          done_at?: string | null
          done_by?: string | null
          due_at: string
          id?: string
          lead_id: string
          title: string
        }
        Update: {
          assigned_to?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          done_at?: string | null
          done_by?: string | null
          due_at?: string
          id?: string
          lead_id?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_tasks_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "crm_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      cron_runs: {
        Row: {
          duration_ms: number | null
          error: string | null
          finished_at: string | null
          http_status: number | null
          id: string
          job: string
          ok: boolean | null
          started_at: string
        }
        ComputedFields: never
        Insert: {
          duration_ms?: number | null
          error?: string | null
          finished_at?: string | null
          http_status?: number | null
          id?: string
          job: string
          ok?: boolean | null
          started_at?: string
        }
        Update: {
          duration_ms?: number | null
          error?: string | null
          finished_at?: string | null
          http_status?: number | null
          id?: string
          job?: string
          ok?: boolean | null
          started_at?: string
        }
        Relationships: []
      }
      custom_quote_lines: {
        Row: {
          cost_total: number
          created_at: string
          details: NonNullable<Json>
          id: string
          inventory_item_id: string | null
          kind: Database["public"]["Enums"]["custom_quote_line_kind"]
          label: string
          position: number
          price_locked: boolean
          price_total: number
          quantity: number
          quote_id: string
          tenant_id: string
          unit_cost: number
          unit_price: number
        }
        ComputedFields: never
        Insert: {
          cost_total?: number
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          inventory_item_id?: string | null
          kind: Database["public"]["Enums"]["custom_quote_line_kind"]
          label: string
          position?: number
          price_locked?: boolean
          price_total?: number
          quantity?: number
          quote_id: string
          tenant_id: string
          unit_cost?: number
          unit_price?: number
        }
        Update: {
          cost_total?: number
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          inventory_item_id?: string | null
          kind?: Database["public"]["Enums"]["custom_quote_line_kind"]
          label?: string
          position?: number
          price_locked?: boolean
          price_total?: number
          quantity?: number
          quote_id?: string
          tenant_id?: string
          unit_cost?: number
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "custom_quote_lines_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custom_quote_lines_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "public_catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custom_quote_lines_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "custom_quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custom_quote_lines_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custom_quote_lines_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      custom_quotes: {
        Row: {
          accepted_at: string | null
          balance_due: number
          category: Database["public"]["Enums"]["custom_piece_category"]
          converted_at: string | null
          cost_total: number
          created_at: string
          created_by: string | null
          customer_id: string
          declined_at: string | null
          deleted_at: string | null
          deposit_amount: number
          deposit_pct: number
          description: string
          expires_on: string | null
          id: string
          margin_pct: number
          notes_internal: string | null
          payment_method: Database["public"]["Enums"]["payment_method"] | null
          price_total: number
          public_token: string | null
          public_token_created_at: string | null
          quote_number: string | null
          reference_photo_path: string | null
          repair_ticket_id: string | null
          sent_at: string | null
          size: string | null
          spot_metal_label: string | null
          spot_price_per_gram: number | null
          spot_priced_at: string | null
          status: Database["public"]["Enums"]["custom_quote_status"]
          tenant_id: string
          updated_at: string
          updated_by: string | null
          voided_at: string | null
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          balance_due?: number
          category: Database["public"]["Enums"]["custom_piece_category"]
          converted_at?: string | null
          cost_total?: number
          created_at?: string
          created_by?: string | null
          customer_id: string
          declined_at?: string | null
          deleted_at?: string | null
          deposit_amount?: number
          deposit_pct?: number
          description: string
          expires_on?: string | null
          id?: string
          margin_pct: number
          notes_internal?: string | null
          payment_method?: Database["public"]["Enums"]["payment_method"] | null
          price_total?: number
          public_token?: string | null
          public_token_created_at?: string | null
          quote_number?: string | null
          reference_photo_path?: string | null
          repair_ticket_id?: string | null
          sent_at?: string | null
          size?: string | null
          spot_metal_label?: string | null
          spot_price_per_gram?: number | null
          spot_priced_at?: string | null
          status?: Database["public"]["Enums"]["custom_quote_status"]
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          voided_at?: string | null
        }
        Update: {
          accepted_at?: string | null
          balance_due?: number
          category?: Database["public"]["Enums"]["custom_piece_category"]
          converted_at?: string | null
          cost_total?: number
          created_at?: string
          created_by?: string | null
          customer_id?: string
          declined_at?: string | null
          deleted_at?: string | null
          deposit_amount?: number
          deposit_pct?: number
          description?: string
          expires_on?: string | null
          id?: string
          margin_pct?: number
          notes_internal?: string | null
          payment_method?: Database["public"]["Enums"]["payment_method"] | null
          price_total?: number
          public_token?: string | null
          public_token_created_at?: string | null
          quote_number?: string | null
          reference_photo_path?: string | null
          repair_ticket_id?: string | null
          sent_at?: string | null
          size?: string | null
          spot_metal_label?: string | null
          spot_price_per_gram?: number | null
          spot_priced_at?: string | null
          status?: Database["public"]["Enums"]["custom_quote_status"]
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          voided_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "custom_quotes_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custom_quotes_repair_ticket_id_fkey"
            columns: ["repair_ticket_id"]
            isOneToOne: false
            referencedRelation: "repair_tickets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custom_quotes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custom_quotes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_alert_overrides: {
        Row: {
          alert_ids: string[]
          approved_by: string
          banned: boolean
          created_at: string
          customer_id: string
          id: string
          kind: string
          reason: string | null
          record_id: string | null
          requested_by: string
          tenant_id: string
          used_at: string | null
          via: string
        }
        ComputedFields: never
        Insert: {
          alert_ids?: string[]
          approved_by: string
          banned?: boolean
          created_at?: string
          customer_id: string
          id?: string
          kind: string
          reason?: string | null
          record_id?: string | null
          requested_by: string
          tenant_id: string
          used_at?: string | null
          via: string
        }
        Update: {
          alert_ids?: string[]
          approved_by?: string
          banned?: boolean
          created_at?: string
          customer_id?: string
          id?: string
          kind?: string
          reason?: string | null
          record_id?: string | null
          requested_by?: string
          tenant_id?: string
          used_at?: string | null
          via?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_alert_overrides_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_alert_overrides_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_alert_overrides_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_alerts: {
        Row: {
          applies_to: string[]
          blocks: boolean
          body: string
          created_at: string
          created_by: string | null
          customer_id: string
          id: string
          removed_at: string | null
          removed_by: string | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          applies_to?: string[]
          blocks?: boolean
          body: string
          created_at?: string
          created_by?: string | null
          customer_id: string
          id?: string
          removed_at?: string | null
          removed_by?: string | null
          tenant_id: string
        }
        Update: {
          applies_to?: string[]
          blocks?: boolean
          body?: string
          created_at?: string
          created_by?: string | null
          customer_id?: string
          id?: string
          removed_at?: string | null
          removed_by?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_alerts_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_alerts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_alerts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_appointments: {
        Row: {
          assigned_to: string
          closed_at: string | null
          closed_by: string | null
          created_at: string
          created_by: string | null
          customer_id: string
          ends_at: string
          id: string
          kind: string
          notes: string | null
          outcome: string | null
          reminder_claimed_at: string | null
          reminder_message_log_id: string | null
          reminder_result: string | null
          reminder_sent_at: string | null
          starts_at: string
          status: string
          tenant_id: string
          title: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          assigned_to: string
          closed_at?: string | null
          closed_by?: string | null
          created_at?: string
          created_by?: string | null
          customer_id: string
          ends_at: string
          id?: string
          kind?: string
          notes?: string | null
          outcome?: string | null
          reminder_claimed_at?: string | null
          reminder_message_log_id?: string | null
          reminder_result?: string | null
          reminder_sent_at?: string | null
          starts_at: string
          status?: string
          tenant_id: string
          title?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          assigned_to?: string
          closed_at?: string | null
          closed_by?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string
          ends_at?: string
          id?: string
          kind?: string
          notes?: string | null
          outcome?: string | null
          reminder_claimed_at?: string | null
          reminder_message_log_id?: string | null
          reminder_result?: string | null
          reminder_sent_at?: string | null
          starts_at?: string
          status?: string
          tenant_id?: string
          title?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customer_appointments_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_appointments_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_appointments_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_dates: {
        Row: {
          created_at: string
          created_by: string | null
          customer_id: string
          day: number
          deleted_at: string | null
          deleted_by: string | null
          id: string
          kind: string
          label: string | null
          month: number
          tenant_id: string
          year: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          customer_id: string
          day: number
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          kind: string
          label?: string | null
          month: number
          tenant_id: string
          year?: number | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          customer_id?: string
          day?: number
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          kind?: string
          label?: string | null
          month?: number
          tenant_id?: string
          year?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "customer_dates_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_dates_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_dates_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_documents: {
        Row: {
          byte_size: number | null
          created_at: string
          created_by: string | null
          customer_id: string
          deleted_at: string | null
          id: string
          id_expiry: string | null
          id_number: string | null
          id_state: string | null
          id_type: Database["public"]["Enums"]["id_document_type"] | null
          kind: Database["public"]["Enums"]["customer_doc_kind"]
          mime_type: string | null
          notes: string | null
          purged_at: string | null
          storage_path: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          byte_size?: number | null
          created_at?: string
          created_by?: string | null
          customer_id: string
          deleted_at?: string | null
          id?: string
          id_expiry?: string | null
          id_number?: string | null
          id_state?: string | null
          id_type?: Database["public"]["Enums"]["id_document_type"] | null
          kind: Database["public"]["Enums"]["customer_doc_kind"]
          mime_type?: string | null
          notes?: string | null
          purged_at?: string | null
          storage_path: string
          tenant_id: string
        }
        Update: {
          byte_size?: number | null
          created_at?: string
          created_by?: string | null
          customer_id?: string
          deleted_at?: string | null
          id?: string
          id_expiry?: string | null
          id_number?: string | null
          id_state?: string | null
          id_type?: Database["public"]["Enums"]["id_document_type"] | null
          kind?: Database["public"]["Enums"]["customer_doc_kind"]
          mime_type?: string | null
          notes?: string | null
          purged_at?: string | null
          storage_path?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_documents_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_documents_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_documents_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_followups: {
        Row: {
          action: string
          assigned_to: string | null
          closed_at: string | null
          closed_by: string | null
          created_at: string
          created_by: string | null
          customer_id: string
          due_on: string
          due_time: string | null
          first_due_on: string
          id: string
          note: string | null
          occasion_key: string | null
          opportunity_id: string | null
          outcome: string | null
          rule_key: string | null
          rule_vars: Json | null
          status: string
          tenant_id: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          action: string
          assigned_to?: string | null
          closed_at?: string | null
          closed_by?: string | null
          created_at?: string
          created_by?: string | null
          customer_id: string
          due_on: string
          due_time?: string | null
          first_due_on: string
          id?: string
          note?: string | null
          occasion_key?: string | null
          opportunity_id?: string | null
          outcome?: string | null
          rule_key?: string | null
          rule_vars?: Json | null
          status?: string
          tenant_id: string
          title: string
          updated_at?: string
        }
        Update: {
          action?: string
          assigned_to?: string | null
          closed_at?: string | null
          closed_by?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string
          due_on?: string
          due_time?: string | null
          first_due_on?: string
          id?: string
          note?: string | null
          occasion_key?: string | null
          opportunity_id?: string | null
          outcome?: string | null
          rule_key?: string | null
          rule_vars?: Json | null
          status?: string
          tenant_id?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_followups_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_followups_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "customer_opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_followups_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_followups_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_merges: {
        Row: {
          fk_move_counts: NonNullable<Json>
          id: string
          loser_id: string
          loser_snapshot: NonNullable<Json>
          notes: string | null
          performed_at: string
          performed_by: string | null
          tenant_id: string
          winner_before: NonNullable<Json>
          winner_id: string
        }
        ComputedFields: never
        Insert: {
          fk_move_counts: NonNullable<Json>
          id?: string
          loser_id: string
          loser_snapshot: NonNullable<Json>
          notes?: string | null
          performed_at?: string
          performed_by?: string | null
          tenant_id: string
          winner_before: NonNullable<Json>
          winner_id: string
        }
        Update: {
          fk_move_counts?: NonNullable<Json>
          id?: string
          loser_id?: string
          loser_snapshot?: NonNullable<Json>
          notes?: string | null
          performed_at?: string
          performed_by?: string | null
          tenant_id?: string
          winner_before?: NonNullable<Json>
          winner_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_merges_loser_id_fkey"
            columns: ["loser_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_merges_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_merges_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_merges_winner_id_fkey"
            columns: ["winner_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_opportunities: {
        Row: {
          closed_at: string | null
          closed_by: string | null
          created_at: string
          created_by: string | null
          custom_quote_id: string | null
          customer_id: string
          details: Json | null
          estimated_value: number | null
          expected_on: string | null
          id: string
          kind: string
          lost_reason: string | null
          owner_id: string | null
          source: string
          stage: string
          tenant_id: string
          title: string
          updated_at: string
          updated_by: string | null
          wish_id: string | null
          won_layaway_id: string | null
          won_sale_id: string | null
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          closed_by?: string | null
          created_at?: string
          created_by?: string | null
          custom_quote_id?: string | null
          customer_id: string
          details?: Json | null
          estimated_value?: number | null
          expected_on?: string | null
          id?: string
          kind: string
          lost_reason?: string | null
          owner_id?: string | null
          source?: string
          stage?: string
          tenant_id: string
          title: string
          updated_at?: string
          updated_by?: string | null
          wish_id?: string | null
          won_layaway_id?: string | null
          won_sale_id?: string | null
        }
        Update: {
          closed_at?: string | null
          closed_by?: string | null
          created_at?: string
          created_by?: string | null
          custom_quote_id?: string | null
          customer_id?: string
          details?: Json | null
          estimated_value?: number | null
          expected_on?: string | null
          id?: string
          kind?: string
          lost_reason?: string | null
          owner_id?: string | null
          source?: string
          stage?: string
          tenant_id?: string
          title?: string
          updated_at?: string
          updated_by?: string | null
          wish_id?: string | null
          won_layaway_id?: string | null
          won_sale_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customer_opportunities_custom_quote_id_fkey"
            columns: ["custom_quote_id"]
            isOneToOne: false
            referencedRelation: "custom_quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_opportunities_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_opportunities_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_opportunities_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_opportunities_wish_id_fkey"
            columns: ["wish_id"]
            isOneToOne: false
            referencedRelation: "customer_wishlist_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_opportunities_won_layaway_id_fkey"
            columns: ["won_layaway_id"]
            isOneToOne: false
            referencedRelation: "layaways"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_opportunities_won_sale_id_fkey"
            columns: ["won_sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_opportunity_events: {
        Row: {
          by_user: string | null
          created_at: string
          customer_id: string
          from_stage: string | null
          id: string
          opportunity_id: string
          tenant_id: string
          to_stage: string
        }
        ComputedFields: never
        Insert: {
          by_user?: string | null
          created_at?: string
          customer_id: string
          from_stage?: string | null
          id?: string
          opportunity_id: string
          tenant_id: string
          to_stage: string
        }
        Update: {
          by_user?: string | null
          created_at?: string
          customer_id?: string
          from_stage?: string | null
          id?: string
          opportunity_id?: string
          tenant_id?: string
          to_stage?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_opportunity_events_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_opportunity_events_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "customer_opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_opportunity_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_opportunity_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_portal_invites: {
        Row: {
          consumed_at: string | null
          consumed_by: string | null
          created_at: string
          created_by: string | null
          customer_id: string
          email: string
          expires_at: string
          id: string
          tenant_id: string
          token: string
        }
        ComputedFields: never
        Insert: {
          consumed_at?: string | null
          consumed_by?: string | null
          created_at?: string
          created_by?: string | null
          customer_id: string
          email: string
          expires_at: string
          id?: string
          tenant_id: string
          token?: string
        }
        Update: {
          consumed_at?: string | null
          consumed_by?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string
          email?: string
          expires_at?: string
          id?: string
          tenant_id?: string
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_portal_invites_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_portal_invites_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_portal_invites_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_preferences: {
        Row: {
          budget_max: number | null
          budget_min: number | null
          created_at: string
          customer_id: string
          metals: string[]
          no_followups: boolean
          partner_name: string | null
          partner_ring_size: string | null
          ring_size: string | null
          style_notes: string | null
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          budget_max?: number | null
          budget_min?: number | null
          created_at?: string
          customer_id: string
          metals?: string[]
          no_followups?: boolean
          partner_name?: string | null
          partner_ring_size?: string | null
          ring_size?: string | null
          style_notes?: string | null
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          budget_max?: number | null
          budget_min?: number | null
          created_at?: string
          customer_id?: string
          metals?: string[]
          no_followups?: boolean
          partner_name?: string | null
          partner_ring_size?: string | null
          ring_size?: string | null
          style_notes?: string | null
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customer_preferences_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: true
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_preferences_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_preferences_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_salesperson_events: {
        Row: {
          by_user: string | null
          created_at: string
          customer_id: string
          from_user: string | null
          how: string
          id: string
          reason: string | null
          tenant_id: string
          to_user: string | null
        }
        ComputedFields: never
        Insert: {
          by_user?: string | null
          created_at?: string
          customer_id: string
          from_user?: string | null
          how: string
          id?: string
          reason?: string | null
          tenant_id: string
          to_user?: string | null
        }
        Update: {
          by_user?: string | null
          created_at?: string
          customer_id?: string
          from_user?: string | null
          how?: string
          id?: string
          reason?: string | null
          tenant_id?: string
          to_user?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customer_salesperson_events_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_salesperson_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_salesperson_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_store_copies: {
        Row: {
          created_at: string
          created_by: string | null
          files_copied: number
          from_customer_id: string
          from_tenant_id: string
          id: string
          to_customer_id: string
          to_tenant_id: string
          via: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          files_copied?: number
          from_customer_id: string
          from_tenant_id: string
          id?: string
          to_customer_id: string
          to_tenant_id: string
          via: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          files_copied?: number
          from_customer_id?: string
          from_tenant_id?: string
          id?: string
          to_customer_id?: string
          to_tenant_id?: string
          via?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_store_copies_from_customer_id_fkey"
            columns: ["from_customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_store_copies_from_tenant_id_fkey"
            columns: ["from_tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_store_copies_from_tenant_id_fkey"
            columns: ["from_tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_store_copies_to_customer_id_fkey"
            columns: ["to_customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_store_copies_to_tenant_id_fkey"
            columns: ["to_tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_store_copies_to_tenant_id_fkey"
            columns: ["to_tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_text_consent_events: {
        Row: {
          consent: Database["public"]["Enums"]["text_consent"]
          created_at: string
          created_by: string | null
          customer_id: string
          id: string
          note: string | null
          phone_digits: string | null
          source: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          consent: Database["public"]["Enums"]["text_consent"]
          created_at?: string
          created_by?: string | null
          customer_id: string
          id?: string
          note?: string | null
          phone_digits?: string | null
          source: string
          tenant_id: string
        }
        Update: {
          consent?: Database["public"]["Enums"]["text_consent"]
          created_at?: string
          created_by?: string | null
          customer_id?: string
          id?: string
          note?: string | null
          phone_digits?: string | null
          source?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_text_consent_events_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_text_consent_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_text_consent_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_touches: {
        Row: {
          body: string | null
          by_user: string
          created_at: string
          customer_id: string
          deleted_at: string | null
          deleted_by: string | null
          followup_id: string | null
          id: string
          kind: string
          message_log_id: string | null
          outcome: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          by_user: string
          created_at?: string
          customer_id: string
          deleted_at?: string | null
          deleted_by?: string | null
          followup_id?: string | null
          id?: string
          kind: string
          message_log_id?: string | null
          outcome: string
          tenant_id: string
        }
        Update: {
          body?: string | null
          by_user?: string
          created_at?: string
          customer_id?: string
          deleted_at?: string | null
          deleted_by?: string | null
          followup_id?: string | null
          id?: string
          kind?: string
          message_log_id?: string | null
          outcome?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_touches_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_touches_followup_id_fkey"
            columns: ["followup_id"]
            isOneToOne: false
            referencedRelation: "customer_followups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_touches_message_log_id_fkey"
            columns: ["message_log_id"]
            isOneToOne: false
            referencedRelation: "message_log"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_touches_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_touches_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_wishlist_items: {
        Row: {
          added_by: string | null
          created_at: string
          customer_id: string
          description: string
          fulfilled_at: string | null
          fulfilled_by: string | null
          fulfilled_sale_id: string | null
          id: string
          inventory_item_id: string | null
          item_key: string | null
          kind: string
          occasion: string | null
          price_when_added: number | null
          removed_at: string | null
          removed_by: string | null
          removed_via_site: boolean
          source: string
          stock_when_added: string[]
          storefront_site_id: string | null
          supplier_catalog_item_id: string | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          added_by?: string | null
          created_at?: string
          customer_id: string
          description?: string
          fulfilled_at?: string | null
          fulfilled_by?: string | null
          fulfilled_sale_id?: string | null
          id?: string
          inventory_item_id?: string | null
          item_key?: string | null
          kind: string
          occasion?: string | null
          price_when_added?: number | null
          removed_at?: string | null
          removed_by?: string | null
          removed_via_site?: boolean
          source?: string
          stock_when_added?: string[]
          storefront_site_id?: string | null
          supplier_catalog_item_id?: string | null
          tenant_id: string
        }
        Update: {
          added_by?: string | null
          created_at?: string
          customer_id?: string
          description?: string
          fulfilled_at?: string | null
          fulfilled_by?: string | null
          fulfilled_sale_id?: string | null
          id?: string
          inventory_item_id?: string | null
          item_key?: string | null
          kind?: string
          occasion?: string | null
          price_when_added?: number | null
          removed_at?: string | null
          removed_by?: string | null
          removed_via_site?: boolean
          source?: string
          stock_when_added?: string[]
          storefront_site_id?: string | null
          supplier_catalog_item_id?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_wishlist_items_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_wishlist_items_fulfilled_sale_id_fkey"
            columns: ["fulfilled_sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_wishlist_items_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_wishlist_items_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "public_catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_wishlist_items_storefront_site_id_fkey"
            columns: ["storefront_site_id"]
            isOneToOne: false
            referencedRelation: "storefront_sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_wishlist_items_supplier_catalog_item_id_fkey"
            columns: ["supplier_catalog_item_id"]
            isOneToOne: false
            referencedRelation: "supplier_catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_wishlist_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_wishlist_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          address1: string | null
          address2: string | null
          auth_user_id: string | null
          banned_at: string | null
          banned_by: string | null
          banned_reason: string | null
          city: string | null
          comm_preference: Database["public"]["Enums"]["comm_preference"]
          country: string | null
          created_at: string
          created_by: string | null
          date_of_birth: string | null
          deleted_at: string | null
          deleted_by: string | null
          deleted_reason: string | null
          dl_raw_payload: string | null
          email: string | null
          email_unsubscribe_token: string | null
          eye_color: string | null
          files_purged_at: string | null
          first_name: string
          hair_color: string | null
          height_inches: number | null
          id: string
          id_country: string | null
          id_expiry: string | null
          id_number: string | null
          id_state: string | null
          id_type: Database["public"]["Enums"]["id_document_type"] | null
          identifying_marks: string | null
          import_source: string | null
          is_banned: boolean
          language: string
          last_name: string
          legacy_ref: string | null
          loyalty_points_balance: number
          marketing_opt_in: boolean
          merged_into_id: string | null
          middle_name: string | null
          notes: string | null
          partner_tenant_id: string | null
          phone: string | null
          phone_alt: string | null
          photo_url: string | null
          place_of_employment: string | null
          race: string | null
          referral_code: string | null
          referral_credited: boolean
          referred_by_customer_id: string | null
          salesperson_assigned_at: string | null
          salesperson_id: string | null
          sex: string | null
          state: string | null
          store_credit_balance: number
          tags: string[] | null
          tenant_id: string
          text_consent: Database["public"]["Enums"]["text_consent"]
          text_consent_at: string | null
          text_consent_by: string | null
          text_consent_source: string | null
          updated_at: string
          updated_by: string | null
          weight_lbs: number | null
          zip: string | null
        }
        ComputedFields: never
        Insert: {
          address1?: string | null
          address2?: string | null
          auth_user_id?: string | null
          banned_at?: string | null
          banned_by?: string | null
          banned_reason?: string | null
          city?: string | null
          comm_preference?: Database["public"]["Enums"]["comm_preference"]
          country?: string | null
          created_at?: string
          created_by?: string | null
          date_of_birth?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          deleted_reason?: string | null
          dl_raw_payload?: string | null
          email?: string | null
          email_unsubscribe_token?: string | null
          eye_color?: string | null
          files_purged_at?: string | null
          first_name: string
          hair_color?: string | null
          height_inches?: number | null
          id?: string
          id_country?: string | null
          id_expiry?: string | null
          id_number?: string | null
          id_state?: string | null
          id_type?: Database["public"]["Enums"]["id_document_type"] | null
          identifying_marks?: string | null
          import_source?: string | null
          is_banned?: boolean
          language?: string
          last_name: string
          legacy_ref?: string | null
          loyalty_points_balance?: number
          marketing_opt_in?: boolean
          merged_into_id?: string | null
          middle_name?: string | null
          notes?: string | null
          partner_tenant_id?: string | null
          phone?: string | null
          phone_alt?: string | null
          photo_url?: string | null
          place_of_employment?: string | null
          race?: string | null
          referral_code?: string | null
          referral_credited?: boolean
          referred_by_customer_id?: string | null
          salesperson_assigned_at?: string | null
          salesperson_id?: string | null
          sex?: string | null
          state?: string | null
          store_credit_balance?: number
          tags?: string[] | null
          tenant_id: string
          text_consent?: Database["public"]["Enums"]["text_consent"]
          text_consent_at?: string | null
          text_consent_by?: string | null
          text_consent_source?: string | null
          updated_at?: string
          updated_by?: string | null
          weight_lbs?: number | null
          zip?: string | null
        }
        Update: {
          address1?: string | null
          address2?: string | null
          auth_user_id?: string | null
          banned_at?: string | null
          banned_by?: string | null
          banned_reason?: string | null
          city?: string | null
          comm_preference?: Database["public"]["Enums"]["comm_preference"]
          country?: string | null
          created_at?: string
          created_by?: string | null
          date_of_birth?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          deleted_reason?: string | null
          dl_raw_payload?: string | null
          email?: string | null
          email_unsubscribe_token?: string | null
          eye_color?: string | null
          files_purged_at?: string | null
          first_name?: string
          hair_color?: string | null
          height_inches?: number | null
          id?: string
          id_country?: string | null
          id_expiry?: string | null
          id_number?: string | null
          id_state?: string | null
          id_type?: Database["public"]["Enums"]["id_document_type"] | null
          identifying_marks?: string | null
          import_source?: string | null
          is_banned?: boolean
          language?: string
          last_name?: string
          legacy_ref?: string | null
          loyalty_points_balance?: number
          marketing_opt_in?: boolean
          merged_into_id?: string | null
          middle_name?: string | null
          notes?: string | null
          partner_tenant_id?: string | null
          phone?: string | null
          phone_alt?: string | null
          photo_url?: string | null
          place_of_employment?: string | null
          race?: string | null
          referral_code?: string | null
          referral_credited?: boolean
          referred_by_customer_id?: string | null
          salesperson_assigned_at?: string | null
          salesperson_id?: string | null
          sex?: string | null
          state?: string | null
          store_credit_balance?: number
          tags?: string[] | null
          tenant_id?: string
          text_consent?: Database["public"]["Enums"]["text_consent"]
          text_consent_at?: string | null
          text_consent_by?: string | null
          text_consent_source?: string | null
          updated_at?: string
          updated_by?: string | null
          weight_lbs?: number | null
          zip?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customers_merged_into_id_fkey"
            columns: ["merged_into_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customers_partner_tenant_id_fkey"
            columns: ["partner_tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customers_partner_tenant_id_fkey"
            columns: ["partner_tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customers_referred_by_customer_id_fkey"
            columns: ["referred_by_customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customers_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customers_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      data_export_jobs: {
        Row: {
          completed_at: string | null
          error: string | null
          file_count: number | null
          file_path: string | null
          file_size_bytes: number | null
          id: string
          reason: string
          requested_at: string
          requested_by: string | null
          row_count: number | null
          started_at: string | null
          status: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          error?: string | null
          file_count?: number | null
          file_path?: string | null
          file_size_bytes?: number | null
          id?: string
          reason: string
          requested_at?: string
          requested_by?: string | null
          row_count?: number | null
          started_at?: string | null
          status?: string
          tenant_id: string
        }
        Update: {
          completed_at?: string | null
          error?: string | null
          file_count?: number | null
          file_path?: string | null
          file_size_bytes?: number | null
          id?: string
          reason?: string
          requested_at?: string
          requested_by?: string | null
          row_count?: number | null
          started_at?: string | null
          status?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "data_export_jobs_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "data_export_jobs_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      ebay_listing_events: {
        Row: {
          created_at: string
          error_text: string | null
          http_status: number | null
          id: string
          kind: Database["public"]["Enums"]["ebay_listing_event_kind"]
          listing_id: string | null
          request_payload: Json | null
          response_payload: Json | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error_text?: string | null
          http_status?: number | null
          id?: string
          kind: Database["public"]["Enums"]["ebay_listing_event_kind"]
          listing_id?: string | null
          request_payload?: Json | null
          response_payload?: Json | null
          tenant_id: string
        }
        Update: {
          created_at?: string
          error_text?: string | null
          http_status?: number | null
          id?: string
          kind?: Database["public"]["Enums"]["ebay_listing_event_kind"]
          listing_id?: string | null
          request_payload?: Json | null
          response_payload?: Json | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ebay_listing_events_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "ebay_listings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ebay_listing_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ebay_listing_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      ebay_listings: {
        Row: {
          category_id: string
          condition_id: string
          created_at: string
          created_by: string | null
          currency: string
          deleted_at: string | null
          description: string
          ebay_listing_id: string | null
          ebay_offer_id: string | null
          ebay_sku: string | null
          error_text: string | null
          format: Database["public"]["Enums"]["ebay_listing_format"]
          id: string
          inventory_item_id: string
          last_synced_at: string | null
          list_price: number
          marketing_message: string | null
          photo_urls: NonNullable<Json>
          quantity: number
          sale_id: string | null
          sold_at: string | null
          status: Database["public"]["Enums"]["ebay_listing_status"]
          tenant_id: string
          title: string
          updated_at: string
          updated_by: string | null
          view_count: number | null
          watcher_count: number | null
        }
        ComputedFields: never
        Insert: {
          category_id: string
          condition_id: string
          created_at?: string
          created_by?: string | null
          currency?: string
          deleted_at?: string | null
          description: string
          ebay_listing_id?: string | null
          ebay_offer_id?: string | null
          ebay_sku?: string | null
          error_text?: string | null
          format?: Database["public"]["Enums"]["ebay_listing_format"]
          id?: string
          inventory_item_id: string
          last_synced_at?: string | null
          list_price: number
          marketing_message?: string | null
          photo_urls?: NonNullable<Json>
          quantity?: number
          sale_id?: string | null
          sold_at?: string | null
          status?: Database["public"]["Enums"]["ebay_listing_status"]
          tenant_id: string
          title: string
          updated_at?: string
          updated_by?: string | null
          view_count?: number | null
          watcher_count?: number | null
        }
        Update: {
          category_id?: string
          condition_id?: string
          created_at?: string
          created_by?: string | null
          currency?: string
          deleted_at?: string | null
          description?: string
          ebay_listing_id?: string | null
          ebay_offer_id?: string | null
          ebay_sku?: string | null
          error_text?: string | null
          format?: Database["public"]["Enums"]["ebay_listing_format"]
          id?: string
          inventory_item_id?: string
          last_synced_at?: string | null
          list_price?: number
          marketing_message?: string | null
          photo_urls?: NonNullable<Json>
          quantity?: number
          sale_id?: string | null
          sold_at?: string | null
          status?: Database["public"]["Enums"]["ebay_listing_status"]
          tenant_id?: string
          title?: string
          updated_at?: string
          updated_by?: string | null
          view_count?: number | null
          watcher_count?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "ebay_listings_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ebay_listings_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "public_catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ebay_listings_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ebay_listings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ebay_listings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      email_campaign_recipients: {
        Row: {
          bounce_reason: string | null
          bounced_at: string | null
          campaign_id: string
          complained_at: string | null
          created_at: string
          customer_id: string
          delivered_at: string | null
          email: string
          failed_at: string | null
          failure_reason: string | null
          id: string
          language: string
          message_log_id: string | null
          resend_message_id: string | null
          sent_at: string | null
          status: Database["public"]["Enums"]["email_campaign_recipient_status"]
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          bounce_reason?: string | null
          bounced_at?: string | null
          campaign_id: string
          complained_at?: string | null
          created_at?: string
          customer_id: string
          delivered_at?: string | null
          email: string
          failed_at?: string | null
          failure_reason?: string | null
          id?: string
          language: string
          message_log_id?: string | null
          resend_message_id?: string | null
          sent_at?: string | null
          status?: Database["public"]["Enums"]["email_campaign_recipient_status"]
          tenant_id: string
        }
        Update: {
          bounce_reason?: string | null
          bounced_at?: string | null
          campaign_id?: string
          complained_at?: string | null
          created_at?: string
          customer_id?: string
          delivered_at?: string | null
          email?: string
          failed_at?: string | null
          failure_reason?: string | null
          id?: string
          language?: string
          message_log_id?: string | null
          resend_message_id?: string | null
          sent_at?: string | null
          status?: Database["public"]["Enums"]["email_campaign_recipient_status"]
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_campaign_recipients_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "email_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_campaign_recipients_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_campaign_recipients_message_log_id_fkey"
            columns: ["message_log_id"]
            isOneToOne: false
            referencedRelation: "message_log"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_campaign_recipients_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_campaign_recipients_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      email_campaigns: {
        Row: {
          body_html: string
          body_text: string
          bounced_count: number
          complained_count: number
          created_at: string
          created_by: string | null
          deleted_at: string | null
          delivered_count: number
          failed_count: number
          id: string
          name: string
          recipient_count: number
          scheduled_at: string | null
          segment_language: string | null
          segment_marketing_opt_in_only: boolean
          segment_tags: string[]
          sent_at: string | null
          status: Database["public"]["Enums"]["email_campaign_status"]
          subject: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          body_html: string
          body_text: string
          bounced_count?: number
          complained_count?: number
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          delivered_count?: number
          failed_count?: number
          id?: string
          name: string
          recipient_count?: number
          scheduled_at?: string | null
          segment_language?: string | null
          segment_marketing_opt_in_only?: boolean
          segment_tags?: string[]
          sent_at?: string | null
          status?: Database["public"]["Enums"]["email_campaign_status"]
          subject: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          body_html?: string
          body_text?: string
          bounced_count?: number
          complained_count?: number
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          delivered_count?: number
          failed_count?: number
          id?: string
          name?: string
          recipient_count?: number
          scheduled_at?: string | null
          segment_language?: string | null
          segment_marketing_opt_in_only?: boolean
          segment_tags?: string[]
          sent_at?: string | null
          status?: Database["public"]["Enums"]["email_campaign_status"]
          subject?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "email_campaigns_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_campaigns_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      ffl_book: {
        Row: {
          acq_address: string | null
          acq_collateral_item_id: string | null
          acq_customer_id: string | null
          acq_ffl_number: string | null
          acq_kind: string
          acq_loan_id: string | null
          acq_name: string
          acq_transfer_id: string | null
          acquired_on: string
          caliber: string | null
          created_at: string
          created_by: string | null
          disp_address: string | null
          disp_customer_id: string | null
          disp_ffl_number: string | null
          disp_kind: string | null
          disp_loan_id: string | null
          disp_name: string | null
          disp_sale_id: string | null
          disp_transfer_id: string | null
          disposed_by: string | null
          disposed_on: string | null
          firearm_type: string | null
          form_4473_number: string | null
          id: string
          importer: string | null
          inventory_item_id: string | null
          line_number: number
          manufacturer: string | null
          model: string | null
          nics_transaction_number: string | null
          serial_number: string | null
          tenant_id: string
          void_reason: string | null
          voided_at: string | null
        }
        ComputedFields: never
        Insert: {
          acq_address?: string | null
          acq_collateral_item_id?: string | null
          acq_customer_id?: string | null
          acq_ffl_number?: string | null
          acq_kind: string
          acq_loan_id?: string | null
          acq_name: string
          acq_transfer_id?: string | null
          acquired_on: string
          caliber?: string | null
          created_at?: string
          created_by?: string | null
          disp_address?: string | null
          disp_customer_id?: string | null
          disp_ffl_number?: string | null
          disp_kind?: string | null
          disp_loan_id?: string | null
          disp_name?: string | null
          disp_sale_id?: string | null
          disp_transfer_id?: string | null
          disposed_by?: string | null
          disposed_on?: string | null
          firearm_type?: string | null
          form_4473_number?: string | null
          id?: string
          importer?: string | null
          inventory_item_id?: string | null
          line_number: number
          manufacturer?: string | null
          model?: string | null
          nics_transaction_number?: string | null
          serial_number?: string | null
          tenant_id: string
          void_reason?: string | null
          voided_at?: string | null
        }
        Update: {
          acq_address?: string | null
          acq_collateral_item_id?: string | null
          acq_customer_id?: string | null
          acq_ffl_number?: string | null
          acq_kind?: string
          acq_loan_id?: string | null
          acq_name?: string
          acq_transfer_id?: string | null
          acquired_on?: string
          caliber?: string | null
          created_at?: string
          created_by?: string | null
          disp_address?: string | null
          disp_customer_id?: string | null
          disp_ffl_number?: string | null
          disp_kind?: string | null
          disp_loan_id?: string | null
          disp_name?: string | null
          disp_sale_id?: string | null
          disp_transfer_id?: string | null
          disposed_by?: string | null
          disposed_on?: string | null
          firearm_type?: string | null
          form_4473_number?: string | null
          id?: string
          importer?: string | null
          inventory_item_id?: string | null
          line_number?: number
          manufacturer?: string | null
          model?: string | null
          nics_transaction_number?: string | null
          serial_number?: string | null
          tenant_id?: string
          void_reason?: string | null
          voided_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ffl_book_acq_collateral_item_id_fkey"
            columns: ["acq_collateral_item_id"]
            isOneToOne: true
            referencedRelation: "loan_collateral_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ffl_book_acq_customer_id_fkey"
            columns: ["acq_customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ffl_book_acq_loan_id_fkey"
            columns: ["acq_loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ffl_book_acq_transfer_id_fkey"
            columns: ["acq_transfer_id"]
            isOneToOne: false
            referencedRelation: "ffl_transfers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ffl_book_disp_customer_id_fkey"
            columns: ["disp_customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ffl_book_disp_loan_id_fkey"
            columns: ["disp_loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ffl_book_disp_sale_id_fkey"
            columns: ["disp_sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ffl_book_disp_transfer_id_fkey"
            columns: ["disp_transfer_id"]
            isOneToOne: false
            referencedRelation: "ffl_transfers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ffl_book_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: true
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ffl_book_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: true
            referencedRelation: "public_catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ffl_book_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ffl_book_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      ffl_book_corrections: {
        Row: {
          book_id: string
          created_at: string
          field: string
          id: string
          new_value: string | null
          old_value: string | null
          reason: string
          tenant_id: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          book_id: string
          created_at?: string
          field: string
          id?: string
          new_value?: string | null
          old_value?: string | null
          reason: string
          tenant_id: string
          user_id?: string | null
        }
        Update: {
          book_id?: string
          created_at?: string
          field?: string
          id?: string
          new_value?: string | null
          old_value?: string | null
          reason?: string
          tenant_id?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ffl_book_corrections_book_id_fkey"
            columns: ["book_id"]
            isOneToOne: false
            referencedRelation: "ffl_book"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ffl_book_corrections_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ffl_book_corrections_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      ffl_buyer_checkins: {
        Row: {
          answers: Json | null
          closed_at: string | null
          closed_by: string | null
          created_at: string
          created_by: string | null
          customer_id: string
          emailed_to: string | null
          expires_at: string
          id: string
          language: string
          status: string
          submitted_at: string | null
          tenant_id: string
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          answers?: Json | null
          closed_at?: string | null
          closed_by?: string | null
          created_at?: string
          created_by?: string | null
          customer_id: string
          emailed_to?: string | null
          expires_at: string
          id?: string
          language: string
          status?: string
          submitted_at?: string | null
          tenant_id: string
          token_hash: string
        }
        Update: {
          answers?: Json | null
          closed_at?: string | null
          closed_by?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string
          emailed_to?: string | null
          expires_at?: string
          id?: string
          language?: string
          status?: string
          submitted_at?: string | null
          tenant_id?: string
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "ffl_buyer_checkins_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ffl_buyer_checkins_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ffl_buyer_checkins_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      ffl_redemption_checks: {
        Row: {
          checked_at: string
          checked_by: string | null
          form_4473_number: string
          id: string
          loan_id: string
          nics_transaction_number: string
          tenant_id: string
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          checked_at?: string
          checked_by?: string | null
          form_4473_number: string
          id?: string
          loan_id: string
          nics_transaction_number: string
          tenant_id: string
          used_at?: string | null
        }
        Update: {
          checked_at?: string
          checked_by?: string | null
          form_4473_number?: string
          id?: string
          loan_id?: string
          nics_transaction_number?: string
          tenant_id?: string
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ffl_redemption_checks_loan_id_fkey"
            columns: ["loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ffl_redemption_checks_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ffl_redemption_checks_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      ffl_sale_checks: {
        Row: {
          checked_at: string
          checked_by: string | null
          customer_id: string
          form_4473_number: string
          id: string
          inventory_item_id: string
          nics_transaction_number: string
          tenant_id: string
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          checked_at?: string
          checked_by?: string | null
          customer_id: string
          form_4473_number: string
          id?: string
          inventory_item_id: string
          nics_transaction_number: string
          tenant_id: string
          used_at?: string | null
        }
        Update: {
          checked_at?: string
          checked_by?: string | null
          customer_id?: string
          form_4473_number?: string
          id?: string
          inventory_item_id?: string
          nics_transaction_number?: string
          tenant_id?: string
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ffl_sale_checks_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ffl_sale_checks_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ffl_sale_checks_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "public_catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ffl_sale_checks_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ffl_sale_checks_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      ffl_transfers: {
        Row: {
          carrier: string | null
          created_at: string
          created_by: string | null
          direction: string
          id: string
          license_copy_path: string | null
          notes: string | null
          other_address: string
          other_ffl_number: string
          other_name: string
          tenant_id: string
          tracking_number: string | null
          transfer_date: string
          transfer_number: string
        }
        ComputedFields: never
        Insert: {
          carrier?: string | null
          created_at?: string
          created_by?: string | null
          direction: string
          id?: string
          license_copy_path?: string | null
          notes?: string | null
          other_address: string
          other_ffl_number: string
          other_name: string
          tenant_id: string
          tracking_number?: string | null
          transfer_date: string
          transfer_number: string
        }
        Update: {
          carrier?: string | null
          created_at?: string
          created_by?: string | null
          direction?: string
          id?: string
          license_copy_path?: string | null
          notes?: string | null
          other_address?: string
          other_ffl_number?: string
          other_name?: string
          tenant_id?: string
          tracking_number?: string | null
          transfer_date?: string
          transfer_number?: string
        }
        Relationships: [
          {
            foreignKeyName: "ffl_transfers_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ffl_transfers_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      floor_fixtures: {
        Row: {
          code: string
          created_at: string
          deleted_at: string | null
          depth_ft: number
          id: string
          kind: string
          location: Database["public"]["Enums"]["inventory_location"] | null
          name: string | null
          plan_id: string
          position: number
          tenant_id: string
          trays_per_row: number
          updated_at: string
          width_ft: number
          x_ft: number
          y_ft: number
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          deleted_at?: string | null
          depth_ft: number
          id?: string
          kind: string
          location?: Database["public"]["Enums"]["inventory_location"] | null
          name?: string | null
          plan_id: string
          position?: number
          tenant_id: string
          trays_per_row?: number
          updated_at?: string
          width_ft: number
          x_ft: number
          y_ft: number
        }
        Update: {
          code?: string
          created_at?: string
          deleted_at?: string | null
          depth_ft?: number
          id?: string
          kind?: string
          location?: Database["public"]["Enums"]["inventory_location"] | null
          name?: string | null
          plan_id?: string
          position?: number
          tenant_id?: string
          trays_per_row?: number
          updated_at?: string
          width_ft?: number
          x_ft?: number
          y_ft?: number
        }
        Relationships: [
          {
            foreignKeyName: "floor_fixtures_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "floor_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "floor_fixtures_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "floor_fixtures_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      floor_plans: {
        Row: {
          count_stale_days: number
          created_at: string
          depth_ft: number
          id: string
          name: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
          width_ft: number
        }
        ComputedFields: never
        Insert: {
          count_stale_days?: number
          created_at?: string
          depth_ft: number
          id?: string
          name?: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
          width_ft: number
        }
        Update: {
          count_stale_days?: number
          created_at?: string
          depth_ft?: number
          id?: string
          name?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
          width_ft?: number
        }
        Relationships: [
          {
            foreignKeyName: "floor_plans_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "floor_plans_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      floor_trays: {
        Row: {
          code: string
          created_at: string
          deleted_at: string | null
          fixture_id: string
          holds: string | null
          id: string
          position: number
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          deleted_at?: string | null
          fixture_id: string
          holds?: string | null
          id?: string
          position?: number
          tenant_id: string
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          deleted_at?: string | null
          fixture_id?: string
          holds?: string | null
          id?: string
          position?: number
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "floor_trays_fixture_id_fkey"
            columns: ["fixture_id"]
            isOneToOne: false
            referencedRelation: "floor_fixtures"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "floor_trays_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "floor_trays_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      health_runs: {
        Row: {
          alerted: boolean
          critical: number
          id: string
          ran_at: string
          results: NonNullable<Json>
          source: string
          warning: number
        }
        ComputedFields: never
        Insert: {
          alerted?: boolean
          critical?: number
          id?: string
          ran_at?: string
          results: NonNullable<Json>
          source: string
          warning?: number
        }
        Update: {
          alerted?: boolean
          critical?: number
          id?: string
          ran_at?: string
          results?: NonNullable<Json>
          source?: string
          warning?: number
        }
        Relationships: []
      }
      inventory_item_photos: {
        Row: {
          byte_size: number | null
          caption: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          id: string
          is_primary: boolean
          item_id: string
          mime_type: string | null
          position: number
          storage_path: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          byte_size?: number | null
          caption?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          is_primary?: boolean
          item_id: string
          mime_type?: string | null
          position?: number
          storage_path: string
          tenant_id: string
        }
        Update: {
          byte_size?: number | null
          caption?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          is_primary?: boolean
          item_id?: string
          mime_type?: string | null
          position?: number
          storage_path?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_item_photos_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_item_photos_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "public_catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_item_photos_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_item_photos_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_item_stones: {
        Row: {
          carat: number | null
          certificate: string | null
          certificate_details: string | null
          certificate_lab: string | null
          clarity: string | null
          color: string | null
          count: number
          created_at: string
          cut: string | null
          deleted_at: string | null
          id: string
          is_total_carat: boolean
          item_id: string
          notes: string | null
          position: number
          stone_type: string | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          carat?: number | null
          certificate?: string | null
          certificate_details?: string | null
          certificate_lab?: string | null
          clarity?: string | null
          color?: string | null
          count?: number
          created_at?: string
          cut?: string | null
          deleted_at?: string | null
          id?: string
          is_total_carat?: boolean
          item_id: string
          notes?: string | null
          position?: number
          stone_type?: string | null
          tenant_id: string
        }
        Update: {
          carat?: number | null
          certificate?: string | null
          certificate_details?: string | null
          certificate_lab?: string | null
          clarity?: string | null
          color?: string | null
          count?: number
          created_at?: string
          cut?: string | null
          deleted_at?: string | null
          id?: string
          is_total_carat?: boolean
          item_id?: string
          notes?: string | null
          position?: number
          stone_type?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_item_stones_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_item_stones_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "public_catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_item_stones_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_item_stones_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_items: {
        Row: {
          acquired_at: string
          acquired_cost: number | null
          acquired_from_customer_id: string | null
          brand: string | null
          category: Database["public"]["Enums"]["inventory_category"]
          coating: Database["public"]["Enums"]["inventory_coating"]
          condition: Database["public"]["Enums"]["inventory_condition"] | null
          consignment_commission_pct: number | null
          consignment_expires_on: string | null
          consignment_min_price: number | null
          consignor_id: string | null
          cost_basis: number
          created_at: string
          created_by: string | null
          custom_fields: NonNullable<Json>
          deleted_at: string | null
          deleted_by: string | null
          deleted_reason: string | null
          description: string
          finish: string | null
          firearm_caliber: string | null
          firearm_importer: string | null
          firearm_type: string | null
          hold_until: string | null
          id: string
          import_ref: string | null
          import_source: string | null
          instagram_url: string | null
          is_firearm: boolean
          is_hidden_from_catalog: boolean
          jewelry_size: string | null
          karat: string | null
          layaway_allowed: boolean
          legacy_code: string | null
          list_price: number | null
          location: Database["public"]["Enums"]["inventory_location"]
          memo_id: string | null
          metal: Database["public"]["Enums"]["metal_type"] | null
          model: string | null
          notes: string | null
          online_description: string | null
          receipt_id: string | null
          receipt_line_id: string | null
          released_from_hold_at: string | null
          reserved_order_id: string | null
          sale_price: number | null
          same_item_key: string | null
          serial_number: string | null
          shelf_location: string | null
          sku: string
          sku_number: number
          sold_at: string | null
          source: Database["public"]["Enums"]["inventory_source"]
          source_collateral_item_id: string | null
          source_loan_id: string | null
          source_repair_id: string | null
          source_vendor: string | null
          spot_at_add_fetched_at: string | null
          spot_at_add_metal: string | null
          spot_at_add_oz: number | null
          staff_memo: string | null
          status: Database["public"]["Enums"]["inventory_status"]
          tag_printed_at: string | null
          tags: string[] | null
          tenant_id: string
          tiktok_url: string | null
          updated_at: string
          updated_by: string | null
          weight_dwt: number | null
          weight_grams: number | null
          wholesale_price: number | null
          on_online_store: boolean | null
          rfid_tagged: boolean | null
          storefront_item_listed: boolean | null
        }
        ComputedFields:
          | "on_online_store"
          | "rfid_tagged"
          | "storefront_item_listed"
        Insert: {
          acquired_at?: string
          acquired_cost?: number | null
          acquired_from_customer_id?: string | null
          brand?: string | null
          category?: Database["public"]["Enums"]["inventory_category"]
          coating?: Database["public"]["Enums"]["inventory_coating"]
          condition?: Database["public"]["Enums"]["inventory_condition"] | null
          consignment_commission_pct?: number | null
          consignment_expires_on?: string | null
          consignment_min_price?: number | null
          consignor_id?: string | null
          cost_basis?: number
          created_at?: string
          created_by?: string | null
          custom_fields?: NonNullable<Json>
          deleted_at?: string | null
          deleted_by?: string | null
          deleted_reason?: string | null
          description: string
          finish?: string | null
          firearm_caliber?: string | null
          firearm_importer?: string | null
          firearm_type?: string | null
          hold_until?: string | null
          id?: string
          import_ref?: string | null
          import_source?: string | null
          instagram_url?: string | null
          is_firearm?: boolean
          is_hidden_from_catalog?: boolean
          jewelry_size?: string | null
          karat?: string | null
          layaway_allowed?: boolean
          legacy_code?: string | null
          list_price?: number | null
          location?: Database["public"]["Enums"]["inventory_location"]
          memo_id?: string | null
          metal?: Database["public"]["Enums"]["metal_type"] | null
          model?: string | null
          notes?: string | null
          online_description?: string | null
          receipt_id?: string | null
          receipt_line_id?: string | null
          released_from_hold_at?: string | null
          reserved_order_id?: string | null
          sale_price?: number | null
          same_item_key?: never
          serial_number?: string | null
          shelf_location?: string | null
          sku: string
          sku_number: number
          sold_at?: string | null
          source: Database["public"]["Enums"]["inventory_source"]
          source_collateral_item_id?: string | null
          source_loan_id?: string | null
          source_repair_id?: string | null
          source_vendor?: string | null
          spot_at_add_fetched_at?: string | null
          spot_at_add_metal?: string | null
          spot_at_add_oz?: number | null
          staff_memo?: string | null
          status?: Database["public"]["Enums"]["inventory_status"]
          tag_printed_at?: string | null
          tags?: string[] | null
          tenant_id: string
          tiktok_url?: string | null
          updated_at?: string
          updated_by?: string | null
          weight_dwt?: number | null
          weight_grams?: number | null
          wholesale_price?: number | null
        }
        Update: {
          acquired_at?: string
          acquired_cost?: number | null
          acquired_from_customer_id?: string | null
          brand?: string | null
          category?: Database["public"]["Enums"]["inventory_category"]
          coating?: Database["public"]["Enums"]["inventory_coating"]
          condition?: Database["public"]["Enums"]["inventory_condition"] | null
          consignment_commission_pct?: number | null
          consignment_expires_on?: string | null
          consignment_min_price?: number | null
          consignor_id?: string | null
          cost_basis?: number
          created_at?: string
          created_by?: string | null
          custom_fields?: NonNullable<Json>
          deleted_at?: string | null
          deleted_by?: string | null
          deleted_reason?: string | null
          description?: string
          finish?: string | null
          firearm_caliber?: string | null
          firearm_importer?: string | null
          firearm_type?: string | null
          hold_until?: string | null
          id?: string
          import_ref?: string | null
          import_source?: string | null
          instagram_url?: string | null
          is_firearm?: boolean
          is_hidden_from_catalog?: boolean
          jewelry_size?: string | null
          karat?: string | null
          layaway_allowed?: boolean
          legacy_code?: string | null
          list_price?: number | null
          location?: Database["public"]["Enums"]["inventory_location"]
          memo_id?: string | null
          metal?: Database["public"]["Enums"]["metal_type"] | null
          model?: string | null
          notes?: string | null
          online_description?: string | null
          receipt_id?: string | null
          receipt_line_id?: string | null
          released_from_hold_at?: string | null
          reserved_order_id?: string | null
          sale_price?: number | null
          same_item_key?: never
          serial_number?: string | null
          shelf_location?: string | null
          sku?: string
          sku_number?: number
          sold_at?: string | null
          source?: Database["public"]["Enums"]["inventory_source"]
          source_collateral_item_id?: string | null
          source_loan_id?: string | null
          source_repair_id?: string | null
          source_vendor?: string | null
          spot_at_add_fetched_at?: string | null
          spot_at_add_metal?: string | null
          spot_at_add_oz?: number | null
          staff_memo?: string | null
          status?: Database["public"]["Enums"]["inventory_status"]
          tag_printed_at?: string | null
          tags?: string[] | null
          tenant_id?: string
          tiktok_url?: string | null
          updated_at?: string
          updated_by?: string | null
          weight_dwt?: number | null
          weight_grams?: number | null
          wholesale_price?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "inventory_items_acquired_from_customer_id_fkey"
            columns: ["acquired_from_customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_items_consignor_id_fkey"
            columns: ["consignor_id"]
            isOneToOne: false
            referencedRelation: "consignors"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_items_memo_id_fkey"
            columns: ["memo_id"]
            isOneToOne: false
            referencedRelation: "inventory_memos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_items_receipt_id_fkey"
            columns: ["receipt_id"]
            isOneToOne: false
            referencedRelation: "inventory_receipts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_items_receipt_line_id_fkey"
            columns: ["receipt_line_id"]
            isOneToOne: false
            referencedRelation: "inventory_receipt_lines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_items_reserved_order_id_fkey"
            columns: ["reserved_order_id"]
            isOneToOne: false
            referencedRelation: "online_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_items_source_collateral_item_id_fkey"
            columns: ["source_collateral_item_id"]
            isOneToOne: false
            referencedRelation: "loan_collateral_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_memo_edits: {
        Row: {
          edited_at: string
          edited_by: string | null
          id: string
          memo_id: string
          new: NonNullable<Json>
          old: NonNullable<Json>
          tenant_id: string
          undone_at: string | null
          undone_by: string | null
        }
        ComputedFields: never
        Insert: {
          edited_at?: string
          edited_by?: string | null
          id?: string
          memo_id: string
          new: NonNullable<Json>
          old: NonNullable<Json>
          tenant_id: string
          undone_at?: string | null
          undone_by?: string | null
        }
        Update: {
          edited_at?: string
          edited_by?: string | null
          id?: string
          memo_id?: string
          new?: NonNullable<Json>
          old?: NonNullable<Json>
          tenant_id?: string
          undone_at?: string | null
          undone_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inventory_memo_edits_memo_id_fkey"
            columns: ["memo_id"]
            isOneToOne: false
            referencedRelation: "inventory_memos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_memo_edits_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_memo_edits_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_memos: {
        Row: {
          bill_id: string | null
          cost: number
          end_kind: string | null
          end_note: string | null
          ended_at: string | null
          ended_by: string | null
          id: string
          item_id: string
          notes: string | null
          return_by: string | null
          sale_id: string | null
          started_at: string
          started_by: string | null
          started_how: string
          tenant_id: string
          undone_at: string | null
          undone_by: string | null
          undone_to: string | null
          vendor_id: string
        }
        ComputedFields: never
        Insert: {
          bill_id?: string | null
          cost: number
          end_kind?: string | null
          end_note?: string | null
          ended_at?: string | null
          ended_by?: string | null
          id?: string
          item_id: string
          notes?: string | null
          return_by?: string | null
          sale_id?: string | null
          started_at?: string
          started_by?: string | null
          started_how?: string
          tenant_id: string
          undone_at?: string | null
          undone_by?: string | null
          undone_to?: string | null
          vendor_id: string
        }
        Update: {
          bill_id?: string | null
          cost?: number
          end_kind?: string | null
          end_note?: string | null
          ended_at?: string | null
          ended_by?: string | null
          id?: string
          item_id?: string
          notes?: string | null
          return_by?: string | null
          sale_id?: string | null
          started_at?: string
          started_by?: string | null
          started_how?: string
          tenant_id?: string
          undone_at?: string | null
          undone_by?: string | null
          undone_to?: string | null
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_memos_bill_id_fkey"
            columns: ["bill_id"]
            isOneToOne: false
            referencedRelation: "inventory_receipts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_memos_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_memos_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "public_catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_memos_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_memos_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_memos_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_memos_undone_to_fkey"
            columns: ["undone_to"]
            isOneToOne: false
            referencedRelation: "inventory_memos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_memos_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_receipt_lines: {
        Row: {
          created_at: string
          group_grams: number | null
          id: string
          item_count: number
          label: string | null
          line_cost: number
          position: number
          pricing: string
          rate: number
          receipt_id: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          group_grams?: number | null
          id?: string
          item_count: number
          label?: string | null
          line_cost: number
          position: number
          pricing: string
          rate: number
          receipt_id: string
          tenant_id: string
        }
        Update: {
          created_at?: string
          group_grams?: number | null
          id?: string
          item_count?: number
          label?: string | null
          line_cost?: number
          position?: number
          pricing?: string
          rate?: number
          receipt_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_receipt_lines_receipt_id_fkey"
            columns: ["receipt_id"]
            isOneToOne: false
            referencedRelation: "inventory_receipts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_receipt_lines_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_receipt_lines_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_receipts: {
        Row: {
          created_at: string
          created_by: string | null
          deleted_at: string | null
          due_on: string
          id: string
          invoice_number: string | null
          item_count: number
          kind: string
          memo_id: string | null
          net_days: number | null
          notes: string | null
          on_memo: boolean
          paid_total: number
          receipt_number: string
          received_on: string
          sendout_id: string | null
          tenant_id: string
          terms: string
          total_cost: number
          vendor_id: string
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          due_on: string
          id?: string
          invoice_number?: string | null
          item_count: number
          kind?: string
          memo_id?: string | null
          net_days?: number | null
          notes?: string | null
          on_memo?: boolean
          paid_total?: number
          receipt_number: string
          received_on: string
          sendout_id?: string | null
          tenant_id: string
          terms?: string
          total_cost: number
          vendor_id: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          due_on?: string
          id?: string
          invoice_number?: string | null
          item_count?: number
          kind?: string
          memo_id?: string | null
          net_days?: number | null
          notes?: string | null
          on_memo?: boolean
          paid_total?: number
          receipt_number?: string
          received_on?: string
          sendout_id?: string | null
          tenant_id?: string
          terms?: string
          total_cost?: number
          vendor_id?: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inventory_receipts_memo_id_fkey"
            columns: ["memo_id"]
            isOneToOne: false
            referencedRelation: "inventory_memos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_receipts_sendout_id_fkey"
            columns: ["sendout_id"]
            isOneToOne: false
            referencedRelation: "repair_sendouts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_receipts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_receipts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_receipts_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_transfer_items: {
        Row: {
          created_at: string
          description_snapshot: string | null
          est_value: number | null
          id: string
          inventory_item_id: string
          sku_snapshot: string | null
          tenant_id: string
          transfer_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description_snapshot?: string | null
          est_value?: number | null
          id?: string
          inventory_item_id: string
          sku_snapshot?: string | null
          tenant_id: string
          transfer_id: string
        }
        Update: {
          created_at?: string
          description_snapshot?: string | null
          est_value?: number | null
          id?: string
          inventory_item_id?: string
          sku_snapshot?: string | null
          tenant_id?: string
          transfer_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_transfer_items_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_transfer_items_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "public_catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_transfer_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_transfer_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_transfer_items_transfer_id_fkey"
            columns: ["transfer_id"]
            isOneToOne: false
            referencedRelation: "inventory_transfers"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_transfers: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          carrier: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          from_tenant_id: string
          id: string
          item_id: string | null
          notes: string | null
          received_at: string | null
          rejected_at: string | null
          rejected_by: string | null
          rejection_reason: string | null
          requested_at: string
          requested_by: string | null
          shipped_at: string | null
          status: Database["public"]["Enums"]["transfer_status"]
          tenant_id: string
          to_tenant_id: string
          tracking_number: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          carrier?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          from_tenant_id: string
          id?: string
          item_id?: string | null
          notes?: string | null
          received_at?: string | null
          rejected_at?: string | null
          rejected_by?: string | null
          rejection_reason?: string | null
          requested_at?: string
          requested_by?: string | null
          shipped_at?: string | null
          status?: Database["public"]["Enums"]["transfer_status"]
          tenant_id: string
          to_tenant_id: string
          tracking_number?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          carrier?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          from_tenant_id?: string
          id?: string
          item_id?: string | null
          notes?: string | null
          received_at?: string | null
          rejected_at?: string | null
          rejected_by?: string | null
          rejection_reason?: string | null
          requested_at?: string
          requested_by?: string | null
          shipped_at?: string | null
          status?: Database["public"]["Enums"]["transfer_status"]
          tenant_id?: string
          to_tenant_id?: string
          tracking_number?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inventory_transfers_from_tenant_id_fkey"
            columns: ["from_tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_transfers_from_tenant_id_fkey"
            columns: ["from_tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_transfers_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_transfers_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "public_catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_transfers_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_transfers_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_transfers_to_tenant_id_fkey"
            columns: ["to_tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_transfers_to_tenant_id_fkey"
            columns: ["to_tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      jurisdictions: {
        Row: {
          buy_hold_days: number
          charge_full_periods: number
          code: string
          country: string
          created_at: string
          default_timezone: string
          grace_days: number
          grace_rolls_to_business_day: boolean
          is_active: boolean
          max_term_days: number | null
          min_charge_cap: number | null
          min_term_days: number | null
          name: string
          notes: string | null
          period_days: number
          police_report_format:
            | Database["public"]["Enums"]["police_report_format"]
            | null
          police_reporting_required: boolean
          purchase_on_form: boolean
          rate_cap_monthly: number | null
          rate_tiers: Json | null
          record_retention_years: number | null
          region: string
          repair_abandon_days: number | null
          statute: string | null
          ticket_backpage: string | null
          ticket_notices: NonNullable<Json>
          updated_at: string
          updated_by: string | null
          verified_on: string | null
          verified_source: string | null
        }
        ComputedFields: never
        Insert: {
          buy_hold_days?: number
          charge_full_periods?: number
          code: string
          country: string
          created_at?: string
          default_timezone?: string
          grace_days?: number
          grace_rolls_to_business_day?: boolean
          is_active?: boolean
          max_term_days?: number | null
          min_charge_cap?: number | null
          min_term_days?: number | null
          name: string
          notes?: string | null
          period_days?: number
          police_report_format?:
            | Database["public"]["Enums"]["police_report_format"]
            | null
          police_reporting_required?: boolean
          purchase_on_form?: boolean
          rate_cap_monthly?: number | null
          rate_tiers?: Json | null
          record_retention_years?: number | null
          region: string
          repair_abandon_days?: number | null
          statute?: string | null
          ticket_backpage?: string | null
          ticket_notices?: NonNullable<Json>
          updated_at?: string
          updated_by?: string | null
          verified_on?: string | null
          verified_source?: string | null
        }
        Update: {
          buy_hold_days?: number
          charge_full_periods?: number
          code?: string
          country?: string
          created_at?: string
          default_timezone?: string
          grace_days?: number
          grace_rolls_to_business_day?: boolean
          is_active?: boolean
          max_term_days?: number | null
          min_charge_cap?: number | null
          min_term_days?: number | null
          name?: string
          notes?: string | null
          period_days?: number
          police_report_format?:
            | Database["public"]["Enums"]["police_report_format"]
            | null
          police_reporting_required?: boolean
          purchase_on_form?: boolean
          rate_cap_monthly?: number | null
          rate_tiers?: Json | null
          record_retention_years?: number | null
          region?: string
          repair_abandon_days?: number | null
          statute?: string | null
          ticket_backpage?: string | null
          ticket_notices?: NonNullable<Json>
          updated_at?: string
          updated_by?: string | null
          verified_on?: string | null
          verified_source?: string | null
        }
        Relationships: []
      }
      label_templates: {
        Row: {
          barcode_payload: string
          created_at: string
          created_by: string | null
          deleted_at: string | null
          dpi: number
          fields: NonNullable<Json>
          gap_in: number
          height_in: number
          id: string
          is_default: boolean
          kind: string
          layout: string
          name: string
          tenant_id: string
          updated_at: string
          width_in: number
        }
        ComputedFields: never
        Insert: {
          barcode_payload?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          dpi?: number
          fields?: NonNullable<Json>
          gap_in?: number
          height_in: number
          id?: string
          is_default?: boolean
          kind: string
          layout?: string
          name: string
          tenant_id: string
          updated_at?: string
          width_in: number
        }
        Update: {
          barcode_payload?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          dpi?: number
          fields?: NonNullable<Json>
          gap_in?: number
          height_in?: number
          id?: string
          is_default?: boolean
          kind?: string
          layout?: string
          name?: string
          tenant_id?: string
          updated_at?: string
          width_in?: number
        }
        Relationships: [
          {
            foreignKeyName: "label_templates_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "label_templates_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      landing_pages: {
        Row: {
          category: string
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          is_active: boolean
          label: string
          sort_order: number
          tenant_id: string | null
          updated_at: string
          updated_by: string | null
          url: string
        }
        ComputedFields: never
        Insert: {
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_active?: boolean
          label: string
          sort_order?: number
          tenant_id?: string | null
          updated_at?: string
          updated_by?: string | null
          url: string
        }
        Update: {
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_active?: boolean
          label?: string
          sort_order?: number
          tenant_id?: string | null
          updated_at?: string
          updated_by?: string | null
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "landing_pages_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "landing_pages_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      laser_orders: {
        Row: {
          chain_length_in: number | null
          created_at: string
          customer_name: string | null
          cut_count: number
          cut_details: Json | null
          deleted_at: string | null
          due_at: string | null
          external_id: string
          finished_at: string | null
          height_mm: number | null
          id: string
          last_sync_error: string | null
          last_synced_at: string | null
          metal: string | null
          notes: string | null
          orocut_order_id: string
          picture_url: string | null
          quantity: number
          reject_reason: string | null
          remote_updated_at: string | null
          repair_ticket_id: string
          sent_at: string
          sent_by: string | null
          status: Database["public"]["Enums"]["laser_order_status"]
          status_history: NonNullable<Json>
          style: string | null
          tenant_id: string
          text: string
          text2: string | null
          thickness_mm: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          chain_length_in?: number | null
          created_at?: string
          customer_name?: string | null
          cut_count?: number
          cut_details?: Json | null
          deleted_at?: string | null
          due_at?: string | null
          external_id: string
          finished_at?: string | null
          height_mm?: number | null
          id?: string
          last_sync_error?: string | null
          last_synced_at?: string | null
          metal?: string | null
          notes?: string | null
          orocut_order_id: string
          picture_url?: string | null
          quantity?: number
          reject_reason?: string | null
          remote_updated_at?: string | null
          repair_ticket_id: string
          sent_at?: string
          sent_by?: string | null
          status?: Database["public"]["Enums"]["laser_order_status"]
          status_history?: NonNullable<Json>
          style?: string | null
          tenant_id: string
          text: string
          text2?: string | null
          thickness_mm?: number | null
          updated_at?: string
        }
        Update: {
          chain_length_in?: number | null
          created_at?: string
          customer_name?: string | null
          cut_count?: number
          cut_details?: Json | null
          deleted_at?: string | null
          due_at?: string | null
          external_id?: string
          finished_at?: string | null
          height_mm?: number | null
          id?: string
          last_sync_error?: string | null
          last_synced_at?: string | null
          metal?: string | null
          notes?: string | null
          orocut_order_id?: string
          picture_url?: string | null
          quantity?: number
          reject_reason?: string | null
          remote_updated_at?: string | null
          repair_ticket_id?: string
          sent_at?: string
          sent_by?: string | null
          status?: Database["public"]["Enums"]["laser_order_status"]
          status_history?: NonNullable<Json>
          style?: string | null
          tenant_id?: string
          text?: string
          text2?: string | null
          thickness_mm?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "laser_orders_repair_ticket_id_fkey"
            columns: ["repair_ticket_id"]
            isOneToOne: false
            referencedRelation: "repair_tickets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "laser_orders_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "laser_orders_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      layaway_item_removals: {
        Row: {
          completed: boolean
          created_at: string
          id: string
          layaway_id: string
          merchandise: number
          paid_before: number
          performed_by: string | null
          reason: string
          refund: number
          refund_method: string | null
          refund_payment_id: string | null
          restock: boolean
          sale_id: string
          sale_item_ids: string[]
          store_credit_event_id: string | null
          tenant_id: string
          total_after: number
          total_before: number
        }
        ComputedFields: never
        Insert: {
          completed?: boolean
          created_at?: string
          id?: string
          layaway_id: string
          merchandise: number
          paid_before: number
          performed_by?: string | null
          reason: string
          refund?: number
          refund_method?: string | null
          refund_payment_id?: string | null
          restock: boolean
          sale_id: string
          sale_item_ids: string[]
          store_credit_event_id?: string | null
          tenant_id: string
          total_after: number
          total_before: number
        }
        Update: {
          completed?: boolean
          created_at?: string
          id?: string
          layaway_id?: string
          merchandise?: number
          paid_before?: number
          performed_by?: string | null
          reason?: string
          refund?: number
          refund_method?: string | null
          refund_payment_id?: string | null
          restock?: boolean
          sale_id?: string
          sale_item_ids?: string[]
          store_credit_event_id?: string | null
          tenant_id?: string
          total_after?: number
          total_before?: number
        }
        Relationships: [
          {
            foreignKeyName: "layaway_item_removals_layaway_id_fkey"
            columns: ["layaway_id"]
            isOneToOne: false
            referencedRelation: "layaways"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "layaway_item_removals_refund_payment_id_fkey"
            columns: ["refund_payment_id"]
            isOneToOne: false
            referencedRelation: "layaway_payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "layaway_item_removals_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "layaway_item_removals_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "layaway_item_removals_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      layaway_payments: {
        Row: {
          amount: number
          card_present_status: Database["public"]["Enums"]["card_present_status"]
          created_at: string
          deleted_at: string | null
          id: string
          layaway_id: string
          legacy_ref: string | null
          moved_layaway_id: string | null
          notes: string | null
          occurred_at: string
          payment_group_id: string | null
          payment_method: Database["public"]["Enums"]["payment_method"]
          payment_reference: string | null
          payment_type_id: string | null
          performed_by: string | null
          reader_id: string | null
          reverses_payment_id: string | null
          stripe_payment_intent_id: string | null
          stripe_session_id: string | null
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          card_present_status?: Database["public"]["Enums"]["card_present_status"]
          created_at?: string
          deleted_at?: string | null
          id?: string
          layaway_id: string
          legacy_ref?: string | null
          moved_layaway_id?: string | null
          notes?: string | null
          occurred_at?: string
          payment_group_id?: string | null
          payment_method: Database["public"]["Enums"]["payment_method"]
          payment_reference?: string | null
          payment_type_id?: string | null
          performed_by?: string | null
          reader_id?: string | null
          reverses_payment_id?: string | null
          stripe_payment_intent_id?: string | null
          stripe_session_id?: string | null
          tenant_id: string
          updated_at?: string
        }
        Update: {
          amount?: number
          card_present_status?: Database["public"]["Enums"]["card_present_status"]
          created_at?: string
          deleted_at?: string | null
          id?: string
          layaway_id?: string
          legacy_ref?: string | null
          moved_layaway_id?: string | null
          notes?: string | null
          occurred_at?: string
          payment_group_id?: string | null
          payment_method?: Database["public"]["Enums"]["payment_method"]
          payment_reference?: string | null
          payment_type_id?: string | null
          performed_by?: string | null
          reader_id?: string | null
          reverses_payment_id?: string | null
          stripe_payment_intent_id?: string | null
          stripe_session_id?: string | null
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "layaway_payments_layaway_id_fkey"
            columns: ["layaway_id"]
            isOneToOne: false
            referencedRelation: "layaways"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "layaway_payments_moved_layaway_id_fkey"
            columns: ["moved_layaway_id"]
            isOneToOne: false
            referencedRelation: "layaways"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "layaway_payments_payment_type_id_fkey"
            columns: ["payment_type_id"]
            isOneToOne: false
            referencedRelation: "payment_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "layaway_payments_reverses_payment_id_fkey"
            columns: ["reverses_payment_id"]
            isOneToOne: false
            referencedRelation: "layaway_payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "layaway_payments_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "layaway_payments_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      layaway_public_links: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          layaway_id: string
          revoked_at: string | null
          revoked_by: string | null
          tenant_id: string
          token: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          layaway_id: string
          revoked_at?: string | null
          revoked_by?: string | null
          tenant_id: string
          token: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          layaway_id?: string
          revoked_at?: string | null
          revoked_by?: string | null
          tenant_id?: string
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "layaway_public_links_layaway_id_fkey"
            columns: ["layaway_id"]
            isOneToOne: false
            referencedRelation: "layaways"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "layaway_public_links_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "layaway_public_links_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      layaway_terms: {
        Row: {
          cancellation_fee_pct: number
          created_at: string
          created_by: string | null
          deleted_at: string | null
          down_payment_pct: number
          first_payment_days: number
          id: string
          is_active: boolean
          is_default: boolean
          name: string
          position: number
          schedule_kind: string
          tenant_id: string
          term_days: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          cancellation_fee_pct?: number
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          down_payment_pct?: number
          first_payment_days: number
          id?: string
          is_active?: boolean
          is_default?: boolean
          name: string
          position?: number
          schedule_kind: string
          tenant_id: string
          term_days: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          cancellation_fee_pct?: number
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          down_payment_pct?: number
          first_payment_days?: number
          id?: string
          is_active?: boolean
          is_default?: boolean
          name?: string
          position?: number
          schedule_kind?: string
          tenant_id?: string
          term_days?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "layaway_terms_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "layaway_terms_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      layaways: {
        Row: {
          balance_remaining: number
          cancellation_fee_pct: number
          cancelled_at: string | null
          completed_at: string | null
          created_at: string
          created_by: string | null
          customer_id: string
          deleted_at: string | null
          down_payment: number
          final_due_date: string | null
          first_payment_due: string | null
          id: string
          layaway_number: string | null
          notes: string | null
          paid_total: number
          sale_id: string
          schedule_kind: string
          status: Database["public"]["Enums"]["layaway_status"]
          tenant_id: string
          total_due: number
          tracking_number: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          balance_remaining: number
          cancellation_fee_pct?: number
          cancelled_at?: string | null
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          customer_id: string
          deleted_at?: string | null
          down_payment?: number
          final_due_date?: string | null
          first_payment_due?: string | null
          id?: string
          layaway_number?: string | null
          notes?: string | null
          paid_total?: number
          sale_id: string
          schedule_kind: string
          status?: Database["public"]["Enums"]["layaway_status"]
          tenant_id: string
          total_due: number
          tracking_number?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          balance_remaining?: number
          cancellation_fee_pct?: number
          cancelled_at?: string | null
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string
          deleted_at?: string | null
          down_payment?: number
          final_due_date?: string | null
          first_payment_due?: string | null
          id?: string
          layaway_number?: string | null
          notes?: string | null
          paid_total?: number
          sale_id?: string
          schedule_kind?: string
          status?: Database["public"]["Enums"]["layaway_status"]
          tenant_id?: string
          total_due?: number
          tracking_number?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "layaways_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "layaways_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "layaways_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "layaways_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      leadsonline_no_transaction_days: {
        Row: {
          created_at: string
          day: string
          environment: string
          error_code: number | null
          error_response: string | null
          id: string
          ok: boolean
          set_by: string | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          day: string
          environment: string
          error_code?: number | null
          error_response?: string | null
          id?: string
          ok: boolean
          set_by?: string | null
          tenant_id: string
        }
        Update: {
          created_at?: string
          day?: string
          environment?: string
          error_code?: number | null
          error_response?: string | null
          id?: string
          ok?: boolean
          set_by?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "leadsonline_no_transaction_days_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leadsonline_no_transaction_days_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      leadsonline_submissions: {
        Row: {
          compliance_log_id: string
          created_at: string
          environment: string
          error_code: number | null
          error_response: string | null
          id: string
          images_sent: number
          is_void: boolean
          method: string
          ok: boolean
          submitted_by: string | null
          tenant_id: string
          ticket_datetime: string
          ticket_number: string
          ticket_type: string
        }
        ComputedFields: never
        Insert: {
          compliance_log_id: string
          created_at?: string
          environment: string
          error_code?: number | null
          error_response?: string | null
          id?: string
          images_sent?: number
          is_void?: boolean
          method: string
          ok: boolean
          submitted_by?: string | null
          tenant_id: string
          ticket_datetime: string
          ticket_number: string
          ticket_type: string
        }
        Update: {
          compliance_log_id?: string
          created_at?: string
          environment?: string
          error_code?: number | null
          error_response?: string | null
          id?: string
          images_sent?: number
          is_void?: boolean
          method?: string
          ok?: boolean
          submitted_by?: string | null
          tenant_id?: string
          ticket_datetime?: string
          ticket_number?: string
          ticket_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "leadsonline_submissions_compliance_log_id_fkey"
            columns: ["compliance_log_id"]
            isOneToOne: false
            referencedRelation: "compliance_log"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leadsonline_submissions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leadsonline_submissions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      live_text_consents: {
        Row: {
          created_at: string
          created_by: string
          id: string
          online_order_id: string
          phone_digits: string
          source: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          id?: string
          online_order_id: string
          phone_digits: string
          source?: string
          tenant_id: string
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: string
          online_order_id?: string
          phone_digits?: string
          source?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "live_text_consents_online_order_id_fkey"
            columns: ["online_order_id"]
            isOneToOne: false
            referencedRelation: "online_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "live_text_consents_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "live_text_consents_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      loan_collateral_items: {
        Row: {
          category: Database["public"]["Enums"]["inventory_category"]
          coating: Database["public"]["Enums"]["inventory_coating"]
          color: string | null
          created_at: string
          deleted_at: string | null
          description: string
          electronic_brand: string | null
          electronic_model: string | null
          electronic_serial: string | null
          est_value: number
          extra_photo_paths: string[]
          firearm_action_type: string | null
          firearm_barrel_length_inches: number | null
          firearm_caliber: string | null
          firearm_capacity: number | null
          firearm_finish: string | null
          firearm_importer: string | null
          firearm_make: string | null
          firearm_model: string | null
          firearm_number_of_barrels: number | null
          firearm_serial_number: string | null
          firearm_type: string | null
          gemstone_description: string | null
          gemstone_notes: string | null
          general_brand: string | null
          general_model: string | null
          general_serial: string | null
          id: string
          item_size: string | null
          jewelry_brand: string | null
          jewelry_gender: string | null
          jewelry_model: string | null
          jewelry_serial: string | null
          jewelry_size: string | null
          jewelry_style: string | null
          karat: number | null
          legacy_ref: string | null
          loan_id: string
          metal_type: Database["public"]["Enums"]["metal_type"] | null
          pawn_category_slug: string | null
          pawn_subcategory_slug: string | null
          photo_path: string | null
          position: number
          stones: NonNullable<Json>
          tenant_id: string
          tool_brand: string | null
          tool_model: string | null
          tool_serial: string | null
          unique_marks: string | null
          weight_grams: number | null
        }
        ComputedFields: never
        Insert: {
          category?: Database["public"]["Enums"]["inventory_category"]
          coating?: Database["public"]["Enums"]["inventory_coating"]
          color?: string | null
          created_at?: string
          deleted_at?: string | null
          description: string
          electronic_brand?: string | null
          electronic_model?: string | null
          electronic_serial?: string | null
          est_value?: number
          extra_photo_paths?: string[]
          firearm_action_type?: string | null
          firearm_barrel_length_inches?: number | null
          firearm_caliber?: string | null
          firearm_capacity?: number | null
          firearm_finish?: string | null
          firearm_importer?: string | null
          firearm_make?: string | null
          firearm_model?: string | null
          firearm_number_of_barrels?: number | null
          firearm_serial_number?: string | null
          firearm_type?: string | null
          gemstone_description?: string | null
          gemstone_notes?: string | null
          general_brand?: string | null
          general_model?: string | null
          general_serial?: string | null
          id?: string
          item_size?: string | null
          jewelry_brand?: string | null
          jewelry_gender?: string | null
          jewelry_model?: string | null
          jewelry_serial?: string | null
          jewelry_size?: string | null
          jewelry_style?: string | null
          karat?: number | null
          legacy_ref?: string | null
          loan_id: string
          metal_type?: Database["public"]["Enums"]["metal_type"] | null
          pawn_category_slug?: string | null
          pawn_subcategory_slug?: string | null
          photo_path?: string | null
          position?: number
          stones?: NonNullable<Json>
          tenant_id: string
          tool_brand?: string | null
          tool_model?: string | null
          tool_serial?: string | null
          unique_marks?: string | null
          weight_grams?: number | null
        }
        Update: {
          category?: Database["public"]["Enums"]["inventory_category"]
          coating?: Database["public"]["Enums"]["inventory_coating"]
          color?: string | null
          created_at?: string
          deleted_at?: string | null
          description?: string
          electronic_brand?: string | null
          electronic_model?: string | null
          electronic_serial?: string | null
          est_value?: number
          extra_photo_paths?: string[]
          firearm_action_type?: string | null
          firearm_barrel_length_inches?: number | null
          firearm_caliber?: string | null
          firearm_capacity?: number | null
          firearm_finish?: string | null
          firearm_importer?: string | null
          firearm_make?: string | null
          firearm_model?: string | null
          firearm_number_of_barrels?: number | null
          firearm_serial_number?: string | null
          firearm_type?: string | null
          gemstone_description?: string | null
          gemstone_notes?: string | null
          general_brand?: string | null
          general_model?: string | null
          general_serial?: string | null
          id?: string
          item_size?: string | null
          jewelry_brand?: string | null
          jewelry_gender?: string | null
          jewelry_model?: string | null
          jewelry_serial?: string | null
          jewelry_size?: string | null
          jewelry_style?: string | null
          karat?: number | null
          legacy_ref?: string | null
          loan_id?: string
          metal_type?: Database["public"]["Enums"]["metal_type"] | null
          pawn_category_slug?: string | null
          pawn_subcategory_slug?: string | null
          photo_path?: string | null
          position?: number
          stones?: NonNullable<Json>
          tenant_id?: string
          tool_brand?: string | null
          tool_model?: string | null
          tool_serial?: string | null
          unique_marks?: string | null
          weight_grams?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "loan_collateral_items_loan_id_fkey"
            columns: ["loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loan_collateral_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loan_collateral_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      loan_drafts: {
        Row: {
          created_at: string
          created_by: string | null
          customer_id: string
          deleted_at: string | null
          handoff_claimed_at: string | null
          handoff_claimed_by: string | null
          handoff_expires_at: string | null
          handoff_token_hash: string | null
          id: string
          payload: NonNullable<Json>
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          customer_id: string
          deleted_at?: string | null
          handoff_claimed_at?: string | null
          handoff_claimed_by?: string | null
          handoff_expires_at?: string | null
          handoff_token_hash?: string | null
          id?: string
          payload?: NonNullable<Json>
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          customer_id?: string
          deleted_at?: string | null
          handoff_claimed_at?: string | null
          handoff_claimed_by?: string | null
          handoff_expires_at?: string | null
          handoff_token_hash?: string | null
          id?: string
          payload?: NonNullable<Json>
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "loan_drafts_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loan_drafts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loan_drafts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      loan_events: {
        Row: {
          amount: number | null
          event_type: Database["public"]["Enums"]["loan_event_type"]
          fees_paid: number
          id: string
          interest_paid: number
          interest_waived: number
          legacy_ref: string | null
          loan_id: string
          new_due_date: string | null
          notes: string | null
          occurred_at: string
          payment_group_id: string | null
          payment_method: Database["public"]["Enums"]["payment_method"] | null
          performed_by: string | null
          previous_due_date: string | null
          principal_paid: number
          reverses_event_id: string | null
          stripe_session_id: string | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          event_type: Database["public"]["Enums"]["loan_event_type"]
          fees_paid?: number
          id?: string
          interest_paid?: number
          interest_waived?: number
          legacy_ref?: string | null
          loan_id: string
          new_due_date?: string | null
          notes?: string | null
          occurred_at?: string
          payment_group_id?: string | null
          payment_method?: Database["public"]["Enums"]["payment_method"] | null
          performed_by?: string | null
          previous_due_date?: string | null
          principal_paid?: number
          reverses_event_id?: string | null
          stripe_session_id?: string | null
          tenant_id: string
        }
        Update: {
          amount?: number | null
          event_type?: Database["public"]["Enums"]["loan_event_type"]
          fees_paid?: number
          id?: string
          interest_paid?: number
          interest_waived?: number
          legacy_ref?: string | null
          loan_id?: string
          new_due_date?: string | null
          notes?: string | null
          occurred_at?: string
          payment_group_id?: string | null
          payment_method?: Database["public"]["Enums"]["payment_method"] | null
          performed_by?: string | null
          previous_due_date?: string | null
          principal_paid?: number
          reverses_event_id?: string | null
          stripe_session_id?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "loan_events_loan_id_fkey"
            columns: ["loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loan_events_reverses_event_id_fkey"
            columns: ["reverses_event_id"]
            isOneToOne: false
            referencedRelation: "loan_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loan_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loan_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      loan_police_holds: {
        Row: {
          agency: string
          badge_number: string
          case_number: string | null
          collateral_item_id: string | null
          id: string
          loan_id: string
          notes: string | null
          officer_name: string | null
          placed_at: string
          placed_by: string | null
          release_reason: string | null
          released_at: string | null
          released_by: string | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          agency: string
          badge_number: string
          case_number?: string | null
          collateral_item_id?: string | null
          id?: string
          loan_id: string
          notes?: string | null
          officer_name?: string | null
          placed_at?: string
          placed_by?: string | null
          release_reason?: string | null
          released_at?: string | null
          released_by?: string | null
          tenant_id: string
        }
        Update: {
          agency?: string
          badge_number?: string
          case_number?: string | null
          collateral_item_id?: string | null
          id?: string
          loan_id?: string
          notes?: string | null
          officer_name?: string | null
          placed_at?: string
          placed_by?: string | null
          release_reason?: string | null
          released_at?: string | null
          released_by?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "loan_police_holds_collateral_item_id_fkey"
            columns: ["collateral_item_id"]
            isOneToOne: false
            referencedRelation: "loan_collateral_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loan_police_holds_loan_id_fkey"
            columns: ["loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loan_police_holds_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loan_police_holds_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      loan_principal_changes: {
        Row: {
          changed_by: string
          created_at: string
          delta: number | null
          id: string
          loan_id: string
          new_principal: number
          old_principal: number
          reason: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          changed_by: string
          created_at?: string
          delta?: never
          id?: string
          loan_id: string
          new_principal: number
          old_principal: number
          reason: string
          tenant_id: string
        }
        Update: {
          changed_by?: string
          created_at?: string
          delta?: never
          id?: string
          loan_id?: string
          new_principal?: number
          old_principal?: number
          reason?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "loan_principal_changes_loan_id_fkey"
            columns: ["loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loan_principal_changes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loan_principal_changes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      loan_public_links: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          loan_id: string
          revoked_at: string | null
          revoked_by: string | null
          tenant_id: string
          token: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          loan_id: string
          revoked_at?: string | null
          revoked_by?: string | null
          tenant_id: string
          token: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          loan_id?: string
          revoked_at?: string | null
          revoked_by?: string | null
          tenant_id?: string
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "loan_public_links_loan_id_fkey"
            columns: ["loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loan_public_links_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loan_public_links_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      loans: {
        Row: {
          created_at: string
          created_by: string | null
          customer_id: string
          deleted_at: string | null
          due_date: string
          id: string
          interest_rate_monthly: number
          is_printed: boolean
          issue_date: string
          legacy_ref: string | null
          min_monthly_charge: number | null
          notes: string | null
          principal: number
          principal_at_issue: number | null
          printed_at: string | null
          signature_path: string | null
          source_loan_id: string | null
          status: Database["public"]["Enums"]["loan_status"]
          tenant_id: string
          term_days: number
          ticket_number: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          customer_id: string
          deleted_at?: string | null
          due_date: string
          id?: string
          interest_rate_monthly: number
          is_printed?: boolean
          issue_date?: string
          legacy_ref?: string | null
          min_monthly_charge?: number | null
          notes?: string | null
          principal: number
          principal_at_issue?: number | null
          printed_at?: string | null
          signature_path?: string | null
          source_loan_id?: string | null
          status?: Database["public"]["Enums"]["loan_status"]
          tenant_id: string
          term_days: number
          ticket_number?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          customer_id?: string
          deleted_at?: string | null
          due_date?: string
          id?: string
          interest_rate_monthly?: number
          is_printed?: boolean
          issue_date?: string
          legacy_ref?: string | null
          min_monthly_charge?: number | null
          notes?: string | null
          principal?: number
          principal_at_issue?: number | null
          printed_at?: string | null
          signature_path?: string | null
          source_loan_id?: string | null
          status?: Database["public"]["Enums"]["loan_status"]
          tenant_id?: string
          term_days?: number
          ticket_number?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "loans_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loans_source_loan_id_fkey"
            columns: ["source_loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loans_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loans_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      login_events: {
        Row: {
          created_at: string
          ended_at: string | null
          ended_reason: string | null
          id: string
          ip: string | null
          session_id: string
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          ended_at?: string | null
          ended_reason?: string | null
          id?: string
          ip?: string | null
          session_id: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          ended_at?: string | null
          ended_reason?: string | null
          id?: string
          ip?: string | null
          session_id?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      loyalty_events: {
        Row: {
          created_at: string
          customer_id: string
          id: string
          kind: string
          performed_by: string | null
          points_delta: number
          reason: string | null
          source_id: string | null
          source_kind: string | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_id: string
          id?: string
          kind: string
          performed_by?: string | null
          points_delta: number
          reason?: string | null
          source_id?: string | null
          source_kind?: string | null
          tenant_id: string
        }
        Update: {
          created_at?: string
          customer_id?: string
          id?: string
          kind?: string
          performed_by?: string | null
          points_delta?: number
          reason?: string | null
          source_id?: string | null
          source_kind?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "loyalty_events_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loyalty_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loyalty_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      market_data_points: {
        Row: {
          amount: number
          created_at: string
          est_value: number | null
          id: string
          item_category: Database["public"]["Enums"]["inventory_category"]
          item_description: string
          item_embedding: string | null
          karat: string | null
          metal_type: Database["public"]["Enums"]["metal_type"] | null
          source_row_id: string
          source_table: string
          source_tenant_id: string
          state: string | null
          transaction_date: string
          transaction_type: string
          weight_grams: number | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          est_value?: number | null
          id?: string
          item_category: Database["public"]["Enums"]["inventory_category"]
          item_description: string
          item_embedding?: string | null
          karat?: string | null
          metal_type?: Database["public"]["Enums"]["metal_type"] | null
          source_row_id: string
          source_table: string
          source_tenant_id: string
          state?: string | null
          transaction_date: string
          transaction_type: string
          weight_grams?: number | null
        }
        Update: {
          amount?: number
          created_at?: string
          est_value?: number | null
          id?: string
          item_category?: Database["public"]["Enums"]["inventory_category"]
          item_description?: string
          item_embedding?: string | null
          karat?: string | null
          metal_type?: Database["public"]["Enums"]["metal_type"] | null
          source_row_id?: string
          source_table?: string
          source_tenant_id?: string
          state?: string | null
          transaction_date?: string
          transaction_type?: string
          weight_grams?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "market_data_points_source_tenant_id_fkey"
            columns: ["source_tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "market_data_points_source_tenant_id_fkey"
            columns: ["source_tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      message_log: {
        Row: {
          body_rendered: string
          channel: Database["public"]["Enums"]["message_channel"]
          created_at: string
          customer_id: string | null
          delivered_at: string | null
          error_text: string | null
          id: string
          kind: Database["public"]["Enums"]["message_kind"]
          provider_id: string | null
          related_campaign_id: string | null
          related_layaway_id: string | null
          related_loan_id: string | null
          related_online_order_id: string | null
          related_repair_ticket_id: string | null
          sent_at: string | null
          status: Database["public"]["Enums"]["message_status"]
          tenant_id: string
          to_address: string
        }
        ComputedFields: never
        Insert: {
          body_rendered: string
          channel: Database["public"]["Enums"]["message_channel"]
          created_at?: string
          customer_id?: string | null
          delivered_at?: string | null
          error_text?: string | null
          id?: string
          kind: Database["public"]["Enums"]["message_kind"]
          provider_id?: string | null
          related_campaign_id?: string | null
          related_layaway_id?: string | null
          related_loan_id?: string | null
          related_online_order_id?: string | null
          related_repair_ticket_id?: string | null
          sent_at?: string | null
          status?: Database["public"]["Enums"]["message_status"]
          tenant_id: string
          to_address: string
        }
        Update: {
          body_rendered?: string
          channel?: Database["public"]["Enums"]["message_channel"]
          created_at?: string
          customer_id?: string | null
          delivered_at?: string | null
          error_text?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["message_kind"]
          provider_id?: string | null
          related_campaign_id?: string | null
          related_layaway_id?: string | null
          related_loan_id?: string | null
          related_online_order_id?: string | null
          related_repair_ticket_id?: string | null
          sent_at?: string | null
          status?: Database["public"]["Enums"]["message_status"]
          tenant_id?: string
          to_address?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_log_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_log_related_campaign_id_fkey"
            columns: ["related_campaign_id"]
            isOneToOne: false
            referencedRelation: "text_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_log_related_layaway_id_fkey"
            columns: ["related_layaway_id"]
            isOneToOne: false
            referencedRelation: "layaways"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_log_related_loan_id_fkey"
            columns: ["related_loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_log_related_online_order_id_fkey"
            columns: ["related_online_order_id"]
            isOneToOne: false
            referencedRelation: "online_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_log_related_repair_ticket_id_fkey"
            columns: ["related_repair_ticket_id"]
            isOneToOne: false
            referencedRelation: "repair_tickets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_log_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_log_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      message_templates: {
        Row: {
          body: string
          channel: Database["public"]["Enums"]["message_channel"]
          created_at: string
          created_by: string | null
          deleted_at: string | null
          id: string
          is_enabled: boolean
          kind: Database["public"]["Enums"]["message_kind"]
          language: string
          subject: string | null
          tenant_id: string
          updated_at: string
          updated_by: string | null
          whatsapp_content_sid: string | null
        }
        ComputedFields: never
        Insert: {
          body: string
          channel: Database["public"]["Enums"]["message_channel"]
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          is_enabled?: boolean
          kind: Database["public"]["Enums"]["message_kind"]
          language: string
          subject?: string | null
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          whatsapp_content_sid?: string | null
        }
        Update: {
          body?: string
          channel?: Database["public"]["Enums"]["message_channel"]
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          is_enabled?: boolean
          kind?: Database["public"]["Enums"]["message_kind"]
          language?: string
          subject?: string | null
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          whatsapp_content_sid?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "message_templates_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_templates_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      ofac_list_versions: {
        Row: {
          fetched_at: string
          id: string
          individual_count: number
          is_current: boolean
          name_count: number
          published_on: string | null
          source_sha256: string
        }
        ComputedFields: never
        Insert: {
          fetched_at?: string
          id?: string
          individual_count?: number
          is_current?: boolean
          name_count?: number
          published_on?: string | null
          source_sha256: string
        }
        Update: {
          fetched_at?: string
          id?: string
          individual_count?: number
          is_current?: boolean
          name_count?: number
          published_on?: string | null
          source_sha256?: string
        }
        Relationships: []
      }
      ofac_screenings: {
        Row: {
          carried_from: string | null
          context: string
          created_at: string
          created_by: string | null
          customer_id: string
          id: string
          list_fetched_at: string | null
          list_version_id: string | null
          matches: NonNullable<Json>
          result: string
          review_note: string | null
          review_status: string
          reviewed_at: string | null
          reviewed_by: string | null
          screened_dob: string | null
          screened_name: string
          tenant_id: string
          top_score: number
        }
        ComputedFields: never
        Insert: {
          carried_from?: string | null
          context: string
          created_at?: string
          created_by?: string | null
          customer_id: string
          id?: string
          list_fetched_at?: string | null
          list_version_id?: string | null
          matches?: NonNullable<Json>
          result: string
          review_note?: string | null
          review_status: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          screened_dob?: string | null
          screened_name: string
          tenant_id: string
          top_score?: number
        }
        Update: {
          carried_from?: string | null
          context?: string
          created_at?: string
          created_by?: string | null
          customer_id?: string
          id?: string
          list_fetched_at?: string | null
          list_version_id?: string | null
          matches?: NonNullable<Json>
          result?: string
          review_note?: string | null
          review_status?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          screened_dob?: string | null
          screened_name?: string
          tenant_id?: string
          top_score?: number
        }
        Relationships: [
          {
            foreignKeyName: "ofac_screenings_carried_from_fkey"
            columns: ["carried_from"]
            isOneToOne: false
            referencedRelation: "ofac_screenings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ofac_screenings_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ofac_screenings_list_version_id_fkey"
            columns: ["list_version_id"]
            isOneToOne: false
            referencedRelation: "ofac_list_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ofac_screenings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ofac_screenings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      ofac_sdn_names: {
        Row: {
          ent_num: number
          id: number
          is_alias: boolean
          name: string
          name_norm: string
          programs: string | null
          remarks: string | null
          version_id: string
        }
        ComputedFields: never
        Insert: {
          ent_num: number
          id?: never
          is_alias?: boolean
          name: string
          name_norm: string
          programs?: string | null
          remarks?: string | null
          version_id: string
        }
        Update: {
          ent_num?: number
          id?: never
          is_alias?: boolean
          name?: string
          name_norm?: string
          programs?: string | null
          remarks?: string | null
          version_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ofac_sdn_names_version_id_fkey"
            columns: ["version_id"]
            isOneToOne: false
            referencedRelation: "ofac_list_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      online_order_items: {
        Row: {
          created_at: string
          description: string
          id: string
          inventory_item_id: string
          order_id: string
          position: number
          sku: string
          tax_amount: number | null
          tenant_id: string
          unit_price: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description: string
          id?: string
          inventory_item_id: string
          order_id: string
          position?: number
          sku: string
          tax_amount?: number | null
          tenant_id: string
          unit_price: number
        }
        Update: {
          created_at?: string
          description?: string
          id?: string
          inventory_item_id?: string
          order_id?: string
          position?: number
          sku?: string
          tax_amount?: number | null
          tenant_id?: string
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "online_order_items_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "online_order_items_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "public_catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "online_order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "online_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "online_order_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "online_order_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      online_orders: {
        Row: {
          carrier: string | null
          completed_at: string | null
          contact_email: string | null
          contact_name: string | null
          contact_phone: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          expires_at: string
          fulfillment: string | null
          id: string
          language: string
          layaway_id: string | null
          live_handle: string | null
          order_number: string
          paid_at: string | null
          payment_choice: string | null
          picked_up_by_name: string | null
          pickup_id_check: string | null
          pickup_signature_path: string | null
          public_token: string
          ready_at: string | null
          refund_reason: string | null
          released_at: string | null
          sale_id: string | null
          ship_city: string | null
          ship_line1: string | null
          ship_line2: string | null
          ship_postal: string | null
          ship_state: string | null
          shipped_at: string | null
          shipping_amount: number
          signature_required: boolean
          source: string
          staff_notes: string | null
          status: string
          storefront_site_id: string | null
          stripe_account_id: string | null
          stripe_payment_intent_id: string | null
          stripe_session_id: string | null
          subtotal: number
          tax_amount: number
          tax_breakdown: Json | null
          tax_exempt_reason: string | null
          tax_rate: number
          tenant_id: string
          total: number
          tracking_number: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          carrier?: string | null
          completed_at?: string | null
          contact_email?: string | null
          contact_name?: string | null
          contact_phone?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          expires_at: string
          fulfillment?: string | null
          id?: string
          language?: string
          layaway_id?: string | null
          live_handle?: string | null
          order_number: string
          paid_at?: string | null
          payment_choice?: string | null
          picked_up_by_name?: string | null
          pickup_id_check?: string | null
          pickup_signature_path?: string | null
          public_token: string
          ready_at?: string | null
          refund_reason?: string | null
          released_at?: string | null
          sale_id?: string | null
          ship_city?: string | null
          ship_line1?: string | null
          ship_line2?: string | null
          ship_postal?: string | null
          ship_state?: string | null
          shipped_at?: string | null
          shipping_amount?: number
          signature_required?: boolean
          source?: string
          staff_notes?: string | null
          status?: string
          storefront_site_id?: string | null
          stripe_account_id?: string | null
          stripe_payment_intent_id?: string | null
          stripe_session_id?: string | null
          subtotal: number
          tax_amount?: number
          tax_breakdown?: Json | null
          tax_exempt_reason?: string | null
          tax_rate?: number
          tenant_id: string
          total: number
          tracking_number?: string | null
          updated_at?: string
        }
        Update: {
          carrier?: string | null
          completed_at?: string | null
          contact_email?: string | null
          contact_name?: string | null
          contact_phone?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          expires_at?: string
          fulfillment?: string | null
          id?: string
          language?: string
          layaway_id?: string | null
          live_handle?: string | null
          order_number?: string
          paid_at?: string | null
          payment_choice?: string | null
          picked_up_by_name?: string | null
          pickup_id_check?: string | null
          pickup_signature_path?: string | null
          public_token?: string
          ready_at?: string | null
          refund_reason?: string | null
          released_at?: string | null
          sale_id?: string | null
          ship_city?: string | null
          ship_line1?: string | null
          ship_line2?: string | null
          ship_postal?: string | null
          ship_state?: string | null
          shipped_at?: string | null
          shipping_amount?: number
          signature_required?: boolean
          source?: string
          staff_notes?: string | null
          status?: string
          storefront_site_id?: string | null
          stripe_account_id?: string | null
          stripe_payment_intent_id?: string | null
          stripe_session_id?: string | null
          subtotal?: number
          tax_amount?: number
          tax_breakdown?: Json | null
          tax_exempt_reason?: string | null
          tax_rate?: number
          tenant_id?: string
          total?: number
          tracking_number?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "online_orders_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "online_orders_layaway_id_fkey"
            columns: ["layaway_id"]
            isOneToOne: false
            referencedRelation: "layaways"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "online_orders_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "online_orders_storefront_site_id_fkey"
            columns: ["storefront_site_id"]
            isOneToOne: false
            referencedRelation: "storefront_sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "online_orders_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "online_orders_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      pawn_intake_categories: {
        Row: {
          created_at: string
          deleted_at: string | null
          icon: string
          id: string
          is_active: boolean
          label: string
          ncic_code: string | null
          parent_id: string | null
          requires_ffl: boolean
          slug: string
          sort_order: number
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          icon?: string
          id?: string
          is_active?: boolean
          label: string
          ncic_code?: string | null
          parent_id?: string | null
          requires_ffl?: boolean
          slug: string
          sort_order?: number
          tenant_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          icon?: string
          id?: string
          is_active?: boolean
          label?: string
          ncic_code?: string | null
          parent_id?: string | null
          requires_ffl?: boolean
          slug?: string
          sort_order?: number
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pawn_intake_categories_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "pawn_intake_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pawn_intake_categories_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pawn_intake_categories_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_types: {
        Row: {
          ask_reference: boolean
          base: Database["public"]["Enums"]["payment_method"]
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          name: string
          position: number
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ask_reference?: boolean
          base: Database["public"]["Enums"]["payment_method"]
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          name: string
          position?: number
          tenant_id: string
          updated_at?: string
        }
        Update: {
          ask_reference?: boolean
          base?: Database["public"]["Enums"]["payment_method"]
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          name?: string
          position?: number
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_types_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_types_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      phone_calls: {
        Row: {
          analyzed: boolean
          answered_at: string | null
          caller_name: string | null
          created_at: string
          customer_id: string | null
          direction: string
          duration_s: number | null
          ended_at: string | null
          escalated: boolean
          from_number: string | null
          handled_at: string | null
          handled_by: string | null
          id: string
          message_taken: string | null
          phone_key: string | null
          rc_session_id: string | null
          retell_call_id: string | null
          source: string
          started_at: string
          status: string
          summary: string | null
          tenant_id: string
          to_number: string | null
          transcript: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          analyzed?: boolean
          answered_at?: string | null
          caller_name?: string | null
          created_at?: string
          customer_id?: string | null
          direction: string
          duration_s?: number | null
          ended_at?: string | null
          escalated?: boolean
          from_number?: string | null
          handled_at?: string | null
          handled_by?: string | null
          id?: string
          message_taken?: string | null
          phone_key?: string | null
          rc_session_id?: string | null
          retell_call_id?: string | null
          source?: string
          started_at: string
          status: string
          summary?: string | null
          tenant_id: string
          to_number?: string | null
          transcript?: string | null
          updated_at?: string
        }
        Update: {
          analyzed?: boolean
          answered_at?: string | null
          caller_name?: string | null
          created_at?: string
          customer_id?: string | null
          direction?: string
          duration_s?: number | null
          ended_at?: string | null
          escalated?: boolean
          from_number?: string | null
          handled_at?: string | null
          handled_by?: string | null
          id?: string
          message_taken?: string | null
          phone_key?: string | null
          rc_session_id?: string | null
          retell_call_id?: string | null
          source?: string
          started_at?: string
          status?: string
          summary?: string | null
          tenant_id?: string
          to_number?: string | null
          transcript?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "phone_calls_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "phone_calls_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "phone_calls_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_secrets: {
        Row: {
          created_at: string
          kind: string
          updated_at: string
          vault_secret_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          kind: string
          updated_at?: string
          vault_secret_id: string
        }
        Update: {
          created_at?: string
          kind?: string
          updated_at?: string
          vault_secret_id?: string
        }
        Relationships: []
      }
      platform_settings: {
        Row: {
          key: string
          updated_at: string
          updated_by: string | null
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          key: string
          updated_at?: string
          updated_by?: string | null
          value: NonNullable<Json>
        }
        Update: {
          key?: string
          updated_at?: string
          updated_by?: string | null
          value?: NonNullable<Json>
        }
        Relationships: []
      }
      portal_domains: {
        Row: {
          created_at: string
          created_by: string | null
          dns_target: string | null
          host: string
          last_checked_at: string | null
          last_error: string | null
          live_at: string | null
          status: string
          tenant_id: string
          updated_at: string
          verification: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          dns_target?: string | null
          host: string
          last_checked_at?: string | null
          last_error?: string | null
          live_at?: string | null
          status?: string
          tenant_id: string
          updated_at?: string
          verification?: NonNullable<Json>
        }
        Update: {
          created_at?: string
          created_by?: string | null
          dns_target?: string | null
          host?: string
          last_checked_at?: string | null
          last_error?: string | null
          live_at?: string | null
          status?: string
          tenant_id?: string
          updated_at?: string
          verification?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "portal_domains_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portal_domains_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          email: string | null
          full_name: string | null
          id: string
          language: string
          role: string | null
          tenant_id: string | null
          updated_at: string
          username: string | null
          whats_new_seen: string | null
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id: string
          language?: string
          role?: string | null
          tenant_id?: string | null
          updated_at?: string
          username?: string | null
          whats_new_seen?: string | null
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          language?: string
          role?: string | null
          tenant_id?: string | null
          updated_at?: string
          username?: string | null
          whats_new_seen?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      promo_review_invites: {
        Row: {
          created_at: string
          expires_at: string
          locale: string
          tenant_id: string
          url: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          locale: string
          tenant_id: string
          url: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          locale?: string
          tenant_id?: string
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "promo_review_invites_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promo_review_invites_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      quick_sale_buttons: {
        Row: {
          created_at: string
          created_by: string | null
          deleted_at: string | null
          id: string
          inventory_item_id: string | null
          is_active: boolean
          match_category:
            | Database["public"]["Enums"]["inventory_category"]
            | null
          match_description: string | null
          name: string
          position: number
          price: number
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          inventory_item_id?: string | null
          is_active?: boolean
          match_category?:
            | Database["public"]["Enums"]["inventory_category"]
            | null
          match_description?: string | null
          name: string
          position?: number
          price: number
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          inventory_item_id?: string | null
          is_active?: boolean
          match_category?:
            | Database["public"]["Enums"]["inventory_category"]
            | null
          match_description?: string | null
          name?: string
          position?: number
          price?: number
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "quick_sale_buttons_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quick_sale_buttons_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "public_catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quick_sale_buttons_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quick_sale_buttons_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      reader_charges: {
        Row: {
          amount: number
          booked_layaway_payment_id: string | null
          booked_loan_event_id: string | null
          booked_payment_group_id: string | null
          booked_via: string | null
          card_brand: string | null
          card_last4: string | null
          created_at: string
          created_by: string
          customer_id: string | null
          error: string | null
          id: string
          kind: string
          layaway_id: string | null
          loan_id: string | null
          reader_id: string | null
          request: NonNullable<Json>
          status: string
          stripe_payment_intent_id: string
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          booked_layaway_payment_id?: string | null
          booked_loan_event_id?: string | null
          booked_payment_group_id?: string | null
          booked_via?: string | null
          card_brand?: string | null
          card_last4?: string | null
          created_at?: string
          created_by: string
          customer_id?: string | null
          error?: string | null
          id?: string
          kind: string
          layaway_id?: string | null
          loan_id?: string | null
          reader_id?: string | null
          request?: NonNullable<Json>
          status?: string
          stripe_payment_intent_id: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          amount?: number
          booked_layaway_payment_id?: string | null
          booked_loan_event_id?: string | null
          booked_payment_group_id?: string | null
          booked_via?: string | null
          card_brand?: string | null
          card_last4?: string | null
          created_at?: string
          created_by?: string
          customer_id?: string | null
          error?: string | null
          id?: string
          kind?: string
          layaway_id?: string | null
          loan_id?: string | null
          reader_id?: string | null
          request?: NonNullable<Json>
          status?: string
          stripe_payment_intent_id?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reader_charges_booked_layaway_payment_id_fkey"
            columns: ["booked_layaway_payment_id"]
            isOneToOne: false
            referencedRelation: "layaway_payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reader_charges_booked_loan_event_id_fkey"
            columns: ["booked_loan_event_id"]
            isOneToOne: false
            referencedRelation: "loan_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reader_charges_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reader_charges_layaway_id_fkey"
            columns: ["layaway_id"]
            isOneToOne: false
            referencedRelation: "layaways"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reader_charges_loan_id_fkey"
            columns: ["loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reader_charges_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reader_charges_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      record_notes: {
        Row: {
          body: string
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          id: string
          record_id: string
          record_kind: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          record_id: string
          record_kind: string
          tenant_id: string
        }
        Update: {
          body?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          record_id?: string
          record_kind?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "record_notes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "record_notes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      register_sessions: {
        Row: {
          card_batch_total: number | null
          cash_to_bank: number | null
          cash_variance: number | null
          closed_at: string | null
          closed_by: string | null
          closing_cash_counted: number | null
          closing_float: number | null
          closure_number: number | null
          created_at: string
          deleted_at: string | null
          denominations: Json | null
          expected_cash: number | null
          id: string
          notes: string | null
          opened_at: string
          opened_by: string | null
          opening_cash: number
          register_id: string
          status: Database["public"]["Enums"]["register_session_status"]
          tenant_id: string
          tenders: Json | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          card_batch_total?: number | null
          cash_to_bank?: number | null
          cash_variance?: number | null
          closed_at?: string | null
          closed_by?: string | null
          closing_cash_counted?: number | null
          closing_float?: number | null
          closure_number?: number | null
          created_at?: string
          deleted_at?: string | null
          denominations?: Json | null
          expected_cash?: number | null
          id?: string
          notes?: string | null
          opened_at?: string
          opened_by?: string | null
          opening_cash?: number
          register_id: string
          status?: Database["public"]["Enums"]["register_session_status"]
          tenant_id: string
          tenders?: Json | null
          updated_at?: string
        }
        Update: {
          card_batch_total?: number | null
          cash_to_bank?: number | null
          cash_variance?: number | null
          closed_at?: string | null
          closed_by?: string | null
          closing_cash_counted?: number | null
          closing_float?: number | null
          closure_number?: number | null
          created_at?: string
          deleted_at?: string | null
          denominations?: Json | null
          expected_cash?: number | null
          id?: string
          notes?: string | null
          opened_at?: string
          opened_by?: string | null
          opening_cash?: number
          register_id?: string
          status?: Database["public"]["Enums"]["register_session_status"]
          tenant_id?: string
          tenders?: Json | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "register_sessions_register_id_fkey"
            columns: ["register_id"]
            isOneToOne: false
            referencedRelation: "registers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "register_sessions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "register_sessions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      registers: {
        Row: {
          cash_sources: string[]
          created_at: string
          created_by: string | null
          deleted_at: string | null
          id: string
          is_active: boolean
          name: string
          sort_order: number
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          cash_sources?: string[]
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          is_active?: boolean
          name: string
          sort_order?: number
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          cash_sources?: string[]
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          is_active?: boolean
          name?: string
          sort_order?: number
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "registers_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "registers_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      repair_drafts: {
        Row: {
          created_at: string
          created_by: string | null
          customer_id: string | null
          deleted_at: string | null
          handoff_claimed_at: string | null
          handoff_claimed_by: string | null
          handoff_expires_at: string | null
          handoff_token_hash: string | null
          id: string
          payload: NonNullable<Json>
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          deleted_at?: string | null
          handoff_claimed_at?: string | null
          handoff_claimed_by?: string | null
          handoff_expires_at?: string | null
          handoff_token_hash?: string | null
          id?: string
          payload?: NonNullable<Json>
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          deleted_at?: string | null
          handoff_claimed_at?: string | null
          handoff_claimed_by?: string | null
          handoff_expires_at?: string | null
          handoff_token_hash?: string | null
          id?: string
          payload?: NonNullable<Json>
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "repair_drafts_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_drafts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_drafts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      repair_material_discrepancies: {
        Row: {
          cost_per_gram: number
          grams: number
          id: string
          material_id: string
          notes: string | null
          opened_at: string
          opened_by: string | null
          resolution_notes: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: string
          technician_id: string
          tenant_id: string
          total_cost: number
        }
        ComputedFields: never
        Insert: {
          cost_per_gram: number
          grams: number
          id?: string
          material_id: string
          notes?: string | null
          opened_at?: string
          opened_by?: string | null
          resolution_notes?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          technician_id: string
          tenant_id: string
          total_cost: number
        }
        Update: {
          cost_per_gram?: number
          grams?: number
          id?: string
          material_id?: string
          notes?: string | null
          opened_at?: string
          opened_by?: string | null
          resolution_notes?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          technician_id?: string
          tenant_id?: string
          total_cost?: number
        }
        Relationships: [
          {
            foreignKeyName: "repair_material_discrepancies_material_id_fkey"
            columns: ["material_id"]
            isOneToOne: false
            referencedRelation: "repair_materials"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_material_discrepancies_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_material_discrepancies_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      repair_material_events: {
        Row: {
          avg_cost_after: number
          balance_after: number
          balance_before: number
          cost_delta: number
          cost_per_gram: number
          created_at: string
          discrepancy_id: string | null
          grams_delta: number
          id: string
          kind: string
          material_id: string
          notes: string | null
          performed_by: string | null
          technician_id: string
          tenant_id: string
          ticket_id: string | null
          use_id: string | null
        }
        ComputedFields: never
        Insert: {
          avg_cost_after: number
          balance_after: number
          balance_before: number
          cost_delta: number
          cost_per_gram: number
          created_at?: string
          discrepancy_id?: string | null
          grams_delta: number
          id?: string
          kind: string
          material_id: string
          notes?: string | null
          performed_by?: string | null
          technician_id: string
          tenant_id: string
          ticket_id?: string | null
          use_id?: string | null
        }
        Update: {
          avg_cost_after?: number
          balance_after?: number
          balance_before?: number
          cost_delta?: number
          cost_per_gram?: number
          created_at?: string
          discrepancy_id?: string | null
          grams_delta?: number
          id?: string
          kind?: string
          material_id?: string
          notes?: string | null
          performed_by?: string | null
          technician_id?: string
          tenant_id?: string
          ticket_id?: string | null
          use_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "repair_material_events_discrepancy_id_fkey"
            columns: ["discrepancy_id"]
            isOneToOne: false
            referencedRelation: "repair_material_discrepancies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_material_events_material_id_fkey"
            columns: ["material_id"]
            isOneToOne: false
            referencedRelation: "repair_materials"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_material_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_material_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_material_events_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "repair_tickets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_material_events_use_id_fkey"
            columns: ["use_id"]
            isOneToOne: false
            referencedRelation: "repair_material_uses"
            referencedColumns: ["id"]
          },
        ]
      }
      repair_material_holdings: {
        Row: {
          avg_cost_per_gram: number
          grams: number
          material_id: string
          technician_id: string
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avg_cost_per_gram?: number
          grams?: number
          material_id: string
          technician_id: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          avg_cost_per_gram?: number
          grams?: number
          material_id?: string
          technician_id?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "repair_material_holdings_material_id_fkey"
            columns: ["material_id"]
            isOneToOne: false
            referencedRelation: "repair_materials"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_material_holdings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_material_holdings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      repair_material_uses: {
        Row: {
          closed_at: string | null
          closed_by: string | null
          cost_per_gram: number | null
          deleted_at: string | null
          deleted_by: string | null
          end_grams: number | null
          id: string
          material_id: string
          opened_at: string
          opened_by: string | null
          start_grams: number | null
          technician_id: string
          tenant_id: string
          ticket_id: string
          total_cost: number | null
          used_grams: number | null
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          closed_by?: string | null
          cost_per_gram?: number | null
          deleted_at?: string | null
          deleted_by?: string | null
          end_grams?: number | null
          id?: string
          material_id: string
          opened_at?: string
          opened_by?: string | null
          start_grams?: number | null
          technician_id: string
          tenant_id: string
          ticket_id: string
          total_cost?: number | null
          used_grams?: number | null
        }
        Update: {
          closed_at?: string | null
          closed_by?: string | null
          cost_per_gram?: number | null
          deleted_at?: string | null
          deleted_by?: string | null
          end_grams?: number | null
          id?: string
          material_id?: string
          opened_at?: string
          opened_by?: string | null
          start_grams?: number | null
          technician_id?: string
          tenant_id?: string
          ticket_id?: string
          total_cost?: number | null
          used_grams?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "repair_material_uses_material_id_fkey"
            columns: ["material_id"]
            isOneToOne: false
            referencedRelation: "repair_materials"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_material_uses_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_material_uses_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_material_uses_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "repair_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      repair_materials: {
        Row: {
          created_at: string
          created_by: string | null
          deleted_at: string | null
          id: string
          is_active: boolean
          last_cost_per_gram: number | null
          name: string
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          is_active?: boolean
          last_cost_per_gram?: number | null
          name: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          is_active?: boolean
          last_cost_per_gram?: number | null
          name?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "repair_materials_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_materials_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      repair_partner_charge_payments: {
        Row: {
          amount: number
          charge_id: string
          created_at: string
          created_by: string | null
          id: string
          method: string
          paid_on: string
          reference: string | null
          tenant_id: string
          void_reason: string | null
          voids_payment_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          charge_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          method: string
          paid_on: string
          reference?: string | null
          tenant_id: string
          void_reason?: string | null
          voids_payment_id?: string | null
        }
        Update: {
          amount?: number
          charge_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          method?: string
          paid_on?: string
          reference?: string | null
          tenant_id?: string
          void_reason?: string | null
          voids_payment_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "repair_partner_charge_payments_charge_id_fkey"
            columns: ["charge_id"]
            isOneToOne: false
            referencedRelation: "repair_partner_charges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_partner_charge_payments_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_partner_charge_payments_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_partner_charge_payments_voids_payment_id_fkey"
            columns: ["voids_payment_id"]
            isOneToOne: false
            referencedRelation: "repair_partner_charge_payments"
            referencedColumns: ["id"]
          },
        ]
      }
      repair_partner_charges: {
        Row: {
          amount: number
          charge_number: string
          charged_on: string
          created_at: string
          created_by: string | null
          customer_id: string
          due_on: string
          id: string
          paid_total: number
          partnership_id: string | null
          sendout_id: string
          store_tenant_id: string
          tenant_id: string
          ticket_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          charge_number: string
          charged_on: string
          created_at?: string
          created_by?: string | null
          customer_id: string
          due_on: string
          id?: string
          paid_total?: number
          partnership_id?: string | null
          sendout_id: string
          store_tenant_id: string
          tenant_id: string
          ticket_id: string
        }
        Update: {
          amount?: number
          charge_number?: string
          charged_on?: string
          created_at?: string
          created_by?: string | null
          customer_id?: string
          due_on?: string
          id?: string
          paid_total?: number
          partnership_id?: string | null
          sendout_id?: string
          store_tenant_id?: string
          tenant_id?: string
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "repair_partner_charges_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_partner_charges_partnership_id_fkey"
            columns: ["partnership_id"]
            isOneToOne: false
            referencedRelation: "repair_partnerships"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_partner_charges_sendout_id_fkey"
            columns: ["sendout_id"]
            isOneToOne: false
            referencedRelation: "repair_sendouts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_partner_charges_store_tenant_id_fkey"
            columns: ["store_tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_partner_charges_store_tenant_id_fkey"
            columns: ["store_tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_partner_charges_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_partner_charges_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_partner_charges_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "repair_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      repair_partnerships: {
        Row: {
          created_at: string
          created_by: string | null
          end_reason: string | null
          ended_at: string | null
          ended_by: string | null
          id: string
          paused_at: string | null
          paused_by: string | null
          store_tenant_id: string
          store_vendor_id: string
          workshop_customer_id: string
          workshop_tenant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          end_reason?: string | null
          ended_at?: string | null
          ended_by?: string | null
          id?: string
          paused_at?: string | null
          paused_by?: string | null
          store_tenant_id: string
          store_vendor_id: string
          workshop_customer_id: string
          workshop_tenant_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          end_reason?: string | null
          ended_at?: string | null
          ended_by?: string | null
          id?: string
          paused_at?: string | null
          paused_by?: string | null
          store_tenant_id?: string
          store_vendor_id?: string
          workshop_customer_id?: string
          workshop_tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "repair_partnerships_store_tenant_id_fkey"
            columns: ["store_tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_partnerships_store_tenant_id_fkey"
            columns: ["store_tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_partnerships_store_vendor_id_fkey"
            columns: ["store_vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_partnerships_workshop_customer_id_fkey"
            columns: ["workshop_customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_partnerships_workshop_tenant_id_fkey"
            columns: ["workshop_tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_partnerships_workshop_tenant_id_fkey"
            columns: ["workshop_tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      repair_sendout_bags: {
        Row: {
          bag_number: string
          created_at: string
          created_by: string | null
          id: string
          notes: string | null
          tenant_id: string
          vendor_id: string
        }
        ComputedFields: never
        Insert: {
          bag_number: string
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          tenant_id: string
          vendor_id: string
        }
        Update: {
          bag_number?: string
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          tenant_id?: string
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "repair_sendout_bags_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_sendout_bags_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_sendout_bags_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      repair_sendout_items: {
        Row: {
          id: string
          line_item_id: string
          sendout_id: string
          tenant_id: string
          weight_back: number | null
          weight_out: number
        }
        ComputedFields: never
        Insert: {
          id?: string
          line_item_id: string
          sendout_id: string
          tenant_id: string
          weight_back?: number | null
          weight_out: number
        }
        Update: {
          id?: string
          line_item_id?: string
          sendout_id?: string
          tenant_id?: string
          weight_back?: number | null
          weight_out?: number
        }
        Relationships: [
          {
            foreignKeyName: "repair_sendout_items_line_item_id_fkey"
            columns: ["line_item_id"]
            isOneToOne: false
            referencedRelation: "repair_ticket_line_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_sendout_items_sendout_id_fkey"
            columns: ["sendout_id"]
            isOneToOne: false
            referencedRelation: "repair_sendouts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_sendout_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_sendout_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      repair_sendouts: {
        Row: {
          bag_id: string | null
          bill_id: string | null
          declared_value: number | null
          end_note: string | null
          ended_at: string | null
          ended_by: string | null
          expected_back: string | null
          final_cost: number | null
          id: string
          partner_price: number | null
          partner_quote: number | null
          partner_status: string | null
          partner_ticket_id: string | null
          partner_updated_at: string | null
          previous_id: string | null
          quote: number | null
          sendout_number: string
          sent_at: string
          sent_by: string | null
          status: string
          tenant_id: string
          ticket_id: string
          vendor_id: string
          work_requested: string | null
        }
        ComputedFields: never
        Insert: {
          bag_id?: string | null
          bill_id?: string | null
          declared_value?: number | null
          end_note?: string | null
          ended_at?: string | null
          ended_by?: string | null
          expected_back?: string | null
          final_cost?: number | null
          id?: string
          partner_price?: number | null
          partner_quote?: number | null
          partner_status?: string | null
          partner_ticket_id?: string | null
          partner_updated_at?: string | null
          previous_id?: string | null
          quote?: number | null
          sendout_number: string
          sent_at?: string
          sent_by?: string | null
          status?: string
          tenant_id: string
          ticket_id: string
          vendor_id: string
          work_requested?: string | null
        }
        Update: {
          bag_id?: string | null
          bill_id?: string | null
          declared_value?: number | null
          end_note?: string | null
          ended_at?: string | null
          ended_by?: string | null
          expected_back?: string | null
          final_cost?: number | null
          id?: string
          partner_price?: number | null
          partner_quote?: number | null
          partner_status?: string | null
          partner_ticket_id?: string | null
          partner_updated_at?: string | null
          previous_id?: string | null
          quote?: number | null
          sendout_number?: string
          sent_at?: string
          sent_by?: string | null
          status?: string
          tenant_id?: string
          ticket_id?: string
          vendor_id?: string
          work_requested?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "repair_sendouts_bag_id_fkey"
            columns: ["bag_id"]
            isOneToOne: false
            referencedRelation: "repair_sendout_bags"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_sendouts_bill_id_fkey"
            columns: ["bill_id"]
            isOneToOne: false
            referencedRelation: "inventory_receipts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_sendouts_partner_ticket_id_fkey"
            columns: ["partner_ticket_id"]
            isOneToOne: false
            referencedRelation: "repair_tickets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_sendouts_previous_id_fkey"
            columns: ["previous_id"]
            isOneToOne: false
            referencedRelation: "repair_sendouts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_sendouts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_sendouts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_sendouts_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "repair_tickets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_sendouts_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      repair_stages: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          maps_to_statuses: Database["public"]["Enums"]["repair_status"][]
          name_en: string
          name_es: string
          percent: number
          service_type: Database["public"]["Enums"]["service_type"]
          sort_order: number
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          maps_to_statuses?: Database["public"]["Enums"]["repair_status"][]
          name_en: string
          name_es: string
          percent: number
          service_type: Database["public"]["Enums"]["service_type"]
          sort_order: number
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          maps_to_statuses?: Database["public"]["Enums"]["repair_status"][]
          name_en?: string
          name_es?: string
          percent?: number
          service_type?: Database["public"]["Enums"]["service_type"]
          sort_order?: number
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "repair_stages_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_stages_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      repair_ticket_events: {
        Row: {
          amount: number | null
          event_type: Database["public"]["Enums"]["repair_event_type"]
          id: string
          new_status: Database["public"]["Enums"]["repair_status"] | null
          notes: string | null
          occurred_at: string
          payment_method: Database["public"]["Enums"]["payment_method"] | null
          payment_reference: string | null
          payment_type_id: string | null
          performed_by: string | null
          tenant_id: string
          ticket_id: string
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          event_type: Database["public"]["Enums"]["repair_event_type"]
          id?: string
          new_status?: Database["public"]["Enums"]["repair_status"] | null
          notes?: string | null
          occurred_at?: string
          payment_method?: Database["public"]["Enums"]["payment_method"] | null
          payment_reference?: string | null
          payment_type_id?: string | null
          performed_by?: string | null
          tenant_id: string
          ticket_id: string
        }
        Update: {
          amount?: number | null
          event_type?: Database["public"]["Enums"]["repair_event_type"]
          id?: string
          new_status?: Database["public"]["Enums"]["repair_status"] | null
          notes?: string | null
          occurred_at?: string
          payment_method?: Database["public"]["Enums"]["payment_method"] | null
          payment_reference?: string | null
          payment_type_id?: string | null
          performed_by?: string | null
          tenant_id?: string
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "repair_ticket_events_payment_type_id_fkey"
            columns: ["payment_type_id"]
            isOneToOne: false
            referencedRelation: "payment_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_ticket_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_ticket_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_ticket_events_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "repair_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      repair_ticket_items: {
        Row: {
          created_at: string
          deleted_at: string | null
          description: string
          id: string
          inventory_item_id: string | null
          notes: string | null
          quantity: number
          tenant_id: string
          ticket_id: string
          total_cost: number
          unit_cost: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          description: string
          id?: string
          inventory_item_id?: string | null
          notes?: string | null
          quantity?: number
          tenant_id: string
          ticket_id: string
          total_cost?: number
          unit_cost?: number
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          description?: string
          id?: string
          inventory_item_id?: string | null
          notes?: string | null
          quantity?: number
          tenant_id?: string
          ticket_id?: string
          total_cost?: number
          unit_cost?: number
        }
        Relationships: [
          {
            foreignKeyName: "repair_ticket_items_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_ticket_items_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "public_catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_ticket_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_ticket_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_ticket_items_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "repair_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      repair_ticket_line_items: {
        Row: {
          created_at: string
          deleted_at: string | null
          dimension: string | null
          final_weighed_at: string | null
          final_weighed_by: string | null
          final_weight_grams: number | null
          id: string
          item_type: string
          karat: string | null
          line_index: number
          price: number | null
          received_at: string | null
          received_by: string | null
          received_karat: string | null
          received_weight_grams: number | null
          service_type: Database["public"]["Enums"]["service_type"]
          tenant_id: string
          ticket_id: string
          title: string
          weight_grams: number | null
          work_needed: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          dimension?: string | null
          final_weighed_at?: string | null
          final_weighed_by?: string | null
          final_weight_grams?: number | null
          id?: string
          item_type: string
          karat?: string | null
          line_index: number
          price?: number | null
          received_at?: string | null
          received_by?: string | null
          received_karat?: string | null
          received_weight_grams?: number | null
          service_type: Database["public"]["Enums"]["service_type"]
          tenant_id: string
          ticket_id: string
          title: string
          weight_grams?: number | null
          work_needed?: string | null
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          dimension?: string | null
          final_weighed_at?: string | null
          final_weighed_by?: string | null
          final_weight_grams?: number | null
          id?: string
          item_type?: string
          karat?: string | null
          line_index?: number
          price?: number | null
          received_at?: string | null
          received_by?: string | null
          received_karat?: string | null
          received_weight_grams?: number | null
          service_type?: Database["public"]["Enums"]["service_type"]
          tenant_id?: string
          ticket_id?: string
          title?: string
          weight_grams?: number | null
          work_needed?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "repair_ticket_line_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_ticket_line_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_ticket_line_items_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "repair_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      repair_ticket_photos: {
        Row: {
          caption: string | null
          created_at: string
          deleted_at: string | null
          id: string
          kind: Database["public"]["Enums"]["repair_photo_kind"]
          line_item_id: string | null
          position: number
          sendout_id: string | null
          storage_path: string
          tenant_id: string
          ticket_id: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          caption?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          kind: Database["public"]["Enums"]["repair_photo_kind"]
          line_item_id?: string | null
          position?: number
          sendout_id?: string | null
          storage_path: string
          tenant_id: string
          ticket_id: string
          uploaded_by?: string | null
        }
        Update: {
          caption?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["repair_photo_kind"]
          line_item_id?: string | null
          position?: number
          sendout_id?: string | null
          storage_path?: string
          tenant_id?: string
          ticket_id?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "repair_ticket_photos_line_item_id_fkey"
            columns: ["line_item_id"]
            isOneToOne: false
            referencedRelation: "repair_ticket_line_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_ticket_photos_sendout_id_fkey"
            columns: ["sendout_id"]
            isOneToOne: false
            referencedRelation: "repair_sendouts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_ticket_photos_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_ticket_photos_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_ticket_photos_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "repair_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      repair_ticket_stones: {
        Row: {
          clarity: string | null
          color: string | null
          created_at: string
          deleted_at: string | null
          id: string
          mounting_position: string | null
          mounting_type: string | null
          notes: string | null
          shape: string | null
          shop_inventory_item_id: string | null
          size_mm: number | null
          source: string
          stone_index: number
          stone_type: string
          tenant_id: string
          ticket_id: string
          weight_carats: number | null
        }
        ComputedFields: never
        Insert: {
          clarity?: string | null
          color?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          mounting_position?: string | null
          mounting_type?: string | null
          notes?: string | null
          shape?: string | null
          shop_inventory_item_id?: string | null
          size_mm?: number | null
          source: string
          stone_index: number
          stone_type: string
          tenant_id: string
          ticket_id: string
          weight_carats?: number | null
        }
        Update: {
          clarity?: string | null
          color?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          mounting_position?: string | null
          mounting_type?: string | null
          notes?: string | null
          shape?: string | null
          shop_inventory_item_id?: string | null
          size_mm?: number | null
          source?: string
          stone_index?: number
          stone_type?: string
          tenant_id?: string
          ticket_id?: string
          weight_carats?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "repair_ticket_stones_shop_inventory_item_id_fkey"
            columns: ["shop_inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_ticket_stones_shop_inventory_item_id_fkey"
            columns: ["shop_inventory_item_id"]
            isOneToOne: false
            referencedRelation: "public_catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_ticket_stones_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_ticket_stones_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_ticket_stones_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "repair_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      repair_tickets: {
        Row: {
          assigned_at: string | null
          assigned_to: string | null
          balance_due: number | null
          claimed_at: string | null
          completed_at: string | null
          created_at: string
          created_by: string | null
          customer_id: string
          deleted_at: string | null
          deposit_amount: number
          deposit_collected_at: string | null
          description: string | null
          id: string
          is_locked: boolean
          item_description: string
          notes_internal: string | null
          paid_amount: number
          partner_sendout_id: string | null
          picked_up_at: string | null
          pickup_by_name: string | null
          pickup_id_check: string | null
          pickup_signature_path: string | null
          promised_date: string | null
          public_stage_id: string | null
          public_stage_updated_at: string | null
          public_token: string | null
          public_token_created_at: string | null
          quote_amount: number | null
          quote_approved_at: string | null
          quote_set_at: string | null
          service_type: Database["public"]["Enums"]["service_type"]
          source_inventory_item_id: string | null
          status: Database["public"]["Enums"]["repair_status"]
          tenant_id: string
          ticket_number: string | null
          title: string
          tracking_number: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          assigned_at?: string | null
          assigned_to?: string | null
          balance_due?: number | null
          claimed_at?: string | null
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          customer_id: string
          deleted_at?: string | null
          deposit_amount?: number
          deposit_collected_at?: string | null
          description?: string | null
          id?: string
          is_locked?: boolean
          item_description: string
          notes_internal?: string | null
          paid_amount?: number
          partner_sendout_id?: string | null
          picked_up_at?: string | null
          pickup_by_name?: string | null
          pickup_id_check?: string | null
          pickup_signature_path?: string | null
          promised_date?: string | null
          public_stage_id?: string | null
          public_stage_updated_at?: string | null
          public_token?: string | null
          public_token_created_at?: string | null
          quote_amount?: number | null
          quote_approved_at?: string | null
          quote_set_at?: string | null
          service_type: Database["public"]["Enums"]["service_type"]
          source_inventory_item_id?: string | null
          status?: Database["public"]["Enums"]["repair_status"]
          tenant_id: string
          ticket_number?: string | null
          title: string
          tracking_number?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          assigned_at?: string | null
          assigned_to?: string | null
          balance_due?: number | null
          claimed_at?: string | null
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string
          deleted_at?: string | null
          deposit_amount?: number
          deposit_collected_at?: string | null
          description?: string | null
          id?: string
          is_locked?: boolean
          item_description?: string
          notes_internal?: string | null
          paid_amount?: number
          partner_sendout_id?: string | null
          picked_up_at?: string | null
          pickup_by_name?: string | null
          pickup_id_check?: string | null
          pickup_signature_path?: string | null
          promised_date?: string | null
          public_stage_id?: string | null
          public_stage_updated_at?: string | null
          public_token?: string | null
          public_token_created_at?: string | null
          quote_amount?: number | null
          quote_approved_at?: string | null
          quote_set_at?: string | null
          service_type?: Database["public"]["Enums"]["service_type"]
          source_inventory_item_id?: string | null
          status?: Database["public"]["Enums"]["repair_status"]
          tenant_id?: string
          ticket_number?: string | null
          title?: string
          tracking_number?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "repair_tickets_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_tickets_partner_sendout_id_fkey"
            columns: ["partner_sendout_id"]
            isOneToOne: false
            referencedRelation: "repair_sendouts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_tickets_public_stage_id_fkey"
            columns: ["public_stage_id"]
            isOneToOne: false
            referencedRelation: "repair_stages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_tickets_source_inventory_item_id_fkey"
            columns: ["source_inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_tickets_source_inventory_item_id_fkey"
            columns: ["source_inventory_item_id"]
            isOneToOne: false
            referencedRelation: "public_catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_tickets_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_tickets_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      repair_time_logs: {
        Row: {
          created_at: string
          id: string
          notes: string | null
          started_at: string
          stopped_at: string | null
          technician_id: string
          tenant_id: string
          ticket_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          notes?: string | null
          started_at: string
          stopped_at?: string | null
          technician_id: string
          tenant_id: string
          ticket_id: string
        }
        Update: {
          created_at?: string
          id?: string
          notes?: string | null
          started_at?: string
          stopped_at?: string | null
          technician_id?: string
          tenant_id?: string
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "repair_time_logs_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_time_logs_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_time_logs_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "repair_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      return_card_refunds: {
        Row: {
          amount: number
          canceled_at: string | null
          canceled_by: string | null
          created_at: string
          created_by: string | null
          error: string | null
          id: string
          refunded: number
          return_id: string
          sale_id: string
          send_after: string | null
          sent_at: string | null
          status: string
          stripe_refund_ids: string[]
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          canceled_at?: string | null
          canceled_by?: string | null
          created_at?: string
          created_by?: string | null
          error?: string | null
          id?: string
          refunded?: number
          return_id: string
          sale_id: string
          send_after?: string | null
          sent_at?: string | null
          status?: string
          stripe_refund_ids?: string[]
          tenant_id: string
        }
        Update: {
          amount?: number
          canceled_at?: string | null
          canceled_by?: string | null
          created_at?: string
          created_by?: string | null
          error?: string | null
          id?: string
          refunded?: number
          return_id?: string
          sale_id?: string
          send_after?: string | null
          sent_at?: string | null
          status?: string
          stripe_refund_ids?: string[]
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "return_card_refunds_return_id_fkey"
            columns: ["return_id"]
            isOneToOne: true
            referencedRelation: "returns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "return_card_refunds_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "return_card_refunds_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "return_card_refunds_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      return_items: {
        Row: {
          created_at: string
          deleted_at: string | null
          id: string
          line_total: number
          quantity: number
          restock: boolean
          return_id: string
          sale_item_id: string
          tenant_id: string
          unit_price: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          id?: string
          line_total: number
          quantity: number
          restock?: boolean
          return_id: string
          sale_item_id: string
          tenant_id: string
          unit_price: number
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          id?: string
          line_total?: number
          quantity?: number
          restock?: boolean
          return_id?: string
          sale_item_id?: string
          tenant_id?: string
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "return_items_return_id_fkey"
            columns: ["return_id"]
            isOneToOne: false
            referencedRelation: "returns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "return_items_sale_item_id_fkey"
            columns: ["sale_item_id"]
            isOneToOne: false
            referencedRelation: "sale_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "return_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "return_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      returns: {
        Row: {
          created_at: string
          created_by: string | null
          deleted_at: string | null
          id: string
          performed_by: string | null
          reason: string | null
          refund_method: Database["public"]["Enums"]["payment_method"]
          refunded_at: string | null
          refunded_total: number
          refunds: NonNullable<Json>
          repaid: NonNullable<Json>
          return_number: string | null
          sale_id: string
          status: Database["public"]["Enums"]["return_status"]
          subtotal: number
          tax_amount: number
          tenant_id: string
          total: number
          updated_at: string
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          performed_by?: string | null
          reason?: string | null
          refund_method?: Database["public"]["Enums"]["payment_method"]
          refunded_at?: string | null
          refunded_total?: number
          refunds: NonNullable<Json>
          repaid?: NonNullable<Json>
          return_number?: string | null
          sale_id: string
          status?: Database["public"]["Enums"]["return_status"]
          subtotal?: number
          tax_amount?: number
          tenant_id: string
          total?: number
          updated_at?: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          performed_by?: string | null
          reason?: string | null
          refund_method?: Database["public"]["Enums"]["payment_method"]
          refunded_at?: string | null
          refunded_total?: number
          refunds?: NonNullable<Json>
          repaid?: NonNullable<Json>
          return_number?: string | null
          sale_id?: string
          status?: Database["public"]["Enums"]["return_status"]
          subtotal?: number
          tax_amount?: number
          tenant_id?: string
          total?: number
          updated_at?: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "returns_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "returns_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "returns_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      rfid_tags: {
        Row: {
          collateral_item_id: string | null
          created_at: string
          epc: string
          id: string
          inventory_item_id: string | null
          linked_at: string
          linked_by: string | null
          origin: string
          retire_reason: string | null
          retired_at: string | null
          retired_by: string | null
          status: string
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          collateral_item_id?: string | null
          created_at?: string
          epc: string
          id?: string
          inventory_item_id?: string | null
          linked_at?: string
          linked_by?: string | null
          origin?: string
          retire_reason?: string | null
          retired_at?: string | null
          retired_by?: string | null
          status?: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          collateral_item_id?: string | null
          created_at?: string
          epc?: string
          id?: string
          inventory_item_id?: string | null
          linked_at?: string
          linked_by?: string | null
          origin?: string
          retire_reason?: string | null
          retired_at?: string | null
          retired_by?: string | null
          status?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rfid_tags_collateral_item_id_fkey"
            columns: ["collateral_item_id"]
            isOneToOne: false
            referencedRelation: "loan_collateral_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rfid_tags_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rfid_tags_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "public_catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rfid_tags_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rfid_tags_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      sale_items: {
        Row: {
          created_at: string
          deleted_at: string | null
          description: string
          id: string
          inventory_item_id: string | null
          line_discount: number
          line_total: number
          metal_type: Database["public"]["Enums"]["metal_type"] | null
          position: number
          purity: Database["public"]["Enums"]["metal_purity"] | null
          quantity: number
          rate_multiplier: number | null
          returned_qty: number
          sale_id: string
          shipping_label_id: string | null
          spot_per_gram: number | null
          tax_amount: number | null
          tenant_id: string
          unit_price: number
          updated_at: string
          weight_grams: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          description: string
          id?: string
          inventory_item_id?: string | null
          line_discount?: number
          line_total?: number
          metal_type?: Database["public"]["Enums"]["metal_type"] | null
          position?: number
          purity?: Database["public"]["Enums"]["metal_purity"] | null
          quantity?: number
          rate_multiplier?: number | null
          returned_qty?: number
          sale_id: string
          shipping_label_id?: string | null
          spot_per_gram?: number | null
          tax_amount?: number | null
          tenant_id: string
          unit_price?: number
          updated_at?: string
          weight_grams?: number | null
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          description?: string
          id?: string
          inventory_item_id?: string | null
          line_discount?: number
          line_total?: number
          metal_type?: Database["public"]["Enums"]["metal_type"] | null
          position?: number
          purity?: Database["public"]["Enums"]["metal_purity"] | null
          quantity?: number
          rate_multiplier?: number | null
          returned_qty?: number
          sale_id?: string
          shipping_label_id?: string | null
          spot_per_gram?: number | null
          tax_amount?: number | null
          tenant_id?: string
          unit_price?: number
          updated_at?: string
          weight_grams?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "sale_items_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_items_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "public_catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_items_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_items_shipping_label_id_fkey"
            columns: ["shipping_label_id"]
            isOneToOne: false
            referencedRelation: "shipping_labels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      sale_payments: {
        Row: {
          amount: number
          card_auth_code: string | null
          card_brand: string | null
          card_entry: string | null
          card_last4: string | null
          card_present_status: Database["public"]["Enums"]["card_present_status"]
          created_at: string
          deleted_at: string | null
          id: string
          legacy_ref: string | null
          notes: string | null
          occurred_at: string
          payment_method: Database["public"]["Enums"]["payment_method"]
          payment_reference: string | null
          payment_type_id: string | null
          performed_by: string | null
          reader_id: string | null
          sale_id: string
          stripe_payment_intent_id: string | null
          tenant_id: string
          tip_amount: number
          tip_user_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          card_auth_code?: string | null
          card_brand?: string | null
          card_entry?: string | null
          card_last4?: string | null
          card_present_status?: Database["public"]["Enums"]["card_present_status"]
          created_at?: string
          deleted_at?: string | null
          id?: string
          legacy_ref?: string | null
          notes?: string | null
          occurred_at?: string
          payment_method: Database["public"]["Enums"]["payment_method"]
          payment_reference?: string | null
          payment_type_id?: string | null
          performed_by?: string | null
          reader_id?: string | null
          sale_id: string
          stripe_payment_intent_id?: string | null
          tenant_id: string
          tip_amount?: number
          tip_user_id?: string | null
          updated_at?: string
        }
        Update: {
          amount?: number
          card_auth_code?: string | null
          card_brand?: string | null
          card_entry?: string | null
          card_last4?: string | null
          card_present_status?: Database["public"]["Enums"]["card_present_status"]
          created_at?: string
          deleted_at?: string | null
          id?: string
          legacy_ref?: string | null
          notes?: string | null
          occurred_at?: string
          payment_method?: Database["public"]["Enums"]["payment_method"]
          payment_reference?: string | null
          payment_type_id?: string | null
          performed_by?: string | null
          reader_id?: string | null
          sale_id?: string
          stripe_payment_intent_id?: string | null
          tenant_id?: string
          tip_amount?: number
          tip_user_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sale_payments_payment_type_id_fkey"
            columns: ["payment_type_id"]
            isOneToOne: false
            referencedRelation: "payment_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_payments_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_payments_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_payments_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      sales: {
        Row: {
          channel: string
          completed_at: string | null
          counterparty_name: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          deleted_at: string | null
          discount_amount: number
          id: string
          is_locked: boolean
          legacy_ref: string | null
          notes: string | null
          paid_total: number
          register_session_id: string | null
          returned_total: number
          sale_kind: Database["public"]["Enums"]["sale_kind"]
          sale_number: string | null
          status: Database["public"]["Enums"]["sale_status"]
          subtotal: number
          tax_amount: number
          tax_breakdown: Json | null
          tax_exempt: boolean
          tax_exempt_certificate: string | null
          tax_exempt_reason: string | null
          tax_rate: number
          tenant_id: string
          total: number
          updated_at: string
          updated_by: string | null
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
          commission_earner_of_sale: string | null
        }
        ComputedFields: "commission_earner_of_sale"
        Insert: {
          channel?: string
          completed_at?: string | null
          counterparty_name?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          deleted_at?: string | null
          discount_amount?: number
          id?: string
          is_locked?: boolean
          legacy_ref?: string | null
          notes?: string | null
          paid_total?: number
          register_session_id?: string | null
          returned_total?: number
          sale_kind?: Database["public"]["Enums"]["sale_kind"]
          sale_number?: string | null
          status?: Database["public"]["Enums"]["sale_status"]
          subtotal?: number
          tax_amount?: number
          tax_breakdown?: Json | null
          tax_exempt?: boolean
          tax_exempt_certificate?: string | null
          tax_exempt_reason?: string | null
          tax_rate?: number
          tenant_id: string
          total?: number
          updated_at?: string
          updated_by?: string | null
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          channel?: string
          completed_at?: string | null
          counterparty_name?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          deleted_at?: string | null
          discount_amount?: number
          id?: string
          is_locked?: boolean
          legacy_ref?: string | null
          notes?: string | null
          paid_total?: number
          register_session_id?: string | null
          returned_total?: number
          sale_kind?: Database["public"]["Enums"]["sale_kind"]
          sale_number?: string | null
          status?: Database["public"]["Enums"]["sale_status"]
          subtotal?: number
          tax_amount?: number
          tax_breakdown?: Json | null
          tax_exempt?: boolean
          tax_exempt_certificate?: string | null
          tax_exempt_reason?: string | null
          tax_rate?: number
          tenant_id?: string
          total?: number
          updated_at?: string
          updated_by?: string | null
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sales_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_register_session_id_fkey"
            columns: ["register_session_id"]
            isOneToOne: false
            referencedRelation: "register_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      sales_channels: {
        Row: {
          connected_at: string | null
          connected_by: string | null
          created_at: string
          disconnected_at: string | null
          disconnected_by: string | null
          granted_scopes: string | null
          id: string
          kind: string
          last_error: string | null
          last_error_at: string | null
          last_ok_at: string | null
          location_ref: string | null
          orders_polled_at: string | null
          publication_ref: string | null
          publish_new_automatically: boolean
          reconcile_report: Json | null
          reconciled_at: string | null
          refresh_expires_at: string | null
          shop_domain: string | null
          status: string
          tenant_id: string
          token_expires_at: string | null
          token_refresh_lease_until: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          connected_at?: string | null
          connected_by?: string | null
          created_at?: string
          disconnected_at?: string | null
          disconnected_by?: string | null
          granted_scopes?: string | null
          id?: string
          kind: string
          last_error?: string | null
          last_error_at?: string | null
          last_ok_at?: string | null
          location_ref?: string | null
          orders_polled_at?: string | null
          publication_ref?: string | null
          publish_new_automatically?: boolean
          reconcile_report?: Json | null
          reconciled_at?: string | null
          refresh_expires_at?: string | null
          shop_domain?: string | null
          status?: string
          tenant_id: string
          token_expires_at?: string | null
          token_refresh_lease_until?: string | null
          updated_at?: string
        }
        Update: {
          connected_at?: string | null
          connected_by?: string | null
          created_at?: string
          disconnected_at?: string | null
          disconnected_by?: string | null
          granted_scopes?: string | null
          id?: string
          kind?: string
          last_error?: string | null
          last_error_at?: string | null
          last_ok_at?: string | null
          location_ref?: string | null
          orders_polled_at?: string | null
          publication_ref?: string | null
          publish_new_automatically?: boolean
          reconcile_report?: Json | null
          reconciled_at?: string | null
          refresh_expires_at?: string | null
          shop_domain?: string | null
          status?: string
          tenant_id?: string
          token_expires_at?: string | null
          token_refresh_lease_until?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sales_channels_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_channels_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      session_ends: {
        Row: {
          by_user_id: string | null
          created_at: string
          id: string
          reason: string
          session_id: string
          tenant_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          by_user_id?: string | null
          created_at?: string
          id?: string
          reason: string
          session_id: string
          tenant_id?: string | null
          user_id: string
        }
        Update: {
          by_user_id?: string | null
          created_at?: string
          id?: string
          reason?: string
          session_id?: string
          tenant_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "session_ends_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "session_ends_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      settings: {
        Row: {
          abandoned_repair_days: number
          appointment_reminders: boolean
          buy_hold_period_days: number
          card_details_min_amount: number | null
          card_id_min_amount: number | null
          collections_slight_days: number
          collections_very_days: number
          consignment_default_commission_pct: number
          consignment_enabled: boolean
          counter_pin_enabled: boolean
          created_at: string
          custom_quote_default_deposit_pct: number
          custom_quote_default_margin_pct: number
          custom_quote_expiry_days: number
          custom_quote_labor_rate: number
          custom_quote_min_margin_pct: number
          custom_quote_show_cost_breakdown: boolean
          dashboard_spot_display_pct: number
          default_currency: string
          default_loan_interest_rate: number
          default_loan_term_days: number
          default_tax_rate: number
          email_from: string | null
          google_place_id: string | null
          google_reviews_daily_quota: number | null
          google_reviews_hidden_review_times: number[]
          google_reviews_min_star_floor: number
          grace_period_days: number | null
          hold_imported_loan_messages: boolean
          inventory_target_margin_pct: number
          leadsonline_api_env: string
          leadsonline_api_store_id: number | null
          leadsonline_api_username: string | null
          live_hold_hours: number
          loan_full_periods: number | null
          loyalty_earn_rate_loan_interest: number
          loyalty_earn_rate_retail: number
          loyalty_enabled: boolean
          loyalty_redemption_rate: number
          loyalty_referral_bonus: number
          min_loan_amount: number | null
          ofac_screening_enabled: boolean
          one_device_sign_in: boolean
          online_checkout_enabled: boolean
          online_order_max: number
          online_pickup_enabled: boolean
          online_reservation_minutes: number
          online_ship_enabled: boolean
          orocut_style_names: string[]
          pawn_ticket_backpage: string | null
          pawn_ticket_print_reverse: boolean
          pos_quick_sale_layout: string
          product_feed_enabled: boolean
          purge_deleted_customer_files: boolean
          reader_tip_percentages: number[]
          reader_tips_enabled: boolean
          repair_labor_rate: number | null
          repair_ready_auto_notify: boolean
          repair_workshop_mode: string
          resend_from_email: string | null
          resend_from_name: string | null
          rfid_enabled: boolean
          ship_flat_rate: number
          ship_free_over: number | null
          ship_signature_over: number | null
          sister_customer_sharing: boolean
          store_accent_color: string | null
          store_credit_enabled: boolean
          store_credit_expiry_days: number | null
          store_return_policy_en: string | null
          store_return_policy_es: string | null
          store_shipping_policy_en: string | null
          store_shipping_policy_es: string | null
          store_tagline_en: string | null
          store_tagline_es: string | null
          stripe_charge_mode: string
          stripe_own_account_id: string | null
          stripe_own_webhook_endpoint_id: string | null
          stripe_terminal_location_id: string | null
          stripe_terminal_reader_id: string | null
          stripe_terminal_reader_label: string | null
          stripe_terminal_tip_config_id: string | null
          tag_cost_code: string | null
          tenant_id: string
          text_inbox_enabled: boolean
          text_inbox_previous_url: string | null
          text_inbox_target_kind: string | null
          text_inbox_target_sid: string | null
          timeclock_week_start: number
          twilio_account_sid: string | null
          twilio_messaging_service_sid: string | null
          twilio_phone_number: string | null
          twilio_sms_from: string | null
          twilio_whatsapp_from: string | null
          twilio_whatsapp_number: string | null
          updated_at: string
          void_reason_required: boolean
          zelle_hold_hours: number
          zelle_name: string | null
          zelle_recipient: string | null
        }
        ComputedFields: never
        Insert: {
          abandoned_repair_days?: number
          appointment_reminders?: boolean
          buy_hold_period_days?: number
          card_details_min_amount?: number | null
          card_id_min_amount?: number | null
          collections_slight_days?: number
          collections_very_days?: number
          consignment_default_commission_pct?: number
          consignment_enabled?: boolean
          counter_pin_enabled?: boolean
          created_at?: string
          custom_quote_default_deposit_pct?: number
          custom_quote_default_margin_pct?: number
          custom_quote_expiry_days?: number
          custom_quote_labor_rate?: number
          custom_quote_min_margin_pct?: number
          custom_quote_show_cost_breakdown?: boolean
          dashboard_spot_display_pct?: number
          default_currency?: string
          default_loan_interest_rate?: number
          default_loan_term_days?: number
          default_tax_rate?: number
          email_from?: string | null
          google_place_id?: string | null
          google_reviews_daily_quota?: number | null
          google_reviews_hidden_review_times?: number[]
          google_reviews_min_star_floor?: number
          grace_period_days?: number | null
          hold_imported_loan_messages?: boolean
          inventory_target_margin_pct?: number
          leadsonline_api_env?: string
          leadsonline_api_store_id?: number | null
          leadsonline_api_username?: string | null
          live_hold_hours?: number
          loan_full_periods?: number | null
          loyalty_earn_rate_loan_interest?: number
          loyalty_earn_rate_retail?: number
          loyalty_enabled?: boolean
          loyalty_redemption_rate?: number
          loyalty_referral_bonus?: number
          min_loan_amount?: number | null
          ofac_screening_enabled?: boolean
          one_device_sign_in?: boolean
          online_checkout_enabled?: boolean
          online_order_max?: number
          online_pickup_enabled?: boolean
          online_reservation_minutes?: number
          online_ship_enabled?: boolean
          orocut_style_names?: string[]
          pawn_ticket_backpage?: string | null
          pawn_ticket_print_reverse?: boolean
          pos_quick_sale_layout?: string
          product_feed_enabled?: boolean
          purge_deleted_customer_files?: boolean
          reader_tip_percentages?: number[]
          reader_tips_enabled?: boolean
          repair_labor_rate?: number | null
          repair_ready_auto_notify?: boolean
          repair_workshop_mode?: string
          resend_from_email?: string | null
          resend_from_name?: string | null
          rfid_enabled?: boolean
          ship_flat_rate?: number
          ship_free_over?: number | null
          ship_signature_over?: number | null
          sister_customer_sharing?: boolean
          store_accent_color?: string | null
          store_credit_enabled?: boolean
          store_credit_expiry_days?: number | null
          store_return_policy_en?: string | null
          store_return_policy_es?: string | null
          store_shipping_policy_en?: string | null
          store_shipping_policy_es?: string | null
          store_tagline_en?: string | null
          store_tagline_es?: string | null
          stripe_charge_mode?: string
          stripe_own_account_id?: string | null
          stripe_own_webhook_endpoint_id?: string | null
          stripe_terminal_location_id?: string | null
          stripe_terminal_reader_id?: string | null
          stripe_terminal_reader_label?: string | null
          stripe_terminal_tip_config_id?: string | null
          tag_cost_code?: string | null
          tenant_id: string
          text_inbox_enabled?: boolean
          text_inbox_previous_url?: string | null
          text_inbox_target_kind?: string | null
          text_inbox_target_sid?: string | null
          timeclock_week_start?: number
          twilio_account_sid?: string | null
          twilio_messaging_service_sid?: string | null
          twilio_phone_number?: string | null
          twilio_sms_from?: string | null
          twilio_whatsapp_from?: string | null
          twilio_whatsapp_number?: string | null
          updated_at?: string
          void_reason_required?: boolean
          zelle_hold_hours?: number
          zelle_name?: string | null
          zelle_recipient?: string | null
        }
        Update: {
          abandoned_repair_days?: number
          appointment_reminders?: boolean
          buy_hold_period_days?: number
          card_details_min_amount?: number | null
          card_id_min_amount?: number | null
          collections_slight_days?: number
          collections_very_days?: number
          consignment_default_commission_pct?: number
          consignment_enabled?: boolean
          counter_pin_enabled?: boolean
          created_at?: string
          custom_quote_default_deposit_pct?: number
          custom_quote_default_margin_pct?: number
          custom_quote_expiry_days?: number
          custom_quote_labor_rate?: number
          custom_quote_min_margin_pct?: number
          custom_quote_show_cost_breakdown?: boolean
          dashboard_spot_display_pct?: number
          default_currency?: string
          default_loan_interest_rate?: number
          default_loan_term_days?: number
          default_tax_rate?: number
          email_from?: string | null
          google_place_id?: string | null
          google_reviews_daily_quota?: number | null
          google_reviews_hidden_review_times?: number[]
          google_reviews_min_star_floor?: number
          grace_period_days?: number | null
          hold_imported_loan_messages?: boolean
          inventory_target_margin_pct?: number
          leadsonline_api_env?: string
          leadsonline_api_store_id?: number | null
          leadsonline_api_username?: string | null
          live_hold_hours?: number
          loan_full_periods?: number | null
          loyalty_earn_rate_loan_interest?: number
          loyalty_earn_rate_retail?: number
          loyalty_enabled?: boolean
          loyalty_redemption_rate?: number
          loyalty_referral_bonus?: number
          min_loan_amount?: number | null
          ofac_screening_enabled?: boolean
          one_device_sign_in?: boolean
          online_checkout_enabled?: boolean
          online_order_max?: number
          online_pickup_enabled?: boolean
          online_reservation_minutes?: number
          online_ship_enabled?: boolean
          orocut_style_names?: string[]
          pawn_ticket_backpage?: string | null
          pawn_ticket_print_reverse?: boolean
          pos_quick_sale_layout?: string
          product_feed_enabled?: boolean
          purge_deleted_customer_files?: boolean
          reader_tip_percentages?: number[]
          reader_tips_enabled?: boolean
          repair_labor_rate?: number | null
          repair_ready_auto_notify?: boolean
          repair_workshop_mode?: string
          resend_from_email?: string | null
          resend_from_name?: string | null
          rfid_enabled?: boolean
          ship_flat_rate?: number
          ship_free_over?: number | null
          ship_signature_over?: number | null
          sister_customer_sharing?: boolean
          store_accent_color?: string | null
          store_credit_enabled?: boolean
          store_credit_expiry_days?: number | null
          store_return_policy_en?: string | null
          store_return_policy_es?: string | null
          store_shipping_policy_en?: string | null
          store_shipping_policy_es?: string | null
          store_tagline_en?: string | null
          store_tagline_es?: string | null
          stripe_charge_mode?: string
          stripe_own_account_id?: string | null
          stripe_own_webhook_endpoint_id?: string | null
          stripe_terminal_location_id?: string | null
          stripe_terminal_reader_id?: string | null
          stripe_terminal_reader_label?: string | null
          stripe_terminal_tip_config_id?: string | null
          tag_cost_code?: string | null
          tenant_id?: string
          text_inbox_enabled?: boolean
          text_inbox_previous_url?: string | null
          text_inbox_target_kind?: string | null
          text_inbox_target_sid?: string | null
          timeclock_week_start?: number
          twilio_account_sid?: string | null
          twilio_messaging_service_sid?: string | null
          twilio_phone_number?: string | null
          twilio_sms_from?: string | null
          twilio_whatsapp_from?: string | null
          twilio_whatsapp_number?: string | null
          updated_at?: string
          void_reason_required?: boolean
          zelle_hold_hours?: number
          zelle_name?: string | null
          zelle_recipient?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      shipping_label_settings: {
        Row: {
          box_presets: NonNullable<Json>
          default_markup: number
          from_city: string | null
          from_company: string | null
          from_name: string | null
          from_phone: string | null
          from_state: string | null
          from_street1: string | null
          from_street2: string | null
          from_zip: string | null
          label_format: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          box_presets?: NonNullable<Json>
          default_markup?: number
          from_city?: string | null
          from_company?: string | null
          from_name?: string | null
          from_phone?: string | null
          from_state?: string | null
          from_street1?: string | null
          from_street2?: string | null
          from_zip?: string | null
          label_format?: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          box_presets?: NonNullable<Json>
          default_markup?: number
          from_city?: string | null
          from_company?: string | null
          from_name?: string | null
          from_phone?: string | null
          from_state?: string | null
          from_street1?: string | null
          from_street2?: string | null
          from_zip?: string | null
          label_format?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "shipping_label_settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shipping_label_settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      shipping_labels: {
        Row: {
          carrier: string | null
          created_at: string
          created_by: string | null
          customer_id: string
          easypost_mode: string
          easypost_rate_id: string | null
          easypost_shipment_id: string
          easypost_tracker_id: string | null
          est_delivery_date: string | null
          from_city: string
          from_company: string | null
          from_name: string | null
          from_phone: string | null
          from_state: string
          from_street1: string
          from_street2: string | null
          from_zip: string
          height_in: number | null
          id: string
          label_cost: number | null
          label_format: string
          label_source_url: string | null
          label_storage_path: string | null
          last_tracking_at: string | null
          length_in: number | null
          markup: number | null
          purchased_at: string | null
          rates: NonNullable<Json>
          refund_requested_at: string | null
          refund_status: string | null
          service: string | null
          status: string
          tenant_id: string
          to_city: string
          to_company: string | null
          to_email: string | null
          to_name: string | null
          to_phone: string | null
          to_state: string
          to_street1: string
          to_street2: string | null
          to_zip: string
          total_charged: number | null
          tracking_code: string | null
          tracking_status: string | null
          tracking_status_detail: string | null
          updated_at: string
          voided_at: string | null
          weight_oz: number
          width_in: number | null
        }
        ComputedFields: never
        Insert: {
          carrier?: string | null
          created_at?: string
          created_by?: string | null
          customer_id: string
          easypost_mode: string
          easypost_rate_id?: string | null
          easypost_shipment_id: string
          easypost_tracker_id?: string | null
          est_delivery_date?: string | null
          from_city: string
          from_company?: string | null
          from_name?: string | null
          from_phone?: string | null
          from_state: string
          from_street1: string
          from_street2?: string | null
          from_zip: string
          height_in?: number | null
          id?: string
          label_cost?: number | null
          label_format?: string
          label_source_url?: string | null
          label_storage_path?: string | null
          last_tracking_at?: string | null
          length_in?: number | null
          markup?: number | null
          purchased_at?: string | null
          rates?: NonNullable<Json>
          refund_requested_at?: string | null
          refund_status?: string | null
          service?: string | null
          status?: string
          tenant_id: string
          to_city: string
          to_company?: string | null
          to_email?: string | null
          to_name?: string | null
          to_phone?: string | null
          to_state: string
          to_street1: string
          to_street2?: string | null
          to_zip: string
          total_charged?: number | null
          tracking_code?: string | null
          tracking_status?: string | null
          tracking_status_detail?: string | null
          updated_at?: string
          voided_at?: string | null
          weight_oz: number
          width_in?: number | null
        }
        Update: {
          carrier?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string
          easypost_mode?: string
          easypost_rate_id?: string | null
          easypost_shipment_id?: string
          easypost_tracker_id?: string | null
          est_delivery_date?: string | null
          from_city?: string
          from_company?: string | null
          from_name?: string | null
          from_phone?: string | null
          from_state?: string
          from_street1?: string
          from_street2?: string | null
          from_zip?: string
          height_in?: number | null
          id?: string
          label_cost?: number | null
          label_format?: string
          label_source_url?: string | null
          label_storage_path?: string | null
          last_tracking_at?: string | null
          length_in?: number | null
          markup?: number | null
          purchased_at?: string | null
          rates?: NonNullable<Json>
          refund_requested_at?: string | null
          refund_status?: string | null
          service?: string | null
          status?: string
          tenant_id?: string
          to_city?: string
          to_company?: string | null
          to_email?: string | null
          to_name?: string | null
          to_phone?: string | null
          to_state?: string
          to_street1?: string
          to_street2?: string | null
          to_zip?: string
          total_charged?: number | null
          tracking_code?: string | null
          tracking_status?: string | null
          tracking_status_detail?: string | null
          updated_at?: string
          voided_at?: string | null
          weight_oz?: number
          width_in?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "shipping_labels_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shipping_labels_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shipping_labels_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_roles: {
        Row: {
          base_role: Database["public"]["Enums"]["tenant_role"]
          catalog_version: number
          created_at: string
          created_by: string | null
          deleted_at: string | null
          description: string | null
          id: string
          menu_hidden_links: string[]
          name: string
          permissions: string[]
          sort_order: number
          standard_base: Database["public"]["Enums"]["tenant_role"] | null
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          base_role: Database["public"]["Enums"]["tenant_role"]
          catalog_version?: number
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          description?: string | null
          id?: string
          menu_hidden_links?: string[]
          name: string
          permissions?: string[]
          sort_order?: number
          standard_base?: Database["public"]["Enums"]["tenant_role"] | null
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          base_role?: Database["public"]["Enums"]["tenant_role"]
          catalog_version?: number
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          description?: string | null
          id?: string
          menu_hidden_links?: string[]
          name?: string
          permissions?: string[]
          sort_order?: number
          standard_base?: Database["public"]["Enums"]["tenant_role"] | null
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "shop_roles_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_roles_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      social_channels: {
        Row: {
          account_name: string | null
          account_ref: string | null
          checked_at: string | null
          connected_at: string | null
          connected_by: string | null
          created_at: string
          disconnected_at: string | null
          disconnected_by: string | null
          id: string
          kind: string
          pending_accounts: Json | null
          picture_url: string | null
          posting_on: boolean
          status: string
          status_reason: string | null
          tenant_id: string | null
          token_expires_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_name?: string | null
          account_ref?: string | null
          checked_at?: string | null
          connected_at?: string | null
          connected_by?: string | null
          created_at?: string
          disconnected_at?: string | null
          disconnected_by?: string | null
          id?: string
          kind: string
          pending_accounts?: Json | null
          picture_url?: string | null
          posting_on?: boolean
          status?: string
          status_reason?: string | null
          tenant_id?: string | null
          token_expires_at?: string | null
          updated_at?: string
        }
        Update: {
          account_name?: string | null
          account_ref?: string | null
          checked_at?: string | null
          connected_at?: string | null
          connected_by?: string | null
          created_at?: string
          disconnected_at?: string | null
          disconnected_by?: string | null
          id?: string
          kind?: string
          pending_accounts?: Json | null
          picture_url?: string | null
          posting_on?: boolean
          status?: string
          status_reason?: string | null
          tenant_id?: string | null
          token_expires_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "social_channels_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "social_channels_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      social_post_media: {
        Row: {
          container_ref: string | null
          id: string
          photo_id: string | null
          position: number
          post_id: string
          storage_path: string
          tenant_id: string | null
        }
        ComputedFields: never
        Insert: {
          container_ref?: string | null
          id?: string
          photo_id?: string | null
          position: number
          post_id: string
          storage_path: string
          tenant_id?: string | null
        }
        Update: {
          container_ref?: string | null
          id?: string
          photo_id?: string | null
          position?: number
          post_id?: string
          storage_path?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "social_post_media_photo_id_fkey"
            columns: ["photo_id"]
            isOneToOne: false
            referencedRelation: "inventory_item_photos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "social_post_media_photo_id_fkey"
            columns: ["photo_id"]
            isOneToOne: false
            referencedRelation: "public_catalog_photos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "social_post_media_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "social_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "social_post_media_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "social_post_media_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      social_posts: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          attempts: number
          caption: string
          channel_id: string
          client_key: string | null
          closed_at: string | null
          closed_by: string | null
          container_ref: string | null
          created_at: string
          created_by: string | null
          error_code: string | null
          error_text: string | null
          format: string
          id: string
          inventory_item_id: string | null
          lease_until: string | null
          next_try_at: string
          permalink: string | null
          posted_at: string | null
          remote_media_id: string | null
          scheduled_for: string | null
          source: string
          status: string
          tenant_id: string | null
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          attempts?: number
          caption: string
          channel_id: string
          client_key?: string | null
          closed_at?: string | null
          closed_by?: string | null
          container_ref?: string | null
          created_at?: string
          created_by?: string | null
          error_code?: string | null
          error_text?: string | null
          format: string
          id?: string
          inventory_item_id?: string | null
          lease_until?: string | null
          next_try_at?: string
          permalink?: string | null
          posted_at?: string | null
          remote_media_id?: string | null
          scheduled_for?: string | null
          source?: string
          status?: string
          tenant_id?: string | null
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          attempts?: number
          caption?: string
          channel_id?: string
          client_key?: string | null
          closed_at?: string | null
          closed_by?: string | null
          container_ref?: string | null
          created_at?: string
          created_by?: string | null
          error_code?: string | null
          error_text?: string | null
          format?: string
          id?: string
          inventory_item_id?: string | null
          lease_until?: string | null
          next_try_at?: string
          permalink?: string | null
          posted_at?: string | null
          remote_media_id?: string | null
          scheduled_for?: string | null
          source?: string
          status?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "social_posts_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "social_channels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "social_posts_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "social_posts_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "public_catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "social_posts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "social_posts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      social_settings: {
        Row: {
          auto_since: string | null
          caption_template: string
          hashtags: string
          include_price: boolean
          mode: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          auto_since?: string | null
          caption_template?: string
          hashtags?: string
          include_price?: boolean
          mode?: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          auto_since?: string | null
          caption_template?: string
          hashtags?: string
          include_price?: boolean
          mode?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "social_settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "social_settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      spot_price_fetches: {
        Row: {
          attempted: number
          attempts: NonNullable<Json>
          created_at: string
          error: string | null
          finished_at: string
          id: string
          inserted: number
          ok: boolean
          quotes: number
          source: string | null
          started_at: string
          tenant_id: string | null
          trigger: string
          triggered_by: string | null
        }
        ComputedFields: never
        Insert: {
          attempted?: number
          attempts?: NonNullable<Json>
          created_at?: string
          error?: string | null
          finished_at: string
          id?: string
          inserted?: number
          ok: boolean
          quotes?: number
          source?: string | null
          started_at: string
          tenant_id?: string | null
          trigger: string
          triggered_by?: string | null
        }
        Update: {
          attempted?: number
          attempts?: NonNullable<Json>
          created_at?: string
          error?: string | null
          finished_at?: string
          id?: string
          inserted?: number
          ok?: boolean
          quotes?: number
          source?: string | null
          started_at?: string
          tenant_id?: string | null
          trigger?: string
          triggered_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "spot_price_fetches_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "spot_price_fetches_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      spot_price_overrides: {
        Row: {
          created_at: string
          id: string
          metal_type: Database["public"]["Enums"]["metal_type"]
          multiplier: number
          purity: Database["public"]["Enums"]["metal_purity"]
          sell_multiplier: number | null
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          metal_type: Database["public"]["Enums"]["metal_type"]
          multiplier?: number
          purity: Database["public"]["Enums"]["metal_purity"]
          sell_multiplier?: number | null
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          metal_type?: Database["public"]["Enums"]["metal_type"]
          multiplier?: number
          purity?: Database["public"]["Enums"]["metal_purity"]
          sell_multiplier?: number | null
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "spot_price_overrides_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "spot_price_overrides_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      spot_prices: {
        Row: {
          created_at: string
          currency: string
          fetched_at: string
          id: string
          metal_type: Database["public"]["Enums"]["metal_type"]
          price_per_gram: number
          price_per_troy_oz: number
          purity: Database["public"]["Enums"]["metal_purity"]
          source: string
          source_request_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          currency?: string
          fetched_at: string
          id?: string
          metal_type: Database["public"]["Enums"]["metal_type"]
          price_per_gram: number
          price_per_troy_oz: number
          purity: Database["public"]["Enums"]["metal_purity"]
          source: string
          source_request_id?: string | null
        }
        Update: {
          created_at?: string
          currency?: string
          fetched_at?: string
          id?: string
          metal_type?: Database["public"]["Enums"]["metal_type"]
          price_per_gram?: number
          price_per_troy_oz?: number
          purity?: Database["public"]["Enums"]["metal_purity"]
          source?: string
          source_request_id?: string | null
        }
        Relationships: []
      }
      staff_pin_attempts: {
        Row: {
          at: string
          device_user_id: string | null
          id: number
          matched_user_id: string | null
          ok: boolean
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          at?: string
          device_user_id?: string | null
          id?: number
          matched_user_id?: string | null
          ok: boolean
          tenant_id: string
        }
        Update: {
          at?: string
          device_user_id?: string | null
          id?: number
          matched_user_id?: string | null
          ok?: boolean
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_pin_attempts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_pin_attempts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_pins: {
        Row: {
          pin_hash: string
          set_at: string
          set_by: string | null
          tenant_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          pin_hash: string
          set_at?: string
          set_by?: string | null
          tenant_id: string
          user_id: string
        }
        Update: {
          pin_hash?: string
          set_at?: string
          set_by?: string | null
          tenant_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_pins_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_pins_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      store_credit_events: {
        Row: {
          amount_delta: number
          created_at: string
          customer_id: string
          id: string
          kind: string
          performed_by: string | null
          reason: string | null
          sale_payment_id: string | null
          source_id: string | null
          source_kind: string | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          amount_delta: number
          created_at?: string
          customer_id: string
          id?: string
          kind: string
          performed_by?: string | null
          reason?: string | null
          sale_payment_id?: string | null
          source_id?: string | null
          source_kind?: string | null
          tenant_id: string
        }
        Update: {
          amount_delta?: number
          created_at?: string
          customer_id?: string
          id?: string
          kind?: string
          performed_by?: string | null
          reason?: string | null
          sale_payment_id?: string | null
          source_id?: string | null
          source_kind?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "store_credit_events_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "store_credit_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "store_credit_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      store_types: {
        Row: {
          created_at: string
          created_by: string | null
          deleted_at: string | null
          description: string | null
          id: string
          menu_hidden_links: string[]
          menu_layout: Json | null
          menu_style: Json | null
          name: string
          settings_hidden_cards: string[]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          description?: string | null
          id?: string
          menu_hidden_links?: string[]
          menu_layout?: Json | null
          menu_style?: Json | null
          name: string
          settings_hidden_cards?: string[]
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          description?: string | null
          id?: string
          menu_hidden_links?: string[]
          menu_layout?: Json | null
          menu_style?: Json | null
          name?: string
          settings_hidden_cards?: string[]
          updated_at?: string
        }
        Relationships: []
      }
      storefront_events: {
        Row: {
          attempts: number
          created_at: string
          data: NonNullable<Json>
          dedupe_key: string
          delivered_at: string | null
          failed_at: string | null
          first_tried_at: string | null
          id: string
          last_error: string | null
          last_status: number | null
          leased_until: string | null
          next_attempt_at: string
          ping_key: string
          site_id: string
          tenant_id: string
          type: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          created_at?: string
          data?: NonNullable<Json>
          dedupe_key: string
          delivered_at?: string | null
          failed_at?: string | null
          first_tried_at?: string | null
          id?: string
          last_error?: string | null
          last_status?: number | null
          leased_until?: string | null
          next_attempt_at?: string
          ping_key: string
          site_id: string
          tenant_id: string
          type: string
        }
        Update: {
          attempts?: number
          created_at?: string
          data?: NonNullable<Json>
          dedupe_key?: string
          delivered_at?: string | null
          failed_at?: string | null
          first_tried_at?: string | null
          id?: string
          last_error?: string | null
          last_status?: number | null
          leased_until?: string | null
          next_attempt_at?: string
          ping_key?: string
          site_id?: string
          tenant_id?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "storefront_events_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "storefront_sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "storefront_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "storefront_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      storefront_idempotency: {
        Row: {
          created_at: string
          idem_key: string
          order_token: string
          request_hash: string
          response_body: Json | null
          response_status: number | null
          site_id: string
          state: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          idem_key: string
          order_token: string
          request_hash: string
          response_body?: Json | null
          response_status?: number | null
          site_id: string
          state?: string
        }
        Update: {
          created_at?: string
          idem_key?: string
          order_token?: string
          request_hash?: string
          response_body?: Json | null
          response_status?: number | null
          site_id?: string
          state?: string
        }
        Relationships: [
          {
            foreignKeyName: "storefront_idempotency_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "storefront_sites"
            referencedColumns: ["id"]
          },
        ]
      }
      storefront_rate_windows: {
        Row: {
          bucket: string
          hits: number
          token_id: string
          window_start: string
        }
        ComputedFields: never
        Insert: {
          bucket: string
          hits: number
          token_id: string
          window_start: string
        }
        Update: {
          bucket?: string
          hits?: number
          token_id?: string
          window_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "storefront_rate_windows_token_id_fkey"
            columns: ["token_id"]
            isOneToOne: false
            referencedRelation: "storefront_tokens"
            referencedColumns: ["id"]
          },
        ]
      }
      storefront_sandbox_requests: {
        Row: {
          claimed_at: string | null
          code_hash: string
          created_at: string
          email: string
          expires_at: string
          host: string
          id: string
          ip_hash: string
          purpose: string
          site_id: string | null
          token_id: string | null
        }
        ComputedFields: never
        Insert: {
          claimed_at?: string | null
          code_hash: string
          created_at?: string
          email: string
          expires_at?: string
          host: string
          id?: string
          ip_hash: string
          purpose: string
          site_id?: string | null
          token_id?: string | null
        }
        Update: {
          claimed_at?: string | null
          code_hash?: string
          created_at?: string
          email?: string
          expires_at?: string
          host?: string
          id?: string
          ip_hash?: string
          purpose?: string
          site_id?: string | null
          token_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "storefront_sandbox_requests_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "storefront_sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "storefront_sandbox_requests_token_id_fkey"
            columns: ["token_id"]
            isOneToOne: false
            referencedRelation: "storefront_tokens"
            referencedColumns: ["id"]
          },
        ]
      }
      storefront_sites: {
        Row: {
          approval: string
          approval_decided_at: string | null
          approval_decided_by: string | null
          approval_decline_reason: string | null
          approval_requested_at: string | null
          approval_requested_by: string | null
          billing_suspended_at: string | null
          builder_address: string | null
          builder_result: string | null
          builder_result_at: string | null
          builder_url: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          hosts: string[]
          id: string
          name: string
          order_page_template: string | null
          origin: string
          pieces: string
          product_page_template: string | null
          sandbox: boolean
          style: string
          style_variation: string
          tenant_id: string
          updated_at: string
          webhook_secret_set_at: string | null
          webhook_set_by: string | null
          webhook_url: string | null
        }
        ComputedFields: never
        Insert: {
          approval?: string
          approval_decided_at?: string | null
          approval_decided_by?: string | null
          approval_decline_reason?: string | null
          approval_requested_at?: string | null
          approval_requested_by?: string | null
          billing_suspended_at?: string | null
          builder_address?: string | null
          builder_result?: string | null
          builder_result_at?: string | null
          builder_url?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          hosts: string[]
          id?: string
          name: string
          order_page_template?: string | null
          origin?: string
          pieces?: string
          product_page_template?: string | null
          sandbox?: boolean
          style?: string
          style_variation?: string
          tenant_id: string
          updated_at?: string
          webhook_secret_set_at?: string | null
          webhook_set_by?: string | null
          webhook_url?: string | null
        }
        Update: {
          approval?: string
          approval_decided_at?: string | null
          approval_decided_by?: string | null
          approval_decline_reason?: string | null
          approval_requested_at?: string | null
          approval_requested_by?: string | null
          billing_suspended_at?: string | null
          builder_address?: string | null
          builder_result?: string | null
          builder_result_at?: string | null
          builder_url?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          hosts?: string[]
          id?: string
          name?: string
          order_page_template?: string | null
          origin?: string
          pieces?: string
          product_page_template?: string | null
          sandbox?: boolean
          style?: string
          style_variation?: string
          tenant_id?: string
          updated_at?: string
          webhook_secret_set_at?: string | null
          webhook_set_by?: string | null
          webhook_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "storefront_sites_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "storefront_sites_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      storefront_style_catalog: {
        Row: {
          checked_at: string | null
          etag: string | null
          fetched_at: string | null
          id: number
          last_error: string | null
          last_error_at: string | null
          source_url: string | null
          version: string
        }
        ComputedFields: never
        Insert: {
          checked_at?: string | null
          etag?: string | null
          fetched_at?: string | null
          id?: number
          last_error?: string | null
          last_error_at?: string | null
          source_url?: string | null
          version: string
        }
        Update: {
          checked_at?: string | null
          etag?: string | null
          fetched_at?: string | null
          id?: number
          last_error?: string | null
          last_error_at?: string | null
          source_url?: string | null
          version?: string
        }
        Relationships: []
      }
      storefront_style_colors: {
        Row: {
          created_at: string
          name_en: string
          name_es: string | null
          removed_at: string | null
          slug: string
          sort: number
          style_slug: string
          swatch: string[]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          name_en: string
          name_es?: string | null
          removed_at?: string | null
          slug: string
          sort?: number
          style_slug: string
          swatch: string[]
          updated_at?: string
        }
        Update: {
          created_at?: string
          name_en?: string
          name_es?: string | null
          removed_at?: string | null
          slug?: string
          sort?: number
          style_slug?: string
          swatch?: string[]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "storefront_style_colors_style_slug_fkey"
            columns: ["style_slug"]
            isOneToOne: false
            referencedRelation: "storefront_styles"
            referencedColumns: ["slug"]
          },
        ]
      }
      storefront_styles: {
        Row: {
          created_at: string
          demo_url: string | null
          description_en: string | null
          description_es: string | null
          name_en: string
          name_es: string | null
          premium_hint: boolean
          preview_image_url: string | null
          removed_at: string | null
          slug: string
          sort: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          demo_url?: string | null
          description_en?: string | null
          description_es?: string | null
          name_en: string
          name_es?: string | null
          premium_hint?: boolean
          preview_image_url?: string | null
          removed_at?: string | null
          slug: string
          sort?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          demo_url?: string | null
          description_en?: string | null
          description_es?: string | null
          name_en?: string
          name_es?: string | null
          premium_hint?: boolean
          preview_image_url?: string | null
          removed_at?: string | null
          slug?: string
          sort?: number
          updated_at?: string
        }
        Relationships: []
      }
      storefront_tokens: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          kind: string
          last_used_at: string | null
          revoked_at: string | null
          revoked_by: string | null
          site_id: string
          tenant_id: string
          token_hash: string
          token_hint: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          last_used_at?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          site_id: string
          tenant_id: string
          token_hash: string
          token_hint: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          last_used_at?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          site_id?: string
          tenant_id?: string
          token_hash?: string
          token_hint?: string
        }
        Relationships: [
          {
            foreignKeyName: "storefront_tokens_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "storefront_sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "storefront_tokens_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "storefront_tokens_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      storefront_wish_hits: {
        Row: {
          created_at: string
          id: number
          ip_hash: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: number
          ip_hash: string
          tenant_id: string
        }
        Update: {
          created_at?: string
          id?: number
          ip_hash?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "storefront_wish_hits_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "storefront_wish_hits_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      storefront_wish_leads: {
        Row: {
          closed_at: string | null
          closed_by: string | null
          created_at: string
          customer_id: string | null
          description: string
          email: string | null
          id: string
          inventory_item_id: string | null
          language: string | null
          last_hearted_at: string
          name: string | null
          phone: string | null
          price_when_added: number | null
          site_id: string | null
          sku: string
          status: string
          tenant_id: string
          wish_id: string | null
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          closed_by?: string | null
          created_at?: string
          customer_id?: string | null
          description: string
          email?: string | null
          id?: string
          inventory_item_id?: string | null
          language?: string | null
          last_hearted_at?: string
          name?: string | null
          phone?: string | null
          price_when_added?: number | null
          site_id?: string | null
          sku: string
          status?: string
          tenant_id: string
          wish_id?: string | null
        }
        Update: {
          closed_at?: string | null
          closed_by?: string | null
          created_at?: string
          customer_id?: string | null
          description?: string
          email?: string | null
          id?: string
          inventory_item_id?: string | null
          language?: string | null
          last_hearted_at?: string
          name?: string | null
          phone?: string | null
          price_when_added?: number | null
          site_id?: string | null
          sku?: string
          status?: string
          tenant_id?: string
          wish_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "storefront_wish_leads_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "storefront_wish_leads_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "storefront_wish_leads_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "public_catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "storefront_wish_leads_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "storefront_sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "storefront_wish_leads_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "storefront_wish_leads_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "storefront_wish_leads_wish_id_fkey"
            columns: ["wish_id"]
            isOneToOne: false
            referencedRelation: "customer_wishlist_items"
            referencedColumns: ["id"]
          },
        ]
      }
      stripe_payment_links: {
        Row: {
          amount: number
          checkout_url: string | null
          created_at: string
          currency: string
          customer_id: string
          id: string
          paid_at: string | null
          source_id: string
          source_kind: string
          status: string
          stripe_account_id: string | null
          stripe_payment_intent_id: string | null
          stripe_session_id: string
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          checkout_url?: string | null
          created_at?: string
          currency?: string
          customer_id: string
          id?: string
          paid_at?: string | null
          source_id: string
          source_kind: string
          status?: string
          stripe_account_id?: string | null
          stripe_payment_intent_id?: string | null
          stripe_session_id: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          amount?: number
          checkout_url?: string | null
          created_at?: string
          currency?: string
          customer_id?: string
          id?: string
          paid_at?: string | null
          source_id?: string
          source_kind?: string
          status?: string
          stripe_account_id?: string | null
          stripe_payment_intent_id?: string | null
          stripe_session_id?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "stripe_payment_links_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stripe_payment_links_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stripe_payment_links_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      subscription_plans: {
        Row: {
          code: string
          created_at: string
          description: string | null
          feature_limits: NonNullable<Json>
          features: NonNullable<Json>
          id: string
          is_active: boolean
          is_public: boolean
          name: string
          price_monthly_cents: number
          price_yearly_cents: number | null
          promo_price_monthly_cents: number | null
          promo_price_yearly_cents: number | null
          sort_order: number
          store_type_id: string | null
          stripe_price_monthly_id: string | null
          stripe_price_yearly_id: string | null
          stripe_product_id: string | null
          stripe_promo_price_monthly_id: string | null
          stripe_promo_price_yearly_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          description?: string | null
          feature_limits?: NonNullable<Json>
          features?: NonNullable<Json>
          id?: string
          is_active?: boolean
          is_public?: boolean
          name: string
          price_monthly_cents: number
          price_yearly_cents?: number | null
          promo_price_monthly_cents?: number | null
          promo_price_yearly_cents?: number | null
          sort_order?: number
          store_type_id?: string | null
          stripe_price_monthly_id?: string | null
          stripe_price_yearly_id?: string | null
          stripe_product_id?: string | null
          stripe_promo_price_monthly_id?: string | null
          stripe_promo_price_yearly_id?: string | null
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          description?: string | null
          feature_limits?: NonNullable<Json>
          features?: NonNullable<Json>
          id?: string
          is_active?: boolean
          is_public?: boolean
          name?: string
          price_monthly_cents?: number
          price_yearly_cents?: number | null
          promo_price_monthly_cents?: number | null
          promo_price_yearly_cents?: number | null
          sort_order?: number
          store_type_id?: string | null
          stripe_price_monthly_id?: string | null
          stripe_price_yearly_id?: string | null
          stripe_product_id?: string | null
          stripe_promo_price_monthly_id?: string | null
          stripe_promo_price_yearly_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscription_plans_store_type_id_fkey"
            columns: ["store_type_id"]
            isOneToOne: false
            referencedRelation: "store_types"
            referencedColumns: ["id"]
          },
        ]
      }
      sunbiz_lead_settings: {
        Row: {
          custom_terms: string[]
          enabled_labels: string[]
          id: boolean
          sync_start_date: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          custom_terms?: string[]
          enabled_labels?: string[]
          id?: boolean
          sync_start_date?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          custom_terms?: string[]
          enabled_labels?: string[]
          id?: boolean
          sync_start_date?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      sunbiz_leads: {
        Row: {
          created_at: string
          doc_number: string
          file_date: string | null
          filing_type: string | null
          id: string
          lead_status: string
          mailing_address: string | null
          mailing_city: string | null
          matched_keywords: string[]
          name: string
          notes: string | null
          principal_address: string | null
          principal_city: string | null
          principal_state: string | null
          principal_zip: string | null
          source_file: string
          status_code: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          doc_number: string
          file_date?: string | null
          filing_type?: string | null
          id?: string
          lead_status?: string
          mailing_address?: string | null
          mailing_city?: string | null
          matched_keywords?: string[]
          name: string
          notes?: string | null
          principal_address?: string | null
          principal_city?: string | null
          principal_state?: string | null
          principal_zip?: string | null
          source_file: string
          status_code?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          doc_number?: string
          file_date?: string | null
          filing_type?: string | null
          id?: string
          lead_status?: string
          mailing_address?: string | null
          mailing_city?: string | null
          matched_keywords?: string[]
          name?: string
          notes?: string | null
          principal_address?: string | null
          principal_city?: string | null
          principal_state?: string | null
          principal_zip?: string | null
          source_file?: string
          status_code?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      sunbiz_processed_files: {
        Row: {
          filename: string
          inserted_count: number
          matched_count: number
          processed_at: string
          records_count: number
        }
        ComputedFields: never
        Insert: {
          filename: string
          inserted_count?: number
          matched_count?: number
          processed_at?: string
          records_count?: number
        }
        Update: {
          filename?: string
          inserted_count?: number
          matched_count?: number
          processed_at?: string
          records_count?: number
        }
        Relationships: []
      }
      supplier_catalog_imports: {
        Row: {
          connection_id: string
          cost_changed: number
          created_by: string | null
          discontinued: number
          error: string | null
          file_name: string
          finished_at: string | null
          id: string
          inserted: number
          kind: string
          problems: NonNullable<Json>
          rejected: number
          rows_loaded: number
          started_at: string
          status: string
          tenant_id: string
          updated: number
        }
        ComputedFields: never
        Insert: {
          connection_id: string
          cost_changed?: number
          created_by?: string | null
          discontinued?: number
          error?: string | null
          file_name: string
          finished_at?: string | null
          id?: string
          inserted?: number
          kind: string
          problems?: NonNullable<Json>
          rejected?: number
          rows_loaded?: number
          started_at?: string
          status?: string
          tenant_id: string
          updated?: number
        }
        Update: {
          connection_id?: string
          cost_changed?: number
          created_by?: string | null
          discontinued?: number
          error?: string | null
          file_name?: string
          finished_at?: string | null
          id?: string
          inserted?: number
          kind?: string
          problems?: NonNullable<Json>
          rejected?: number
          rows_loaded?: number
          started_at?: string
          status?: string
          tenant_id?: string
          updated?: number
        }
        Relationships: [
          {
            foreignKeyName: "supplier_catalog_imports_connection_id_fkey"
            columns: ["connection_id"]
            isOneToOne: false
            referencedRelation: "supplier_connections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_catalog_imports_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_catalog_imports_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_catalog_items: {
        Row: {
          category: string | null
          connection_id: string
          cost: number | null
          description: string | null
          dimensions: string | null
          discontinued_at: string | null
          first_seen_at: string
          id: string
          image_urls: string[]
          in_stock: boolean | null
          karat: string | null
          last_import_id: string | null
          last_seen_at: string
          metal: string | null
          msrp: number | null
          search_text: string | null
          stock_qty: number | null
          style_number: string
          tenant_id: string
          updated_at: string
          weight_grams: number | null
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          connection_id: string
          cost?: number | null
          description?: string | null
          dimensions?: string | null
          discontinued_at?: string | null
          first_seen_at?: string
          id?: string
          image_urls?: string[]
          in_stock?: boolean | null
          karat?: string | null
          last_import_id?: string | null
          last_seen_at?: string
          metal?: string | null
          msrp?: number | null
          search_text?: never
          stock_qty?: number | null
          style_number: string
          tenant_id: string
          updated_at?: string
          weight_grams?: number | null
        }
        Update: {
          category?: string | null
          connection_id?: string
          cost?: number | null
          description?: string | null
          dimensions?: string | null
          discontinued_at?: string | null
          first_seen_at?: string
          id?: string
          image_urls?: string[]
          in_stock?: boolean | null
          karat?: string | null
          last_import_id?: string | null
          last_seen_at?: string
          metal?: string | null
          msrp?: number | null
          search_text?: never
          stock_qty?: number | null
          style_number?: string
          tenant_id?: string
          updated_at?: string
          weight_grams?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "supplier_catalog_items_connection_id_fkey"
            columns: ["connection_id"]
            isOneToOne: false
            referencedRelation: "supplier_connections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_catalog_items_last_import_id_fkey"
            columns: ["last_import_id"]
            isOneToOne: false
            referencedRelation: "supplier_catalog_imports"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_catalog_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_catalog_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_connections: {
        Row: {
          account_number: string | null
          column_map: NonNullable<Json>
          created_at: string
          created_by: string | null
          deleted_at: string | null
          id: string
          is_active: boolean
          last_import_at: string | null
          markup_pct: number
          notes: string | null
          supplier: string
          tenant_id: string
          updated_at: string
          vendor_id: string
        }
        ComputedFields: never
        Insert: {
          account_number?: string | null
          column_map?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          is_active?: boolean
          last_import_at?: string | null
          markup_pct?: number
          notes?: string | null
          supplier: string
          tenant_id: string
          updated_at?: string
          vendor_id: string
        }
        Update: {
          account_number?: string | null
          column_map?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          is_active?: boolean
          last_import_at?: string | null
          markup_pct?: number
          notes?: string | null
          supplier?: string
          tenant_id?: string
          updated_at?: string
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "supplier_connections_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_connections_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_connections_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      support_ticket_attachments: {
        Row: {
          created_at: string
          created_by: string
          id: string
          message_id: string | null
          mime: string
          path: string
          size_bytes: number
          ticket_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          id?: string
          message_id?: string | null
          mime: string
          path: string
          size_bytes: number
          ticket_id: string
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: string
          message_id?: string | null
          mime?: string
          path?: string
          size_bytes?: number
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_ticket_attachments_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "support_ticket_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_ticket_attachments_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      support_ticket_messages: {
        Row: {
          author_id: string
          author_kind: string
          body: string
          created_at: string
          id: string
          ticket_id: string
        }
        ComputedFields: never
        Insert: {
          author_id: string
          author_kind: string
          body: string
          created_at?: string
          id?: string
          ticket_id: string
        }
        Update: {
          author_id?: string
          author_kind?: string
          body?: string
          created_at?: string
          id?: string
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_ticket_messages_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      support_tickets: {
        Row: {
          admin_unread: boolean
          app_version: string | null
          assistant_conversation_id: string | null
          category: string
          created_at: string
          created_by: string
          description: string
          id: string
          last_activity_at: string
          page_url: string | null
          ref: number
          reporter_role: string | null
          reporter_unread: boolean
          resolved_at: string | null
          screen_text: string | null
          severity: string
          source: string
          status: string
          subject: string
          tenant_id: string
          updated_at: string
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          admin_unread?: boolean
          app_version?: string | null
          assistant_conversation_id?: string | null
          category: string
          created_at?: string
          created_by: string
          description: string
          id?: string
          last_activity_at?: string
          page_url?: string | null
          ref?: never
          reporter_role?: string | null
          reporter_unread?: boolean
          resolved_at?: string | null
          screen_text?: string | null
          severity?: string
          source?: string
          status?: string
          subject: string
          tenant_id: string
          updated_at?: string
          user_agent?: string | null
        }
        Update: {
          admin_unread?: boolean
          app_version?: string | null
          assistant_conversation_id?: string | null
          category?: string
          created_at?: string
          created_by?: string
          description?: string
          id?: string
          last_activity_at?: string
          page_url?: string | null
          ref?: never
          reporter_role?: string | null
          reporter_unread?: boolean
          resolved_at?: string | null
          screen_text?: string | null
          severity?: string
          source?: string
          status?: string
          subject?: string
          tenant_id?: string
          updated_at?: string
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "support_tickets_assistant_conversation_id_fkey"
            columns: ["assistant_conversation_id"]
            isOneToOne: false
            referencedRelation: "assistant_conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tax_rates: {
        Row: {
          created_at: string
          created_by: string | null
          deleted_at: string | null
          id: string
          is_active: boolean
          item_cap: number | null
          level: string
          name: string
          rate: number
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          is_active?: boolean
          item_cap?: number | null
          level: string
          name: string
          rate: number
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          is_active?: boolean
          item_cap?: number | null
          level?: string
          name?: string
          rate?: number
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tax_rates_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tax_rates_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenant_addon_items: {
        Row: {
          code: string
          quantity: number
          stripe_price_id: string | null
          stripe_subscription_item_id: string | null
          synced_at: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          code: string
          quantity: number
          stripe_price_id?: string | null
          stripe_subscription_item_id?: string | null
          synced_at?: string
          tenant_id: string
        }
        Update: {
          code?: string
          quantity?: number
          stripe_price_id?: string | null
          stripe_subscription_item_id?: string | null
          synced_at?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tenant_addon_items_code_fkey"
            columns: ["code"]
            isOneToOne: false
            referencedRelation: "billing_addon_prices"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "tenant_addon_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_addon_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenant_billing_settings: {
        Row: {
          billing_enabled: boolean
          created_at: string
          stripe_account_id: string | null
          stripe_charges_enabled: boolean
          stripe_connected_at: string | null
          stripe_details_submitted: boolean
          stripe_payouts_enabled: boolean
          stripe_publishable_key: string | null
          stripe_status_synced_at: string | null
          stripe_terminal_location_id: string | null
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          billing_enabled?: boolean
          created_at?: string
          stripe_account_id?: string | null
          stripe_charges_enabled?: boolean
          stripe_connected_at?: string | null
          stripe_details_submitted?: boolean
          stripe_payouts_enabled?: boolean
          stripe_publishable_key?: string | null
          stripe_status_synced_at?: string | null
          stripe_terminal_location_id?: string | null
          tenant_id: string
          updated_at?: string
        }
        Update: {
          billing_enabled?: boolean
          created_at?: string
          stripe_account_id?: string | null
          stripe_charges_enabled?: boolean
          stripe_connected_at?: string | null
          stripe_details_submitted?: boolean
          stripe_payouts_enabled?: boolean
          stripe_publishable_key?: string | null
          stripe_status_synced_at?: string | null
          stripe_terminal_location_id?: string | null
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tenant_billing_settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_billing_settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenant_business_profile: {
        Row: {
          bank_city: string | null
          bank_name: string | null
          bank_routing: string | null
          bank_state: string | null
          business_description: string | null
          created_at: string
          duns: string | null
          ein: string | null
          email: string | null
          entity_type: string | null
          fax: string | null
          form_answers: NonNullable<Json>
          incorporation_number: string | null
          incorporation_state: string | null
          legal_name: string | null
          mailing_address1: string | null
          mailing_address2: string | null
          mailing_city: string | null
          mailing_state: string | null
          mailing_type: string | null
          mailing_zip: string | null
          naics_code: string | null
          officers: NonNullable<Json>
          phone: string | null
          phone_ext: string | null
          physical_address1: string | null
          physical_address2: string | null
          physical_city: string | null
          physical_same: boolean
          physical_state: string | null
          physical_type: string | null
          physical_zip: string | null
          tenant_id: string
          updated_at: string
          updated_by: string | null
          website: string | null
          year_established: number | null
        }
        ComputedFields: never
        Insert: {
          bank_city?: string | null
          bank_name?: string | null
          bank_routing?: string | null
          bank_state?: string | null
          business_description?: string | null
          created_at?: string
          duns?: string | null
          ein?: string | null
          email?: string | null
          entity_type?: string | null
          fax?: string | null
          form_answers?: NonNullable<Json>
          incorporation_number?: string | null
          incorporation_state?: string | null
          legal_name?: string | null
          mailing_address1?: string | null
          mailing_address2?: string | null
          mailing_city?: string | null
          mailing_state?: string | null
          mailing_type?: string | null
          mailing_zip?: string | null
          naics_code?: string | null
          officers?: NonNullable<Json>
          phone?: string | null
          phone_ext?: string | null
          physical_address1?: string | null
          physical_address2?: string | null
          physical_city?: string | null
          physical_same?: boolean
          physical_state?: string | null
          physical_type?: string | null
          physical_zip?: string | null
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          website?: string | null
          year_established?: number | null
        }
        Update: {
          bank_city?: string | null
          bank_name?: string | null
          bank_routing?: string | null
          bank_state?: string | null
          business_description?: string | null
          created_at?: string
          duns?: string | null
          ein?: string | null
          email?: string | null
          entity_type?: string | null
          fax?: string | null
          form_answers?: NonNullable<Json>
          incorporation_number?: string | null
          incorporation_state?: string | null
          legal_name?: string | null
          mailing_address1?: string | null
          mailing_address2?: string | null
          mailing_city?: string | null
          mailing_state?: string | null
          mailing_type?: string | null
          mailing_zip?: string | null
          naics_code?: string | null
          officers?: NonNullable<Json>
          phone?: string | null
          phone_ext?: string | null
          physical_address1?: string | null
          physical_address2?: string | null
          physical_city?: string | null
          physical_same?: boolean
          physical_state?: string | null
          physical_type?: string | null
          physical_zip?: string | null
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          website?: string | null
          year_established?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "tenant_business_profile_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_business_profile_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenant_counters: {
        Row: {
          counter_name: string
          last_value: number
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          counter_name: string
          last_value?: number
          tenant_id: string
          updated_at?: string
        }
        Update: {
          counter_name?: string
          last_value?: number
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tenant_counters_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_counters_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenant_ebay_credentials: {
        Row: {
          access_token_expires_at: string | null
          connected_at: string | null
          created_at: string
          disconnected_at: string | null
          ebay_user_id: string | null
          environment: Database["public"]["Enums"]["ebay_environment"]
          fulfillment_policy_id: string | null
          merchant_location_key: string | null
          payment_policy_id: string | null
          refresh_token_expires_at: string | null
          return_policy_id: string | null
          site_id: string
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          access_token_expires_at?: string | null
          connected_at?: string | null
          created_at?: string
          disconnected_at?: string | null
          ebay_user_id?: string | null
          environment?: Database["public"]["Enums"]["ebay_environment"]
          fulfillment_policy_id?: string | null
          merchant_location_key?: string | null
          payment_policy_id?: string | null
          refresh_token_expires_at?: string | null
          return_policy_id?: string | null
          site_id?: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          access_token_expires_at?: string | null
          connected_at?: string | null
          created_at?: string
          disconnected_at?: string | null
          ebay_user_id?: string | null
          environment?: Database["public"]["Enums"]["ebay_environment"]
          fulfillment_policy_id?: string | null
          merchant_location_key?: string | null
          payment_policy_id?: string | null
          refresh_token_expires_at?: string | null
          return_policy_id?: string | null
          site_id?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tenant_ebay_credentials_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_ebay_credentials_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenant_google_reviews: {
        Row: {
          fetched_at: string
          last_error: string | null
          last_error_at: string | null
          payload: NonNullable<Json>
          place_id: string
          quota_calls_used: number
          quota_window_start: string | null
          rating: number | null
          tenant_id: string
          total_review_count: number | null
        }
        ComputedFields: never
        Insert: {
          fetched_at: string
          last_error?: string | null
          last_error_at?: string | null
          payload: NonNullable<Json>
          place_id: string
          quota_calls_used?: number
          quota_window_start?: string | null
          rating?: number | null
          tenant_id: string
          total_review_count?: number | null
        }
        Update: {
          fetched_at?: string
          last_error?: string | null
          last_error_at?: string | null
          payload?: NonNullable<Json>
          place_id?: string
          quota_calls_used?: number
          quota_window_start?: string | null
          rating?: number | null
          tenant_id?: string
          total_review_count?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "tenant_google_reviews_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_google_reviews_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenant_loan_rates: {
        Row: {
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          is_active: boolean
          is_default: boolean
          label: string
          min_monthly_charge: number | null
          rate_monthly: number
          sort_order: number
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_active?: boolean
          is_default?: boolean
          label: string
          min_monthly_charge?: number | null
          rate_monthly: number
          sort_order?: number
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_active?: boolean
          is_default?: boolean
          label?: string
          min_monthly_charge?: number | null
          rate_monthly?: number
          sort_order?: number
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tenant_loan_rates_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_loan_rates_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenant_secrets: {
        Row: {
          created_at: string
          id: string
          kind: string
          tenant_id: string
          updated_at: string
          vault_secret_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind: string
          tenant_id: string
          updated_at?: string
          vault_secret_id: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          tenant_id?: string
          updated_at?: string
          vault_secret_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tenant_secrets_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_secrets_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenant_subscriptions: {
        Row: {
          billing_cycle: Database["public"]["Enums"]["billing_cycle"]
          cancel_at_period_end: boolean
          cancel_reason: string | null
          cancelled_at: string | null
          created_at: string
          current_period_end: string | null
          current_period_start: string | null
          internal_notes: string | null
          last_invoice_amount_cents: number | null
          last_invoice_id: string | null
          last_invoice_paid_at: string | null
          next_invoice_amount_cents: number | null
          next_invoice_due_at: string | null
          plan_id: string
          promo_price: boolean
          status: Database["public"]["Enums"]["subscription_status"]
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          tenant_id: string
          trial_ends_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          billing_cycle?: Database["public"]["Enums"]["billing_cycle"]
          cancel_at_period_end?: boolean
          cancel_reason?: string | null
          cancelled_at?: string | null
          created_at?: string
          current_period_end?: string | null
          current_period_start?: string | null
          internal_notes?: string | null
          last_invoice_amount_cents?: number | null
          last_invoice_id?: string | null
          last_invoice_paid_at?: string | null
          next_invoice_amount_cents?: number | null
          next_invoice_due_at?: string | null
          plan_id: string
          promo_price?: boolean
          status?: Database["public"]["Enums"]["subscription_status"]
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          tenant_id: string
          trial_ends_at?: string | null
          updated_at?: string
        }
        Update: {
          billing_cycle?: Database["public"]["Enums"]["billing_cycle"]
          cancel_at_period_end?: boolean
          cancel_reason?: string | null
          cancelled_at?: string | null
          created_at?: string
          current_period_end?: string | null
          current_period_start?: string | null
          internal_notes?: string | null
          last_invoice_amount_cents?: number | null
          last_invoice_id?: string | null
          last_invoice_paid_at?: string | null
          next_invoice_amount_cents?: number | null
          next_invoice_due_at?: string | null
          plan_id?: string
          promo_price?: boolean
          status?: Database["public"]["Enums"]["subscription_status"]
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          tenant_id?: string
          trial_ends_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tenant_subscriptions_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "subscription_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_subscriptions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_subscriptions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenants: {
        Row: {
          address: string | null
          agency_store_id: string | null
          city: string | null
          clienteling_enabled_at: string | null
          clienteling_on_since: string | null
          created_at: string
          custom_domain: string | null
          custom_domain_token: string | null
          custom_domain_verified_at: string | null
          dba: string | null
          default_currency: string
          deleted_at: string | null
          deleted_by: string | null
          deleted_reason: string | null
          email: string | null
          ffl_expires_on: string | null
          ffl_license_type: string | null
          ffl_number: string | null
          has_assistant: boolean
          has_clienteling: boolean
          has_firearms: boolean
          has_pawn: boolean
          has_phone_system: boolean
          has_repair: boolean
          has_retail: boolean
          has_shipping_labels: boolean
          has_social_posting: boolean
          has_voice_answering: boolean
          id: string
          is_active: boolean
          jurisdiction_code: string | null
          license_key: string | null
          logo_path: string | null
          logo_url: string | null
          menu_hidden_links: string[]
          menu_layout: Json | null
          menu_style: Json | null
          name: string
          notes: string | null
          parent_tenant_id: string | null
          phone: string | null
          police_report_format: Database["public"]["Enums"]["police_report_format"]
          promo_price: boolean
          promo_price_set_at: string | null
          promo_price_set_by: string | null
          promo_reminded_at: string | null
          promo_review_capterra_at: string | null
          promo_review_capterra_by: string | null
          promo_review_website_at: string | null
          promo_review_website_by: string | null
          promo_started_at: string | null
          public_about: string | null
          public_catalog_enabled: boolean
          public_hours: Json | null
          public_landing_enabled: boolean
          public_slug: string | null
          retell_agent_id: string | null
          retell_number: string | null
          retell_profile: Json | null
          retell_profile_updated_at: string | null
          retell_profile_updated_by: string | null
          retell_prompt: string | null
          retell_pushed_at: string | null
          retell_transfer_number: string | null
          retell_transfer_schedule: NonNullable<Json>
          ringcentral_client_id: string | null
          ringcentral_identity: string | null
          ringcentral_subscription_expires_at: string | null
          ringcentral_subscription_id: string | null
          settings_hidden_cards: string[]
          share_market_data: boolean
          state: string | null
          store_type_follows_plan: boolean
          store_type_id: string | null
          storefront_sandbox: boolean
          tenant_type: Database["public"]["Enums"]["tenant_type"]
          text_credit_low_notified_at: string | null
          text_credit_low_threshold: number | null
          timezone: string
          updated_at: string
          website_billing_comp: boolean
          website_billing_comp_at: string | null
          website_billing_comp_by: string | null
          website_billing_comp_reason: string | null
          zip: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          agency_store_id?: string | null
          city?: string | null
          clienteling_enabled_at?: string | null
          clienteling_on_since?: string | null
          created_at?: string
          custom_domain?: string | null
          custom_domain_token?: string | null
          custom_domain_verified_at?: string | null
          dba?: string | null
          default_currency?: string
          deleted_at?: string | null
          deleted_by?: string | null
          deleted_reason?: string | null
          email?: string | null
          ffl_expires_on?: string | null
          ffl_license_type?: string | null
          ffl_number?: string | null
          has_assistant?: boolean
          has_clienteling?: boolean
          has_firearms?: boolean
          has_pawn?: boolean
          has_phone_system?: boolean
          has_repair?: boolean
          has_retail?: boolean
          has_shipping_labels?: boolean
          has_social_posting?: boolean
          has_voice_answering?: boolean
          id?: string
          is_active?: boolean
          jurisdiction_code?: string | null
          license_key?: string | null
          logo_path?: string | null
          logo_url?: string | null
          menu_hidden_links?: string[]
          menu_layout?: Json | null
          menu_style?: Json | null
          name: string
          notes?: string | null
          parent_tenant_id?: string | null
          phone?: string | null
          police_report_format?: Database["public"]["Enums"]["police_report_format"]
          promo_price?: boolean
          promo_price_set_at?: string | null
          promo_price_set_by?: string | null
          promo_reminded_at?: string | null
          promo_review_capterra_at?: string | null
          promo_review_capterra_by?: string | null
          promo_review_website_at?: string | null
          promo_review_website_by?: string | null
          promo_started_at?: string | null
          public_about?: string | null
          public_catalog_enabled?: boolean
          public_hours?: Json | null
          public_landing_enabled?: boolean
          public_slug?: string | null
          retell_agent_id?: string | null
          retell_number?: string | null
          retell_profile?: Json | null
          retell_profile_updated_at?: string | null
          retell_profile_updated_by?: string | null
          retell_prompt?: string | null
          retell_pushed_at?: string | null
          retell_transfer_number?: string | null
          retell_transfer_schedule?: NonNullable<Json>
          ringcentral_client_id?: string | null
          ringcentral_identity?: string | null
          ringcentral_subscription_expires_at?: string | null
          ringcentral_subscription_id?: string | null
          settings_hidden_cards?: string[]
          share_market_data?: boolean
          state?: string | null
          store_type_follows_plan?: boolean
          store_type_id?: string | null
          storefront_sandbox?: boolean
          tenant_type?: Database["public"]["Enums"]["tenant_type"]
          text_credit_low_notified_at?: string | null
          text_credit_low_threshold?: number | null
          timezone?: string
          updated_at?: string
          website_billing_comp?: boolean
          website_billing_comp_at?: string | null
          website_billing_comp_by?: string | null
          website_billing_comp_reason?: string | null
          zip?: string | null
        }
        Update: {
          address?: string | null
          agency_store_id?: string | null
          city?: string | null
          clienteling_enabled_at?: string | null
          clienteling_on_since?: string | null
          created_at?: string
          custom_domain?: string | null
          custom_domain_token?: string | null
          custom_domain_verified_at?: string | null
          dba?: string | null
          default_currency?: string
          deleted_at?: string | null
          deleted_by?: string | null
          deleted_reason?: string | null
          email?: string | null
          ffl_expires_on?: string | null
          ffl_license_type?: string | null
          ffl_number?: string | null
          has_assistant?: boolean
          has_clienteling?: boolean
          has_firearms?: boolean
          has_pawn?: boolean
          has_phone_system?: boolean
          has_repair?: boolean
          has_retail?: boolean
          has_shipping_labels?: boolean
          has_social_posting?: boolean
          has_voice_answering?: boolean
          id?: string
          is_active?: boolean
          jurisdiction_code?: string | null
          license_key?: string | null
          logo_path?: string | null
          logo_url?: string | null
          menu_hidden_links?: string[]
          menu_layout?: Json | null
          menu_style?: Json | null
          name?: string
          notes?: string | null
          parent_tenant_id?: string | null
          phone?: string | null
          police_report_format?: Database["public"]["Enums"]["police_report_format"]
          promo_price?: boolean
          promo_price_set_at?: string | null
          promo_price_set_by?: string | null
          promo_reminded_at?: string | null
          promo_review_capterra_at?: string | null
          promo_review_capterra_by?: string | null
          promo_review_website_at?: string | null
          promo_review_website_by?: string | null
          promo_started_at?: string | null
          public_about?: string | null
          public_catalog_enabled?: boolean
          public_hours?: Json | null
          public_landing_enabled?: boolean
          public_slug?: string | null
          retell_agent_id?: string | null
          retell_number?: string | null
          retell_profile?: Json | null
          retell_profile_updated_at?: string | null
          retell_profile_updated_by?: string | null
          retell_prompt?: string | null
          retell_pushed_at?: string | null
          retell_transfer_number?: string | null
          retell_transfer_schedule?: NonNullable<Json>
          ringcentral_client_id?: string | null
          ringcentral_identity?: string | null
          ringcentral_subscription_expires_at?: string | null
          ringcentral_subscription_id?: string | null
          settings_hidden_cards?: string[]
          share_market_data?: boolean
          state?: string | null
          store_type_follows_plan?: boolean
          store_type_id?: string | null
          storefront_sandbox?: boolean
          tenant_type?: Database["public"]["Enums"]["tenant_type"]
          text_credit_low_notified_at?: string | null
          text_credit_low_threshold?: number | null
          timezone?: string
          updated_at?: string
          website_billing_comp?: boolean
          website_billing_comp_at?: string | null
          website_billing_comp_by?: string | null
          website_billing_comp_reason?: string | null
          zip?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tenants_jurisdiction_code_fkey"
            columns: ["jurisdiction_code"]
            isOneToOne: false
            referencedRelation: "jurisdictions"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "tenants_parent_tenant_id_fkey"
            columns: ["parent_tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenants_parent_tenant_id_fkey"
            columns: ["parent_tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenants_store_type_id_fkey"
            columns: ["store_type_id"]
            isOneToOne: false
            referencedRelation: "store_types"
            referencedColumns: ["id"]
          },
        ]
      }
      text_campaign_recipients: {
        Row: {
          attempts: number
          campaign_id: string
          charged: number | null
          cost_checked_at: string | null
          created_at: string
          customer_id: string
          error: string | null
          id: string
          language: string
          lease_until: string | null
          message_log_id: string | null
          parts: number | null
          phone: string
          phone_key: string
          sent_at: string | null
          skip_reason: string | null
          status: string
          tenant_id: string
          twilio_parts: number | null
          twilio_price: number | null
          twilio_status: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          campaign_id: string
          charged?: number | null
          cost_checked_at?: string | null
          created_at?: string
          customer_id: string
          error?: string | null
          id?: string
          language: string
          lease_until?: string | null
          message_log_id?: string | null
          parts?: number | null
          phone: string
          phone_key: string
          sent_at?: string | null
          skip_reason?: string | null
          status?: string
          tenant_id: string
          twilio_parts?: number | null
          twilio_price?: number | null
          twilio_status?: string | null
          updated_at?: string
        }
        Update: {
          attempts?: number
          campaign_id?: string
          charged?: number | null
          cost_checked_at?: string | null
          created_at?: string
          customer_id?: string
          error?: string | null
          id?: string
          language?: string
          lease_until?: string | null
          message_log_id?: string | null
          parts?: number | null
          phone?: string
          phone_key?: string
          sent_at?: string | null
          skip_reason?: string | null
          status?: string
          tenant_id?: string
          twilio_parts?: number | null
          twilio_price?: number | null
          twilio_status?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "text_campaign_recipients_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "text_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "text_campaign_recipients_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "text_campaign_recipients_message_log_id_fkey"
            columns: ["message_log_id"]
            isOneToOne: false
            referencedRelation: "message_log"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "text_campaign_recipients_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "text_campaign_recipients_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      text_campaign_templates: {
        Row: {
          body_en: string
          body_es: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          id: string
          name: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          body_en: string
          body_es?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          name: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          body_en?: string
          body_es?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          name?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "text_campaign_templates_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "text_campaign_templates_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      text_campaigns: {
        Row: {
          audience: Json | null
          audience_built_at: string | null
          body_en: string
          body_es: string | null
          created_at: string
          created_by: string | null
          finished_at: string | null
          id: string
          name: string
          parts_en: number
          parts_es: number | null
          paused_reason: string | null
          rate_per_part: number | null
          started_at: string | null
          started_by: string | null
          status: string
          stopped_at: string | null
          stopped_by: string | null
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          audience?: Json | null
          audience_built_at?: string | null
          body_en: string
          body_es?: string | null
          created_at?: string
          created_by?: string | null
          finished_at?: string | null
          id?: string
          name: string
          parts_en: number
          parts_es?: number | null
          paused_reason?: string | null
          rate_per_part?: number | null
          started_at?: string | null
          started_by?: string | null
          status?: string
          stopped_at?: string | null
          stopped_by?: string | null
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          audience?: Json | null
          audience_built_at?: string | null
          body_en?: string
          body_es?: string | null
          created_at?: string
          created_by?: string | null
          finished_at?: string | null
          id?: string
          name?: string
          parts_en?: number
          parts_es?: number | null
          paused_reason?: string | null
          rate_per_part?: number | null
          started_at?: string | null
          started_by?: string | null
          status?: string
          stopped_at?: string | null
          stopped_by?: string | null
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "text_campaigns_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "text_campaigns_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      text_cost_days: {
        Row: {
          carrier_fees: number | null
          checked_at: string
          day: string
          outbound_count: number | null
          outbound_count_unit: string | null
          outbound_price: number | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          carrier_fees?: number | null
          checked_at?: string
          day: string
          outbound_count?: number | null
          outbound_count_unit?: string | null
          outbound_price?: number | null
          tenant_id: string
        }
        Update: {
          carrier_fees?: number | null
          checked_at?: string
          day?: string
          outbound_count?: number | null
          outbound_count_unit?: string | null
          outbound_price?: number | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "text_cost_days_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "text_cost_days_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      text_credit_entries: {
        Row: {
          amount: number
          campaign_id: string | null
          created_at: string
          created_by: string | null
          id: string
          kind: string
          note: string | null
          parts: number | null
          rate: number | null
          recipient_id: string | null
          stripe_payment_intent: string | null
          stripe_session_id: string | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          campaign_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          kind: string
          note?: string | null
          parts?: number | null
          rate?: number | null
          recipient_id?: string | null
          stripe_payment_intent?: string | null
          stripe_session_id?: string | null
          tenant_id: string
        }
        Update: {
          amount?: number
          campaign_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          note?: string | null
          parts?: number | null
          rate?: number | null
          recipient_id?: string | null
          stripe_payment_intent?: string | null
          stripe_session_id?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "text_credit_entries_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "text_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "text_credit_entries_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "text_campaign_recipients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "text_credit_entries_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "text_credit_entries_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      text_inbox_messages: {
        Row: {
          body: string
          channel: string
          customer_id: string | null
          from_number: string
          id: string
          media_count: number
          opt_word: string | null
          phone_key: string
          read_at: string | null
          read_by: string | null
          received_at: string
          tenant_id: string
          to_number: string
          twilio_sid: string | null
          wamid: string | null
        }
        ComputedFields: never
        Insert: {
          body: string
          channel?: string
          customer_id?: string | null
          from_number: string
          id?: string
          media_count?: number
          opt_word?: string | null
          phone_key: string
          read_at?: string | null
          read_by?: string | null
          received_at?: string
          tenant_id: string
          to_number: string
          twilio_sid?: string | null
          wamid?: string | null
        }
        Update: {
          body?: string
          channel?: string
          customer_id?: string | null
          from_number?: string
          id?: string
          media_count?: number
          opt_word?: string | null
          phone_key?: string
          read_at?: string | null
          read_by?: string | null
          received_at?: string
          tenant_id?: string
          to_number?: string
          twilio_sid?: string | null
          wamid?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "text_inbox_messages_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "text_inbox_messages_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "text_inbox_messages_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      texting_setups: {
        Row: {
          address_document_sid: string | null
          address_sid: string | null
          api_key_sid: string | null
          brand_registration_sid: string | null
          brand_status: string | null
          business_info_sid: string | null
          campaign_sid: string | null
          campaign_status: string | null
          created_at: string
          created_by: string | null
          current_step: string | null
          customer_profile_sid: string | null
          id: string
          last_error: string | null
          last_error_at: string | null
          lease_until: string | null
          marketing_campaign_sid: string | null
          marketing_campaign_status: string | null
          marketing_failed_campaigns: NonNullable<Json>
          marketing_last_error: string | null
          marketing_last_error_at: string | null
          marketing_lease_until: string | null
          marketing_number: string | null
          marketing_number_sid: string | null
          marketing_review: Json | null
          marketing_reviewed_at: string | null
          marketing_service_sid: string | null
          marketing_status: string
          marketing_steps_done: string[]
          marketing_submitted_at: string | null
          marketing_submitted_by: string | null
          messaging_profile_sid: string | null
          messaging_service_sid: string | null
          number_mode: string | null
          number_previous: Json | null
          phone_number: string | null
          phone_number_sid: string | null
          rep1_sid: string | null
          rep2_sid: string | null
          review: Json | null
          reviewed_at: string | null
          sending_previous: Json | null
          sending_switched_at: string | null
          sending_switched_by: string | null
          status: string
          steps_done: string[]
          subaccount_sid: string | null
          submitted_at: string | null
          submitted_by: string | null
          tenant_id: string
          trust_product_sid: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          address_document_sid?: string | null
          address_sid?: string | null
          api_key_sid?: string | null
          brand_registration_sid?: string | null
          brand_status?: string | null
          business_info_sid?: string | null
          campaign_sid?: string | null
          campaign_status?: string | null
          created_at?: string
          created_by?: string | null
          current_step?: string | null
          customer_profile_sid?: string | null
          id?: string
          last_error?: string | null
          last_error_at?: string | null
          lease_until?: string | null
          marketing_campaign_sid?: string | null
          marketing_campaign_status?: string | null
          marketing_failed_campaigns?: NonNullable<Json>
          marketing_last_error?: string | null
          marketing_last_error_at?: string | null
          marketing_lease_until?: string | null
          marketing_number?: string | null
          marketing_number_sid?: string | null
          marketing_review?: Json | null
          marketing_reviewed_at?: string | null
          marketing_service_sid?: string | null
          marketing_status?: string
          marketing_steps_done?: string[]
          marketing_submitted_at?: string | null
          marketing_submitted_by?: string | null
          messaging_profile_sid?: string | null
          messaging_service_sid?: string | null
          number_mode?: string | null
          number_previous?: Json | null
          phone_number?: string | null
          phone_number_sid?: string | null
          rep1_sid?: string | null
          rep2_sid?: string | null
          review?: Json | null
          reviewed_at?: string | null
          sending_previous?: Json | null
          sending_switched_at?: string | null
          sending_switched_by?: string | null
          status?: string
          steps_done?: string[]
          subaccount_sid?: string | null
          submitted_at?: string | null
          submitted_by?: string | null
          tenant_id: string
          trust_product_sid?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          address_document_sid?: string | null
          address_sid?: string | null
          api_key_sid?: string | null
          brand_registration_sid?: string | null
          brand_status?: string | null
          business_info_sid?: string | null
          campaign_sid?: string | null
          campaign_status?: string | null
          created_at?: string
          created_by?: string | null
          current_step?: string | null
          customer_profile_sid?: string | null
          id?: string
          last_error?: string | null
          last_error_at?: string | null
          lease_until?: string | null
          marketing_campaign_sid?: string | null
          marketing_campaign_status?: string | null
          marketing_failed_campaigns?: NonNullable<Json>
          marketing_last_error?: string | null
          marketing_last_error_at?: string | null
          marketing_lease_until?: string | null
          marketing_number?: string | null
          marketing_number_sid?: string | null
          marketing_review?: Json | null
          marketing_reviewed_at?: string | null
          marketing_service_sid?: string | null
          marketing_status?: string
          marketing_steps_done?: string[]
          marketing_submitted_at?: string | null
          marketing_submitted_by?: string | null
          messaging_profile_sid?: string | null
          messaging_service_sid?: string | null
          number_mode?: string | null
          number_previous?: Json | null
          phone_number?: string | null
          phone_number_sid?: string | null
          rep1_sid?: string | null
          rep2_sid?: string | null
          review?: Json | null
          reviewed_at?: string | null
          sending_previous?: Json | null
          sending_switched_at?: string | null
          sending_switched_by?: string | null
          status?: string
          steps_done?: string[]
          subaccount_sid?: string | null
          submitted_at?: string | null
          submitted_by?: string | null
          tenant_id?: string
          trust_product_sid?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "texting_setups_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "texting_setups_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      time_shift_changes: {
        Row: {
          changed_by: string | null
          created_at: string
          id: string
          kind: string
          new_values: Json | null
          old_values: Json | null
          reason: string
          shift_id: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          changed_by?: string | null
          created_at?: string
          id?: string
          kind: string
          new_values?: Json | null
          old_values?: Json | null
          reason: string
          shift_id: string
          tenant_id: string
        }
        Update: {
          changed_by?: string | null
          created_at?: string
          id?: string
          kind?: string
          new_values?: Json | null
          old_values?: Json | null
          reason?: string
          shift_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "time_shift_changes_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "time_shifts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_shift_changes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_shift_changes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      time_shifts: {
        Row: {
          clock_in_at: string
          clock_out_at: string | null
          created_at: string
          id: string
          in_by: string | null
          in_method: string
          out_by: string | null
          out_method: string | null
          tenant_id: string
          user_id: string
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        ComputedFields: never
        Insert: {
          clock_in_at: string
          clock_out_at?: string | null
          created_at?: string
          id?: string
          in_by?: string | null
          in_method: string
          out_by?: string | null
          out_method?: string | null
          tenant_id: string
          user_id: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          clock_in_at?: string
          clock_out_at?: string | null
          created_at?: string
          id?: string
          in_by?: string | null
          in_method?: string
          out_by?: string | null
          out_method?: string | null
          tenant_id?: string
          user_id?: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "time_shifts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_shifts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tutorial_videos: {
        Row: {
          created_at: string
          created_by: string | null
          deleted_at: string | null
          description_en: string | null
          description_es: string | null
          id: string
          is_published: boolean
          sort_order: number
          title_en: string
          title_es: string | null
          topic: string
          updated_at: string
          youtube_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          description_en?: string | null
          description_es?: string | null
          id?: string
          is_published?: boolean
          sort_order?: number
          title_en: string
          title_es?: string | null
          topic: string
          updated_at?: string
          youtube_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          description_en?: string | null
          description_es?: string | null
          id?: string
          is_published?: boolean
          sort_order?: number
          title_en?: string
          title_es?: string | null
          topic?: string
          updated_at?: string
          youtube_id?: string
        }
        Relationships: []
      }
      user_settings: {
        Row: {
          created_at: string
          default_date_range: string | null
          id: string
          language: string
          notify_email: boolean
          notify_sms: boolean
          notify_whatsapp: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          default_date_range?: string | null
          id?: string
          language?: string
          notify_email?: boolean
          notify_sms?: boolean
          notify_whatsapp?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          default_date_range?: string | null
          id?: string
          language?: string
          notify_email?: boolean
          notify_sms?: boolean
          notify_whatsapp?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_tenants: {
        Row: {
          created_at: string
          extra_permissions: string[]
          id: string
          is_active: boolean
          permissions: Json | null
          quick_intake_only: boolean
          role: Database["public"]["Enums"]["tenant_role"]
          several_devices: boolean
          shop_role_id: string | null
          tenant_id: string
          user_id: string
          website_wishes_seen_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          extra_permissions?: string[]
          id?: string
          is_active?: boolean
          permissions?: Json | null
          quick_intake_only?: boolean
          role?: Database["public"]["Enums"]["tenant_role"]
          several_devices?: boolean
          shop_role_id?: string | null
          tenant_id: string
          user_id: string
          website_wishes_seen_at?: string
        }
        Update: {
          created_at?: string
          extra_permissions?: string[]
          id?: string
          is_active?: boolean
          permissions?: Json | null
          quick_intake_only?: boolean
          role?: Database["public"]["Enums"]["tenant_role"]
          several_devices?: boolean
          shop_role_id?: string | null
          tenant_id?: string
          user_id?: string
          website_wishes_seen_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_tenants_shop_role_id_fkey"
            columns: ["shop_role_id"]
            isOneToOne: false
            referencedRelation: "shop_roles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_tenants_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_tenants_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_payment_allocations: {
        Row: {
          amount: number
          created_at: string
          id: string
          payment_id: string
          receipt_id: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          id?: string
          payment_id: string
          receipt_id: string
          tenant_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          payment_id?: string
          receipt_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_payment_allocations_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "vendor_payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_payment_allocations_receipt_id_fkey"
            columns: ["receipt_id"]
            isOneToOne: false
            referencedRelation: "inventory_receipts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_payment_allocations_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_payment_allocations_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_payments: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          from_drawer: boolean
          id: string
          method: string
          notes: string | null
          paid_on: string
          payment_number: string
          reference: string | null
          tenant_id: string
          vendor_id: string
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          from_drawer?: boolean
          id?: string
          method: string
          notes?: string | null
          paid_on: string
          payment_number: string
          reference?: string | null
          tenant_id: string
          vendor_id: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          from_drawer?: boolean
          id?: string
          method?: string
          notes?: string | null
          paid_on?: string
          payment_number?: string
          reference?: string | null
          tenant_id?: string
          vendor_id?: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "vendor_payments_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_payments_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_payments_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      vendors: {
        Row: {
          contact_name: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          email: string | null
          id: string
          is_active: boolean
          is_repair_workshop: boolean
          memo_net_days: number | null
          memo_terms: string
          name: string
          notes: string | null
          partner_tenant_id: string | null
          phone: string | null
          tenant_id: string
          updated_at: string
          workshop_net_days: number | null
          workshop_turnaround_days: number | null
        }
        ComputedFields: never
        Insert: {
          contact_name?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          email?: string | null
          id?: string
          is_active?: boolean
          is_repair_workshop?: boolean
          memo_net_days?: number | null
          memo_terms?: string
          name: string
          notes?: string | null
          partner_tenant_id?: string | null
          phone?: string | null
          tenant_id: string
          updated_at?: string
          workshop_net_days?: number | null
          workshop_turnaround_days?: number | null
        }
        Update: {
          contact_name?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          email?: string | null
          id?: string
          is_active?: boolean
          is_repair_workshop?: boolean
          memo_net_days?: number | null
          memo_terms?: string
          name?: string
          notes?: string | null
          partner_tenant_id?: string | null
          phone?: string | null
          tenant_id?: string
          updated_at?: string
          workshop_net_days?: number | null
          workshop_turnaround_days?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "vendors_partner_tenant_id_fkey"
            columns: ["partner_tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendors_partner_tenant_id_fkey"
            columns: ["partner_tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendors_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendors_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      watch_models: {
        Row: {
          brand: string
          created_at: string
          created_by: string | null
          deleted_at: string | null
          est_value_max: number
          est_value_min: number
          id: string
          model: string
          nickname: string | null
          notes: string | null
          reference_no: string | null
          updated_at: string
          updated_by: string | null
          year_end: number | null
          year_start: number | null
        }
        ComputedFields: never
        Insert: {
          brand: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          est_value_max: number
          est_value_min: number
          id?: string
          model: string
          nickname?: string | null
          notes?: string | null
          reference_no?: string | null
          updated_at?: string
          updated_by?: string | null
          year_end?: number | null
          year_start?: number | null
        }
        Update: {
          brand?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          est_value_max?: number
          est_value_min?: number
          id?: string
          model?: string
          nickname?: string | null
          notes?: string | null
          reference_no?: string | null
          updated_at?: string
          updated_by?: string | null
          year_end?: number | null
          year_start?: number | null
        }
        Relationships: []
      }
      whatsapp_connections: {
        Row: {
          business_account_id: string | null
          connected_at: string | null
          created_at: string
          display_phone_number: string | null
          kapso_customer_id: string | null
          last_error: string | null
          phone_number_id: string | null
          setup_link_expires_at: string | null
          setup_link_id: string | null
          setup_link_url: string | null
          status: string
          templates: NonNullable<Json>
          templates_checked_at: string | null
          tenant_id: string
          updated_at: string
          verified_name: string | null
          webhook_id: string | null
          whatsapp_first: boolean
        }
        ComputedFields: never
        Insert: {
          business_account_id?: string | null
          connected_at?: string | null
          created_at?: string
          display_phone_number?: string | null
          kapso_customer_id?: string | null
          last_error?: string | null
          phone_number_id?: string | null
          setup_link_expires_at?: string | null
          setup_link_id?: string | null
          setup_link_url?: string | null
          status?: string
          templates?: NonNullable<Json>
          templates_checked_at?: string | null
          tenant_id: string
          updated_at?: string
          verified_name?: string | null
          webhook_id?: string | null
          whatsapp_first?: boolean
        }
        Update: {
          business_account_id?: string | null
          connected_at?: string | null
          created_at?: string
          display_phone_number?: string | null
          kapso_customer_id?: string | null
          last_error?: string | null
          phone_number_id?: string | null
          setup_link_expires_at?: string | null
          setup_link_id?: string | null
          setup_link_url?: string | null
          status?: string
          templates?: NonNullable<Json>
          templates_checked_at?: string | null
          tenant_id?: string
          updated_at?: string
          verified_name?: string | null
          webhook_id?: string | null
          whatsapp_first?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_connections_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_connections_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_sends: {
        Row: {
          created_at: string
          error_code: number | null
          error_text: string | null
          fallback: Json | null
          fallback_sent_at: string | null
          id: string
          message_log_id: string | null
          phone_key: string
          status: string
          template_name: string | null
          tenant_id: string
          updated_at: string
          wamid: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error_code?: number | null
          error_text?: string | null
          fallback?: Json | null
          fallback_sent_at?: string | null
          id?: string
          message_log_id?: string | null
          phone_key: string
          status?: string
          template_name?: string | null
          tenant_id: string
          updated_at?: string
          wamid: string
        }
        Update: {
          created_at?: string
          error_code?: number | null
          error_text?: string | null
          fallback?: Json | null
          fallback_sent_at?: string | null
          id?: string
          message_log_id?: string | null
          phone_key?: string
          status?: string
          template_name?: string | null
          tenant_id?: string
          updated_at?: string
          wamid?: string
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_sends_message_log_id_fkey"
            columns: ["message_log_id"]
            isOneToOne: false
            referencedRelation: "message_log"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_sends_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_sends_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      xpawn_import_events: {
        Row: {
          amount: number | null
          event_type: string
          fees_paid: number
          interest_paid: number
          legacy_ref: string
          new_due_date: string | null
          notes: string | null
          occurred_at: string
          payment_method: string | null
          principal_paid: number
          run_id: string
          ticket_key: number
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          event_type: string
          fees_paid: number
          interest_paid: number
          legacy_ref: string
          new_due_date?: string | null
          notes?: string | null
          occurred_at: string
          payment_method?: string | null
          principal_paid: number
          run_id: string
          ticket_key: number
        }
        Update: {
          amount?: number | null
          event_type?: string
          fees_paid?: number
          interest_paid?: number
          legacy_ref?: string
          new_due_date?: string | null
          notes?: string | null
          occurred_at?: string
          payment_method?: string | null
          principal_paid?: number
          run_id?: string
          ticket_key?: number
        }
        Relationships: [
          {
            foreignKeyName: "xpawn_import_events_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "xpawn_import_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      xpawn_import_items: {
        Row: {
          category: string
          color: string | null
          created_at: string | null
          description: string
          electronic_brand: string | null
          electronic_model: string | null
          electronic_serial: string | null
          est_value: number
          firearm_action_type: string | null
          firearm_caliber: string | null
          firearm_finish: string | null
          firearm_make: string | null
          firearm_model: string | null
          firearm_serial_number: string | null
          firearm_type: string | null
          gemstone_description: string | null
          jewelry_size: string | null
          karat: number | null
          legacy_key: number
          metal_type: string | null
          pawn_category_slug: string | null
          pawn_subcategory_slug: string | null
          position: number
          run_id: string
          ticket_key: number
          tool_brand: string | null
          tool_model: string | null
          unique_marks: string | null
          weight_grams: number | null
        }
        ComputedFields: never
        Insert: {
          category: string
          color?: string | null
          created_at?: string | null
          description: string
          electronic_brand?: string | null
          electronic_model?: string | null
          electronic_serial?: string | null
          est_value: number
          firearm_action_type?: string | null
          firearm_caliber?: string | null
          firearm_finish?: string | null
          firearm_make?: string | null
          firearm_model?: string | null
          firearm_serial_number?: string | null
          firearm_type?: string | null
          gemstone_description?: string | null
          jewelry_size?: string | null
          karat?: number | null
          legacy_key: number
          metal_type?: string | null
          pawn_category_slug?: string | null
          pawn_subcategory_slug?: string | null
          position: number
          run_id: string
          ticket_key: number
          tool_brand?: string | null
          tool_model?: string | null
          unique_marks?: string | null
          weight_grams?: number | null
        }
        Update: {
          category?: string
          color?: string | null
          created_at?: string | null
          description?: string
          electronic_brand?: string | null
          electronic_model?: string | null
          electronic_serial?: string | null
          est_value?: number
          firearm_action_type?: string | null
          firearm_caliber?: string | null
          firearm_finish?: string | null
          firearm_make?: string | null
          firearm_model?: string | null
          firearm_serial_number?: string | null
          firearm_type?: string | null
          gemstone_description?: string | null
          jewelry_size?: string | null
          karat?: number | null
          legacy_key?: number
          metal_type?: string | null
          pawn_category_slug?: string | null
          pawn_subcategory_slug?: string | null
          position?: number
          run_id?: string
          ticket_key?: number
          tool_brand?: string | null
          tool_model?: string | null
          unique_marks?: string | null
          weight_grams?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "xpawn_import_items_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "xpawn_import_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      xpawn_import_loans: {
        Row: {
          action: string | null
          created_at: string
          current_status: string | null
          customer_key: number
          due_date: string
          final_number: string | null
          flags: string[]
          issue_date: string
          legacy_key: number
          min_charge: number | null
          notes: string | null
          pickup_customer_key: number | null
          principal: number
          rate: number
          run_id: string
          status: string
          ticket_number: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          action?: string | null
          created_at: string
          current_status?: string | null
          customer_key: number
          due_date: string
          final_number?: string | null
          flags?: string[]
          issue_date: string
          legacy_key: number
          min_charge?: number | null
          notes?: string | null
          pickup_customer_key?: number | null
          principal: number
          rate: number
          run_id: string
          status: string
          ticket_number: string
          updated_at: string
        }
        Update: {
          action?: string | null
          created_at?: string
          current_status?: string | null
          customer_key?: number
          due_date?: string
          final_number?: string | null
          flags?: string[]
          issue_date?: string
          legacy_key?: number
          min_charge?: number | null
          notes?: string | null
          pickup_customer_key?: number | null
          principal?: number
          rate?: number
          run_id?: string
          status?: string
          ticket_number?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "xpawn_import_loans_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "xpawn_import_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      xpawn_import_runs: {
        Row: {
          created_at: string
          created_by: string | null
          finished_at: string | null
          id: string
          plan: Json | null
          rate_approximated: number
          result: Json | null
          skipped: NonNullable<Json>
          skipped_open: NonNullable<Json>
          source: NonNullable<Json>
          status: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          finished_at?: string | null
          id?: string
          plan?: Json | null
          rate_approximated?: number
          result?: Json | null
          skipped?: NonNullable<Json>
          skipped_open?: NonNullable<Json>
          source?: NonNullable<Json>
          status?: string
          tenant_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          finished_at?: string | null
          id?: string
          plan?: Json | null
          rate_approximated?: number
          result?: Json | null
          skipped?: NonNullable<Json>
          skipped_open?: NonNullable<Json>
          source?: NonNullable<Json>
          status?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "xpawn_import_runs_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "xpawn_import_runs_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      public_catalog_items: {
        Row: {
          brand: string | null
          category: Database["public"]["Enums"]["inventory_category"] | null
          condition: Database["public"]["Enums"]["inventory_condition"] | null
          created_at: string | null
          description: string | null
          id: string | null
          instagram_url: string | null
          karat: string | null
          list_price: number | null
          metal: Database["public"]["Enums"]["metal_type"] | null
          model: string | null
          online_description: string | null
          serial_number: string | null
          sku: string | null
          tenant_id: string | null
          tiktok_url: string | null
          updated_at: string | null
          weight_dwt: number | null
          weight_grams: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "inventory_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      public_catalog_photos: {
        Row: {
          caption: string | null
          id: string | null
          is_primary: boolean | null
          item_id: string | null
          position: number | null
          storage_path: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "inventory_item_photos_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_item_photos_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "public_catalog_items"
            referencedColumns: ["id"]
          },
        ]
      }
      public_catalog_stones: {
        Row: {
          carat: number | null
          clarity: string | null
          color: string | null
          count: number | null
          cut: string | null
          is_total_carat: boolean | null
          item_id: string | null
          position: number | null
          stone_type: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "inventory_item_stones_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_item_stones_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "public_catalog_items"
            referencedColumns: ["id"]
          },
        ]
      }
      public_custom_domains: {
        Row: {
          host: string | null
          slug: string | null
        }
        ComputedFields: never
        Insert: {
          host?: string | null
          slug?: string | null
        }
        Update: {
          host?: string | null
          slug?: string | null
        }
        Relationships: []
      }
      public_portal_hosts: {
        Row: {
          host: string | null
          slug: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      public_sold_items: {
        Row: {
          category: Database["public"]["Enums"]["inventory_category"] | null
          description: string | null
          karat: string | null
          metal: Database["public"]["Enums"]["metal_type"] | null
          sku: string | null
          sold: boolean | null
          tenant_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "inventory_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      public_store_settings: {
        Row: {
          checkout_enabled: boolean | null
          feed_enabled: boolean | null
          order_max: number | null
          pickup_enabled: boolean | null
          ship_enabled: boolean | null
          ship_flat_rate: number | null
          ship_free_over: number | null
          store_accent_color: string | null
          store_return_policy_en: string | null
          store_return_policy_es: string | null
          store_shipping_policy_en: string | null
          store_shipping_policy_es: string | null
          store_tagline_en: string | null
          store_tagline_es: string | null
          tenant_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "public_tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      public_tenants: {
        Row: {
          address: string | null
          city: string | null
          dba: string | null
          email: string | null
          has_pawn: boolean | null
          has_repair: boolean | null
          has_retail: boolean | null
          id: string | null
          logo_url: string | null
          name: string | null
          phone: string | null
          public_about: string | null
          public_catalog_enabled: boolean | null
          public_hours: Json | null
          public_slug: string | null
          state: string | null
          zip: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          city?: string | null
          dba?: string | null
          email?: string | null
          has_pawn?: boolean | null
          has_repair?: boolean | null
          has_retail?: boolean | null
          id?: string | null
          logo_url?: string | null
          name?: string | null
          phone?: string | null
          public_about?: string | null
          public_catalog_enabled?: boolean | null
          public_hours?: Json | null
          public_slug?: string | null
          state?: string | null
          zip?: string | null
        }
        Update: {
          address?: string | null
          city?: string | null
          dba?: string | null
          email?: string | null
          has_pawn?: boolean | null
          has_repair?: boolean | null
          has_retail?: boolean | null
          id?: string | null
          logo_url?: string | null
          name?: string | null
          phone?: string | null
          public_about?: string | null
          public_catalog_enabled?: boolean | null
          public_hours?: Json | null
          public_slug?: string | null
          state?: string | null
          zip?: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      appointment_reminder_claim: {
        Args: { p_limit?: number }
        Returns: {
          o_assigned_to: string
          o_customer_id: string
          o_id: string
          o_kind: string
          o_starts_at: string
          o_tenant_id: string
          o_timezone: string
        }[]
      }
      appointment_reminder_done: {
        Args: { p_id: string; p_log: string; p_result: string; p_sent: boolean }
        Returns: undefined
      }
      assistant_usage: {
        Args: { p_since: string }
        Returns: {
          answers: number
          cache_read_tokens: number
          cache_write_tokens: number
          input_tokens: number
          model: string
          output_tokens: number
          tenant_id: string
          thumbs_down: number
          thumbs_up: number
          unanswered: number
        }[]
      }
      auth_user_id_by_email: { Args: { p_email: string }; Returns: string }
      auto_message_hold_set: {
        Args: {
          p_actor: string
          p_kind: string
          p_on: boolean
          p_reason: string
          p_target_id: string
          p_tenant_id: string
        }
        Returns: string
      }
      channel_event_apply: {
        Args: {
          p_channel_id: string
          p_effect: string
          p_raw_body: string
          p_ref: string
          p_remote_event_id: string
          p_tenant_id: string
          p_topic: string
        }
        Returns: {
          o_affected: number
          o_new: boolean
        }[]
      }
      channel_listings_link: {
        Args: {
          p_channel_id: string
          p_links: Json
          p_tenant_id: string
          p_user_id: string
        }
        Returns: {
          o_item_id: string
          o_result: string
          o_sku: string
        }[]
      }
      channel_listings_publish: {
        Args: {
          p_channel_id: string
          p_item_ids: string[]
          p_tenant_id: string
          p_user_id: string
        }
        Returns: {
          o_already: number
          o_published: number
          o_skipped: number
        }[]
      }
      channel_listings_remove: {
        Args: {
          p_channel_id: string
          p_item_ids: string[]
          p_tenant_id: string
          p_user_id: string
        }
        Returns: number
      }
      channel_order_ingest: {
        Args: {
          p_channel_id: string
          p_order: Json
          p_raw_body: string
          p_remote_event_id: string
          p_tenant_id: string
          p_topic: string
        }
        Returns: {
          o_duplicate: boolean
          o_order_id: string
          o_reason: string
          o_sale_id: string
          o_status: string
        }[]
      }
      channel_order_resolve: {
        Args: {
          p_note: string
          p_order_id: string
          p_tenant_id: string
          p_user_id: string
        }
        Returns: undefined
      }
      channel_order_retry: {
        Args: { p_order_id: string; p_tenant_id: string }
        Returns: {
          o_reason: string
          o_sale_id: string
          o_status: string
        }[]
      }
      channel_order_try_book: {
        Args: { p_order_id: string }
        Returns: {
          o_reason: string
          o_sale_id: string
          o_status: string
        }[]
      }
      channel_outbox_claim: {
        Args: { p_limit: number; p_tenant_id?: string }
        Returns: {
          o_attempts: number
          o_channel_id: string
          o_channel_kind: string
          o_channel_status: string
          o_enabled: boolean
          o_id: string
          o_item_id: string
          o_kind: string
          o_listing_id: string
          o_listing_status: string
          o_pushed_hash: string
          o_pushed_quantity: number
          o_quantity: number
          o_remote_inventory_item_id: string
          o_remote_product_id: string
          o_remote_variant_id: string
          o_tenant_id: string
        }[]
      }
      channel_outbox_done: {
        Args: {
          p_error: string
          p_give_up: boolean
          p_id: string
          p_pushed_hash: string
          p_pushed_quantity: number
          p_remote: Json
          p_result: string
          p_retry_seconds: number
        }
        Returns: string
      }
      channel_outbox_queue: {
        Args: {
          p_channel_id: string
          p_kind: string
          p_listing_ids: string[]
          p_tenant_id: string
        }
        Returns: number
      }
      claim_tenant_with_license_key: {
        Args: { p_license_key: string; p_user_id: string }
        Returns: string
      }
      clienteling_followups_auto_create: {
        Args: { p_rows: Json; p_tenant: string }
        Returns: number
      }
      clienteling_is_staff: {
        Args: { p_tenant: string; p_user: string }
        Returns: boolean
      }
      commission_earner_of_sale: {
        Args: {
          p_sale: Omit<
            Database["public"]["Tables"]["sales"]["Row"],
            Database["public"]["Tables"]["sales"]["ComputedFields"]
          >
        }
        Returns: string
      }
      commission_rate_for: {
        Args: { p_category: string; p_tenant: string; p_user: string }
        Returns: number
      }
      commission_sync_repair: {
        Args: { p_first_ok: boolean; p_ticket_id: string }
        Returns: undefined
      }
      commission_sync_sale: {
        Args: { p_first_ok: boolean; p_sale_id: string }
        Returns: undefined
      }
      consignment_pay_out: {
        Args: {
          p_consignor_id: string
          p_payout_method?: Database["public"]["Enums"]["payment_method"]
          p_performed_by?: string
          p_reference?: string
          p_tenant_id: string
        }
        Returns: {
          o_amount: number
          o_payout_id: string
          o_payout_number: string
          o_row_count: number
        }[]
      }
      consignment_unreversed_fraction: {
        Args: { p_sale_item_id: string }
        Returns: number
      }
      consume_google_reviews_quota: {
        Args: { p_cap: number; p_place_id: string; p_tenant_id: string }
        Returns: boolean
      }
      count_add_reads: {
        Args: {
          p_codes: string[]
          p_session_id: string
          p_source?: string
          p_tenant_id: string
          p_user_id: string
        }
        Returns: {
          o_code: string
          o_description: string
          o_outcome: string
        }[]
      }
      count_cancel: {
        Args: { p_session_id: string; p_tenant_id: string; p_user_id: string }
        Returns: undefined
      }
      count_close: {
        Args: {
          p_notes?: Json
          p_session_id: string
          p_tenant_id: string
          p_user_id: string
        }
        Returns: {
          o_left: number
          o_missing: number
          o_unexpected: number
        }[]
      }
      count_findings: {
        Args: { p_session_id: string }
        Returns: {
          o_code: string
          o_collateral_item_id: string
          o_description: string
          o_inventory_item_id: string
          o_kind: string
          o_loan_id: string
          o_reason: string
          o_value: number
        }[]
      }
      count_resolve_exception: {
        Args: {
          p_exception_id: string
          p_note?: string
          p_resolution: string
          p_tenant_id: string
          p_user_id: string
        }
        Returns: undefined
      }
      count_start: {
        Args: {
          p_category?: Database["public"]["Enums"]["inventory_category"]
          p_kind: string
          p_location?: Database["public"]["Enums"]["inventory_location"]
          p_note?: string
          p_shelf?: string
          p_tenant_id: string
          p_transfer_id?: string
          p_user_id: string
        }
        Returns: string
      }
      create_tenant_with_owner: {
        Args: {
          p_address?: string
          p_city?: string
          p_dba?: string
          p_email?: string
          p_has_pawn?: boolean
          p_has_repair?: boolean
          p_has_retail?: boolean
          p_name: string
          p_owner_user_id?: string
          p_parent_tenant_id?: string
          p_phone?: string
          p_police_report_format?: Database["public"]["Enums"]["police_report_format"]
          p_state?: string
          p_superadmin_user_id: string
          p_tenant_type?: Database["public"]["Enums"]["tenant_type"]
          p_zip?: string
        }
        Returns: {
          license_key: string
          tenant_id: string
        }[]
      }
      custom_quote_public: { Args: { p_token: string }; Returns: Json }
      customer_merge_repoint: {
        Args: { p_new: string; p_old: string }
        Returns: boolean
      }
      customer_salesperson_bulk: {
        Args: {
          p_by: string
          p_from: string
          p_limit?: number
          p_reason: string
          p_tenant: string
          p_to: string
        }
        Returns: number
      }
      customer_salesperson_set: {
        Args: {
          p_by: string
          p_check_from?: boolean
          p_customer: string
          p_expect_from?: string
          p_how: string
          p_only_if_unassigned?: boolean
          p_reason: string
          p_tenant: string
          p_to: string
        }
        Returns: string
      }
      customer_text_consent_set: {
        Args: {
          p_actor: string
          p_consent: Database["public"]["Enums"]["text_consent"]
          p_customer_id: string
          p_note: string
          p_source: string
          p_tenant_id: string
        }
        Returns: string
      }
      data_export_page: {
        Args: {
          p_limit: number
          p_offset: number
          p_table: string
          p_tenant_id: string
        }
        Returns: Json[]
      }
      data_export_tables: {
        Args: Record<PropertyKey, never>
        Returns: {
          table_name: string
        }[]
      }
      delete_tenant_cascade: {
        Args: { p_tenant_id: string }
        Returns: undefined
      }
      envelope_number_highest: { Args: { p_tenant: string }; Returns: number }
      envelope_number_in_use: {
        Args: { p_n: number; p_tenant: string }
        Returns: boolean
      }
      envelope_number_next: { Args: { p_tenant_id: string }; Returns: string }
      ffl_book_correct: {
        Args: {
          p_book_id: string
          p_field: string
          p_reason: string
          p_tenant_id: string
          p_user_id: string
          p_value: string
        }
        Returns: undefined
      }
      ffl_customer_address: { Args: { p_customer_id: string }; Returns: string }
      ffl_customer_name: { Args: { p_customer_id: string }; Returns: string }
      ffl_record_redemption_check: {
        Args: {
          p_form_4473: string
          p_loan_id: string
          p_nics: string
          p_tenant_id: string
          p_user_id: string
        }
        Returns: string
      }
      ffl_record_sale_check: {
        Args: {
          p_customer_id: string
          p_form_4473: string
          p_item_id: string
          p_nics: string
          p_tenant_id: string
          p_user_id: string
        }
        Returns: string
      }
      ffl_release_redeemed: {
        Args: {
          p_form_4473: string
          p_loan_id: string
          p_nics: string
          p_tenant_id: string
          p_user_id: string
        }
        Returns: number
      }
      ffl_shop_today: { Args: { p_tenant_id: string }; Returns: string }
      ffl_transfer_in: {
        Args: {
          p_address: string
          p_carrier: string
          p_date: string
          p_ffl: string
          p_items: Json
          p_license_path: string
          p_name: string
          p_notes: string
          p_tenant_id: string
          p_tracking: string
          p_user_id: string
        }
        Returns: string
      }
      ffl_transfer_out: {
        Args: {
          p_address: string
          p_carrier: string
          p_date: string
          p_ffl: string
          p_item_ids: string[]
          p_license_path: string
          p_name: string
          p_notes: string
          p_tenant_id: string
          p_tracking: string
          p_user_id: string
        }
        Returns: string
      }
      floor_move_pieces: {
        Args: {
          p_location: Database["public"]["Enums"]["inventory_location"]
          p_shelf_key: string
          p_tenant: string
          p_tray: string
          p_user: string
        }
        Returns: number
      }
      floor_piece_on_hand: {
        Args: {
          p_deleted: string
          p_status: Database["public"]["Enums"]["inventory_status"]
        }
        Returns: boolean
      }
      floor_place_piece: {
        Args: {
          p_item: string
          p_tenant: string
          p_tray: string
          p_user: string
        }
        Returns: {
          from_location: Database["public"]["Enums"]["inventory_location"]
          from_shelf: string
          result: string
          to_location: Database["public"]["Enums"]["inventory_location"]
          tray_code: string
        }[]
      }
      floor_plan_save: {
        Args: {
          p_expect_version: number
          p_plan: Json
          p_tenant: string
          p_user: string
        }
        Returns: number
      }
      floor_plan_summary: {
        Args: { p_tenant: string }
        Returns: {
          cost_value: number
          last_count_at: string
          last_count_id: string
          last_count_number: string
          last_expected: number
          last_missing: number
          last_unexpected: number
          open_count_id: string
          pieces: number
          tray_id: string
        }[]
      }
      floor_tray_pieces: {
        Args: { p_tenant: string; p_tray: string }
        Returns: {
          description: string
          id: string
          list_price: number
          sku: string
          status: Database["public"]["Enums"]["inventory_status"]
        }[]
      }
      floor_unplaced: {
        Args: { p_tenant: string }
        Returns: {
          location: Database["public"]["Enums"]["inventory_location"]
          pieces: number
          shelf: string
          shelf_key: string
        }[]
      }
      get_my_customer_id: { Args: Record<PropertyKey, never>; Returns: string }
      get_platform_secret: { Args: { p_kind: string }; Returns: string }
      get_tenant_secret: {
        Args: { p_kind: string; p_tenant_id: string }
        Returns: string
      }
      inventory_available_by_item_keys: {
        Args: { p_keys: string[]; p_tenant: string }
        Returns: {
          acquired_at: string
          acquired_cost: number | null
          acquired_from_customer_id: string | null
          brand: string | null
          category: Database["public"]["Enums"]["inventory_category"]
          coating: Database["public"]["Enums"]["inventory_coating"]
          condition: Database["public"]["Enums"]["inventory_condition"] | null
          consignment_commission_pct: number | null
          consignment_expires_on: string | null
          consignment_min_price: number | null
          consignor_id: string | null
          cost_basis: number
          created_at: string
          created_by: string | null
          custom_fields: NonNullable<Json>
          deleted_at: string | null
          deleted_by: string | null
          deleted_reason: string | null
          description: string
          finish: string | null
          firearm_caliber: string | null
          firearm_importer: string | null
          firearm_type: string | null
          hold_until: string | null
          id: string
          import_ref: string | null
          import_source: string | null
          instagram_url: string | null
          is_firearm: boolean
          is_hidden_from_catalog: boolean
          jewelry_size: string | null
          karat: string | null
          layaway_allowed: boolean
          legacy_code: string | null
          list_price: number | null
          location: Database["public"]["Enums"]["inventory_location"]
          memo_id: string | null
          metal: Database["public"]["Enums"]["metal_type"] | null
          model: string | null
          notes: string | null
          online_description: string | null
          receipt_id: string | null
          receipt_line_id: string | null
          released_from_hold_at: string | null
          reserved_order_id: string | null
          sale_price: number | null
          same_item_key: string | null
          serial_number: string | null
          shelf_location: string | null
          sku: string
          sku_number: number
          sold_at: string | null
          source: Database["public"]["Enums"]["inventory_source"]
          source_collateral_item_id: string | null
          source_loan_id: string | null
          source_repair_id: string | null
          source_vendor: string | null
          spot_at_add_fetched_at: string | null
          spot_at_add_metal: string | null
          spot_at_add_oz: number | null
          staff_memo: string | null
          status: Database["public"]["Enums"]["inventory_status"]
          tag_printed_at: string | null
          tags: string[] | null
          tenant_id: string
          tiktok_url: string | null
          updated_at: string
          updated_by: string | null
          weight_dwt: number | null
          weight_grams: number | null
          wholesale_price: number | null
        }[]
        SetofOptions: {
          from: "*"
          to: "inventory_items"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      inventory_custom_field_labels: {
        Args: { p_tenant: string }
        Returns: {
          label: string
          uses: number
        }[]
      }
      inventory_list_groups: {
        Args: {
          p_category: string
          p_coating: string
          p_condition: string
          p_limit: number
          p_needs_tag: boolean
          p_offset: number
          p_online?: boolean
          p_source: string
          p_status: string
          p_tenant: string
          p_words: Json
        }
        Returns: {
          head_id: string
          pieces: number
          total_groups: number
        }[]
      }
      inventory_receipt_create: {
        Args: { p_actor: string; p_receipt: Json; p_tenant_id: string }
        Returns: string
      }
      inventory_receipt_create_memo: {
        Args: {
          p_actor: string
          p_receipt: Json
          p_return_by: string
          p_tenant_id: string
        }
        Returns: string
      }
      inventory_receipt_void: {
        Args: {
          p_actor: string
          p_reason: string
          p_receipt_id: string
          p_tenant_id: string
        }
        Returns: Json
      }
      inventory_same_item_key: {
        Args: { p_brand: string; p_description: string; p_model: string }
        Returns: string
      }
      inventory_spot_at: {
        Args: { p_at: string; p_family: string }
        Returns: {
          fetched_at: string
          oz: number
        }[]
      }
      inventory_spot_family: {
        Args: { p_metal: Database["public"]["Enums"]["metal_type"] }
        Returns: string
      }
      jurisdiction_max_rate: {
        Args: { p_code: string; p_principal: number }
        Returns: number
      }
      layaway_add_payment: {
        Args: {
          p_amount: number
          p_card_status?: Database["public"]["Enums"]["card_present_status"]
          p_layaway_id: string
          p_method: Database["public"]["Enums"]["payment_method"]
          p_notes?: string
          p_stripe_pi?: string
          p_stripe_session?: string
          p_tenant_id: string
          p_user_id: string
        }
        Returns: {
          o_balance: number
          o_completed: boolean
          o_excess: number
          o_paid_total: number
          o_payment_id: string
          o_reason: string
        }[]
      }
      layaway_add_payments: {
        Args: {
          p_card_status: Database["public"]["Enums"]["card_present_status"]
          p_customer_id: string
          p_lines: Json
          p_method: Database["public"]["Enums"]["payment_method"]
          p_notes?: string
          p_stripe_pi?: string
          p_tenant_id: string
          p_user_id: string
        }
        Returns: Json
      }
      layaway_add_payments_tenders: {
        Args: {
          p_customer_id: string
          p_lines: Json
          p_notes?: string
          p_tenant_id: string
          p_tenders: Json
          p_user_id: string
        }
        Returns: Json
      }
      layaway_add_tenders: {
        Args: {
          p_layaway_id: string
          p_lines: Json
          p_notes?: string
          p_tenant_id: string
          p_user_id: string
        }
        Returns: Json
      }
      layaway_cancel_move: {
        Args: {
          p_fee: number
          p_from_id: string
          p_reason: string
          p_restock: boolean
          p_tenant_id: string
          p_to_id: string
          p_user_id: string
        }
        Returns: Json
      }
      layaway_cancel_refund: {
        Args: {
          p_fee: number
          p_layaway_id: string
          p_reason: string
          p_restock: boolean
          p_tenant_id: string
          p_user_id: string
        }
        Returns: Json
      }
      layaway_cancel_to_credit: {
        Args: {
          p_fee: number
          p_layaway_id: string
          p_reason: string
          p_restock: boolean
          p_tenant_id: string
          p_user_id: string
        }
        Returns: Json
      }
      layaway_create: {
        Args: {
          p_cancellation_fee: number
          p_customer_id: string
          p_discount: number
          p_down_method: Database["public"]["Enums"]["payment_method"]
          p_down_payment: number
          p_final_due_date: string
          p_first_payment_due: string
          p_items: Json
          p_notes: string
          p_register_session_id: string
          p_schedule_kind: string
          p_tax_exempt_certificate?: string
          p_tax_exempt_reason?: string
          p_tax_mode?: string
          p_tax_rate: number
          p_tenant_id: string
          p_user_id: string
        }
        Returns: {
          o_completed: boolean
          o_layaway_id: string
          o_layaway_number: string
          o_sale_id: string
          o_total: number
        }[]
      }
      layaway_create_tenders: {
        Args: {
          p_cancellation_fee: number
          p_customer_id: string
          p_discount: number
          p_down_lines: Json
          p_final_due_date: string
          p_first_payment_due: string
          p_items: Json
          p_notes: string
          p_register_session_id: string
          p_schedule_kind: string
          p_tax_exempt_certificate: string
          p_tax_exempt_reason: string
          p_tax_mode: string
          p_tax_rate: number
          p_tenant_id: string
          p_user_id: string
        }
        Returns: {
          o_completed: boolean
          o_layaway_id: string
          o_layaway_number: string
          o_sale_id: string
          o_total: number
        }[]
      }
      layaway_payment_group_void: {
        Args: {
          p_group_id: string
          p_reason: string
          p_tenant_id: string
          p_user_id: string
        }
        Returns: Json
      }
      layaway_payment_void: {
        Args: {
          p_card_refund?: string
          p_check_only?: boolean
          p_payment_id: string
          p_reason: string
          p_tenant_id: string
          p_user_id: string
        }
        Returns: Json
      }
      layaway_remove_items: {
        Args: {
          p_card_refunded?: number
          p_dry?: boolean
          p_layaway_id: string
          p_reason: string
          p_refund_method: string
          p_restock: boolean
          p_sale_item_ids: string[]
          p_tenant_id: string
          p_user_id: string
        }
        Returns: Json
      }
      layaways_import_lightspeed: {
        Args: { p_actor: string; p_layaways: Json; p_tenant_id: string }
        Returns: number
      }
      layaways_sync_lightspeed: {
        Args: { p_actor: string; p_sync: Json; p_tenant_id: string }
        Returns: Json
      }
      lifecycle_birthday_customers: {
        Args: { p_on: string; p_tenant_id: string }
        Returns: {
          customer_id: string
        }[]
      }
      lifecycle_dormant_customers: {
        Args: { p_from: string; p_tenant_id: string; p_to: string }
        Returns: {
          customer_id: string
          last_activity: string
        }[]
      }
      live_order_checkout: {
        Args: {
          p_email: string
          p_fulfillment: string
          p_language: string
          p_name: string
          p_phone: string
          p_ship_city?: string
          p_ship_line1?: string
          p_ship_line2?: string
          p_ship_postal?: string
          p_ship_state?: string
          p_tenant_id: string
          p_token: string
        }
        Returns: {
          o_expires_at: string
          o_order_id: string
          o_order_number: string
          o_total: number
        }[]
      }
      live_order_choose_zelle: {
        Args: {
          p_email: string
          p_fulfillment: string
          p_language: string
          p_name: string
          p_phone: string
          p_ship_city?: string
          p_ship_line1?: string
          p_ship_line2?: string
          p_ship_postal?: string
          p_ship_state?: string
          p_tenant_id: string
          p_token: string
        }
        Returns: {
          o_order_id: string
          o_order_number: string
          o_total: number
        }[]
      }
      live_order_detach_session: {
        Args: { p_order_id: string; p_session_id: string; p_tenant_id: string }
        Returns: boolean
      }
      live_order_hold: {
        Args: {
          p_handle: string
          p_item_id: string
          p_price: number
          p_tenant_id: string
          p_token: string
          p_user_id: string
        }
        Returns: {
          o_expires_at: string
          o_joined: boolean
          o_order_id: string
          o_order_number: string
        }[]
      }
      live_order_to_layaway: {
        Args: {
          p_cancellation_fee: number
          p_customer_id: string
          p_down_method: Database["public"]["Enums"]["payment_method"]
          p_down_payment: number
          p_final_due_date: string
          p_first_payment_due: string
          p_order_id: string
          p_register_session_id: string
          p_schedule_kind: string
          p_tenant_id: string
          p_user_id: string
        }
        Returns: {
          o_completed: boolean
          o_layaway_id: string
          o_layaway_number: string
          o_sale_id: string
          o_total: number
        }[]
      }
      live_order_to_layaway_tenders: {
        Args: {
          p_cancellation_fee: number
          p_customer_id: string
          p_down_lines: Json
          p_final_due_date: string
          p_first_payment_due: string
          p_order_id: string
          p_register_session_id: string
          p_schedule_kind: string
          p_tenant_id: string
          p_user_id: string
        }
        Returns: {
          o_completed: boolean
          o_layaway_id: string
          o_layaway_number: string
          o_sale_id: string
          o_total: number
        }[]
      }
      live_order_zelle_received: {
        Args: {
          p_order_id: string
          p_reference: string
          p_tenant_id: string
          p_user_id: string
        }
        Returns: {
          o_customer_id: string
          o_sale_id: string
          o_total: number
        }[]
      }
      loan_apply_online_payment: {
        Args: {
          p_amount: number
          p_interest: number
          p_loan_id: string
          p_principal: number
          p_principal_paid_before: number
          p_stripe_pi: string
          p_stripe_session: string
          p_tenant_id: string
        }
        Returns: {
          o_event_id: string
          o_excess: number
          o_reason: string
          o_redeemed: boolean
        }[]
      }
      loan_forfeit_eligible_date: {
        Args: { p_due_date: string; p_tenant_id: string }
        Returns: string
      }
      loan_principal_change: {
        Args: {
          p_actor: string
          p_check_only?: boolean
          p_loan_id: string
          p_new_principal: number
          p_reason: string
          p_tenant_id: string
        }
        Returns: string
      }
      market_data_pawn_point: {
        Args: { p_loan_id: string }
        Returns: undefined
      }
      market_data_search_by_embedding: {
        Args: {
          p_category?: string
          p_limit?: number
          p_query: string
          p_since?: string
          p_state?: string
          p_threshold?: number
        }
        Returns: {
          amount: number
          id: string
          item_category: Database["public"]["Enums"]["inventory_category"]
          item_description: string
          similarity: number
          state: string
          transaction_date: string
          transaction_type: string
        }[]
      }
      market_data_set_embeddings: {
        Args: { p_ids: string[]; p_vectors: string[] }
        Returns: number
      }
      memo_edit: {
        Args: {
          p_actor: string
          p_cost: number
          p_memo: string
          p_notes: string
          p_return_by: string
          p_tenant: string
        }
        Returns: Json
      }
      memo_edit_undo: {
        Args: { p_actor: string; p_edit: string; p_tenant: string }
        Returns: Json
      }
      memo_end: {
        Args: {
          p_actor: string
          p_kind: string
          p_memo: string
          p_note: string
          p_tenant: string
        }
        Returns: Json
      }
      memo_end_undo: {
        Args: { p_actor: string; p_memo: string; p_tenant: string }
        Returns: Json
      }
      memo_shop_day: {
        Args: { p_at: string; p_tenant: string }
        Returns: string
      }
      memo_start: {
        Args: {
          p_actor: string
          p_items: Json
          p_notes: string
          p_return_by: string
          p_tenant: string
          p_vendor: string
        }
        Returns: Json
      }
      memo_write_bill: {
        Args: {
          p_actor: string
          p_end_kind: string
          p_memo: Omit<
            Database["public"]["Tables"]["inventory_memos"]["Row"],
            Database["public"]["Tables"]["inventory_memos"]["ComputedFields"]
          >
          p_note: string
          p_sale: string
        }
        Returns: string
      }
      merge_customers: {
        Args: {
          p_actor: string
          p_loser_id: string
          p_notes?: string
          p_tenant_id: string
          p_winner_id: string
        }
        Returns: Json
      }
      my_accessible_tenant_ids: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      my_chain_tenant_ids: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      my_is_owner: { Args: { p_tenant_id: string }; Returns: boolean }
      my_is_staff: { Args: { p_tenant_id: string }; Returns: boolean }
      my_quick_intake_tenant_ids: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      my_role_in_tenant: {
        Args: { p_tenant_id: string }
        Returns: Database["public"]["Enums"]["tenant_role"]
      }
      my_tenant_ids: { Args: Record<PropertyKey, never>; Returns: string[] }
      next_tenant_counter: {
        Args: { p_counter_name: string; p_tenant_id: string }
        Returns: number
      }
      ofac_activate_version: {
        Args: { p_version_id: string }
        Returns: undefined
      }
      ofac_candidates: {
        Args: { p_limit?: number; p_query: string }
        Returns: {
          ent_num: number
          is_alias: boolean
          name: string
          programs: string
          remarks: string
          version_id: string
        }[]
      }
      on_online_store: {
        Args: {
          i: Omit<
            Database["public"]["Tables"]["inventory_items"]["Row"],
            Database["public"]["Tables"]["inventory_items"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      one_device_applies: { Args: { p_user: string }; Returns: boolean }
      online_order_advance: {
        Args: {
          p_carrier?: string
          p_order_id: string
          p_pickup_id?: string
          p_pickup_name?: string
          p_signature_path?: string
          p_tenant_id: string
          p_to: string
          p_tracking?: string
          p_user_id: string
        }
        Returns: string
      }
      online_order_attach_session: {
        Args: {
          p_account_id: string
          p_order_id: string
          p_session_id: string
          p_tenant_id: string
        }
        Returns: undefined
      }
      online_order_paid: {
        Args: {
          p_amount_cents: number
          p_order_id: string
          p_pi: string
          p_session_id: string
          p_tenant_id: string
        }
        Returns: {
          o_customer_id: string
          o_reason: string
          o_sale_id: string
        }[]
      }
      online_order_quote: {
        Args: {
          p_fulfillment: string
          p_prices: number[]
          p_ship_state: string
          p_tenant_id: string
        }
        Returns: {
          o_breakdown: Json
          o_exempt: string
          o_line_tax: number[]
          o_rate: number
          o_ship: number
          o_subtotal: number
          o_tax: number
          o_total: number
        }[]
      }
      online_order_release: {
        Args: { p_order_id: string; p_reason?: string; p_tenant_id: string }
        Returns: boolean
      }
      online_order_reserve: {
        Args: {
          p_email: string
          p_fulfillment: string
          p_item_ids: string[]
          p_language: string
          p_name: string
          p_phone: string
          p_ship_city?: string
          p_ship_line1?: string
          p_ship_line2?: string
          p_ship_postal?: string
          p_ship_state?: string
          p_tenant_id: string
          p_token: string
        }
        Returns: {
          o_expires_at: string
          o_order_id: string
          o_order_number: string
          o_total: number
        }[]
      }
      online_order_reserve_zelle: {
        Args: {
          p_email: string
          p_fulfillment: string
          p_item_ids: string[]
          p_language: string
          p_name: string
          p_phone: string
          p_ship_city?: string
          p_ship_line1?: string
          p_ship_line2?: string
          p_ship_postal?: string
          p_ship_state?: string
          p_tenant_id: string
          p_token: string
        }
        Returns: {
          o_expires_at: string
          o_order_id: string
          o_order_number: string
          o_total: number
        }[]
      }
      online_order_settle: {
        Args: {
          p_extra_note: string
          p_method: Database["public"]["Enums"]["payment_method"]
          p_order_id: string
          p_pi: string
          p_tenant_id: string
          p_user_id: string
        }
        Returns: {
          o_customer_id: string
          o_sale_id: string
        }[]
      }
      online_order_sweep: { Args: Record<PropertyKey, never>; Returns: number }
      online_order_zelle_received: {
        Args: {
          p_order_id: string
          p_reference: string
          p_tenant_id: string
          p_user_id: string
        }
        Returns: {
          o_customer_id: string
          o_sale_id: string
          o_total: number
        }[]
      }
      payment_types_seed: { Args: { p_tenant: string }; Returns: undefined }
      permission_keys_valid: { Args: { p_keys: string[] }; Returns: boolean }
      phone_call_customer_of: {
        Args: { p_key: string; p_tenant: string }
        Returns: string
      }
      phone_call_handled: {
        Args: {
          p_actor: string
          p_call: string
          p_handled: boolean
          p_tenant: string
        }
        Returns: boolean
      }
      phone_call_rc_event: {
        Args: {
          p_direction: string
          p_from: string
          p_session: string
          p_step: string
          p_tenant: string
          p_to: string
        }
        Returns: string
      }
      phone_call_record: {
        Args: {
          p_analyzed: boolean
          p_call_id: string
          p_caller_name: string
          p_direction: string
          p_duration_s: number
          p_ended_at: string
          p_escalated: boolean
          p_from: string
          p_message: string
          p_started_at: string
          p_status: string
          p_summary: string
          p_tenant: string
          p_to: string
          p_transcript: string
        }
        Returns: string
      }
      police_hold_place: {
        Args: {
          p_agency: string
          p_badge: string
          p_case: string
          p_item_id: string
          p_loan_id: string
          p_notes: string
          p_officer: string
          p_tenant_id: string
          p_user_id: string
        }
        Returns: string
      }
      police_hold_release: {
        Args: {
          p_hold_id: string
          p_reason: string
          p_tenant_id: string
          p_user_id: string
        }
        Returns: string
      }
      public_store_wish_add: {
        Args: {
          p_email: string
          p_ip_hash: string
          p_language: string
          p_name: string
          p_phone: string
          p_sku: string
          p_slug: string
        }
        Returns: string
      }
      public_store_wish_remove: {
        Args: {
          p_email: string
          p_phone: string
          p_sku: string
          p_slug: string
        }
        Returns: string
      }
      registers_save: {
        Args: { p_rows: Json; p_tenant_id: string; p_user_id: string }
        Returns: undefined
      }
      remove_market_data_point: {
        Args: { p_source_row_id: string; p_source_table: string }
        Returns: undefined
      }
      repair_material_check: {
        Args: { p_material_id: string; p_tenant_id: string }
        Returns: undefined
      }
      repair_material_check_tech: {
        Args: { p_technician_id: string; p_tenant_id: string }
        Returns: undefined
      }
      repair_material_count: {
        Args: {
          p_actor: string
          p_material_id: string
          p_notes: string
          p_technician_id: string
          p_tenant_id: string
          p_weighed_grams: number
        }
        Returns: string
      }
      repair_material_flag_unaccounted: {
        Args: {
          p_actor: string
          p_grams_back: number
          p_grams_left: number
          p_material_id: string
          p_notes: string
          p_technician_id: string
          p_tenant_id: string
        }
        Returns: string
      }
      repair_material_issue: {
        Args: {
          p_actor: string
          p_cost_per_gram: number
          p_grams: number
          p_material_id: string
          p_notes: string
          p_technician_id: string
          p_tenant_id: string
        }
        Returns: string
      }
      repair_material_mark: {
        Args: {
          p_actor: string
          p_material_id: string
          p_technician_id: string
          p_tenant_id: string
          p_ticket_id: string
        }
        Returns: string
      }
      repair_material_resolve: {
        Args: {
          p_actor: string
          p_discrepancy_id: string
          p_notes: string
          p_resolution: string
          p_tenant_id: string
        }
        Returns: undefined
      }
      repair_material_return_all: {
        Args: {
          p_actor: string
          p_grams_back: number
          p_material_id: string
          p_notes: string
          p_technician_id: string
          p_tenant_id: string
        }
        Returns: number
      }
      repair_material_take_back: {
        Args: {
          p_actor: string
          p_grams: number
          p_material_id: string
          p_notes: string
          p_technician_id: string
          p_tenant_id: string
        }
        Returns: string
      }
      repair_material_unmark: {
        Args: { p_actor: string; p_tenant_id: string; p_use_id: string }
        Returns: undefined
      }
      repair_material_weigh: {
        Args: {
          p_actor: string
          p_end_grams: number
          p_tenant_id: string
          p_use_id: string
        }
        Returns: {
          o_cost_per_gram: number
          o_start_grams: number
          o_total_cost: number
          o_used_grams: number
        }[]
      }
      repair_partner_charge_pay: {
        Args: {
          p_actor: string
          p_amount: number
          p_charge: string
          p_method: string
          p_paid_on: string
          p_reference: string
          p_tenant: string
        }
        Returns: Json
      }
      repair_partner_charge_payment_void: {
        Args: {
          p_actor: string
          p_payment: string
          p_reason: string
          p_tenant: string
        }
        Returns: Json
      }
      repair_partner_open_job: {
        Args: {
          p_actor: string
          s: Omit<
            Database["public"]["Tables"]["repair_sendouts"]["Row"],
            Database["public"]["Tables"]["repair_sendouts"]["ComputedFields"]
          >
          t: Omit<
            Database["public"]["Tables"]["repair_tickets"]["Row"],
            Database["public"]["Tables"]["repair_tickets"]["ComputedFields"]
          >
          v: Omit<
            Database["public"]["Tables"]["vendors"]["Row"],
            Database["public"]["Tables"]["vendors"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      repair_partner_ship_back: {
        Args: {
          p_actor: string
          p_note: string
          p_tenant: string
          p_ticket: string
        }
        Returns: Json
      }
      repair_partner_status_of: { Args: { p_status: string }; Returns: string }
      repair_partnership_create: {
        Args: { p_actor: string; p_store: string; p_workshop: string }
        Returns: Json
      }
      repair_partnership_end: {
        Args: { p_actor: string; p_id: string; p_reason: string }
        Returns: Json
      }
      repair_partnership_pause: {
        Args: {
          p_actor: string
          p_id: string
          p_paused: boolean
          p_tenant: string
        }
        Returns: Json
      }
      repair_public_ticket: { Args: { p_token: string }; Returns: Json }
      repair_public_token: { Args: Record<PropertyKey, never>; Returns: string }
      repair_sendout_add_photos: {
        Args: {
          p_actor: string
          p_kind: string
          p_photos: Json
          s: Omit<
            Database["public"]["Tables"]["repair_sendouts"]["Row"],
            Database["public"]["Tables"]["repair_sendouts"]["ComputedFields"]
          >
        }
        Returns: number
      }
      repair_sendout_bag_create: {
        Args: {
          p_actor: string
          p_expected_back: string
          p_notes: string
          p_tenant: string
          p_tickets: Json
          p_vendor: string
        }
        Returns: Json
      }
      repair_sendout_close: {
        Args: {
          p_actor: string
          p_kind: string
          p_note: string
          p_sendout: string
          p_tenant: string
        }
        Returns: Json
      }
      repair_sendout_create: {
        Args: {
          p_actor: string
          p_declared_value: number
          p_expected_back: string
          p_items: Json
          p_photos: Json
          p_previous: string
          p_quote: number
          p_tenant: string
          p_ticket: string
          p_vendor: string
          p_work: string
        }
        Returns: Json
      }
      repair_sendout_receive: {
        Args: {
          p_actor: string
          p_final_cost: number
          p_items: Json
          p_note: string
          p_outcome: string
          p_photos: Json
          p_sendout: string
          p_tenant: string
        }
        Returns: Json
      }
      repair_sendout_update: {
        Args: {
          p_actor: string
          p_expected_back: string
          p_quote: number
          p_sendout: string
          p_tenant: string
        }
        Returns: Json
      }
      repair_ticket_at_workshop: {
        Args: { p_ticket: string }
        Returns: boolean
      }
      return_undo: {
        Args: {
          p_reason: string
          p_repaid: Json
          p_return_id: string
          p_tenant_id: string
          p_user_id: string
        }
        Returns: Json
      }
      rfid_canonical_code: {
        Args: { p_collateral_item_id: string; p_inventory_item_id: string }
        Returns: string
      }
      rfid_link_tag: {
        Args: {
          p_collateral_item_id?: string
          p_epc: string
          p_inventory_item_id?: string
          p_tenant_id: string
          p_user_id: string
        }
        Returns: string
      }
      rfid_resolve: {
        Args: { p_codes: string[]; p_tenant_id: string }
        Returns: {
          o_code: string
          o_collateral_item_id: string
          o_epc: string
          o_input: string
          o_inventory_item_id: string
          o_loan_id: string
          o_retire_reason: string
          o_status: string
          o_tag_id: string
        }[]
      }
      rfid_retire_tag: {
        Args: {
          p_reason?: string
          p_tag_id: string
          p_tenant_id: string
          p_user_id: string
        }
        Returns: undefined
      }
      rfid_tagged: {
        Args: { "": Database["public"]["Tables"]["inventory_items"]["Row"] }
        Returns: {
          error: true
        } & "the function public.rfid_tagged with parameter or with a single unnamed json/jsonb parameter, but no matches were found in the schema cache"
      }
      sale_add_external_card_payment: {
        Args: {
          p_amount: number
          p_auth_code?: string
          p_brand: string
          p_last4: string
          p_notes?: string
          p_sale_id: string
          p_tenant_id: string
          p_user_id: string
        }
        Returns: {
          o_balance: number
          o_paid_total: number
          o_payment_id: string
        }[]
      }
      sale_add_payment: {
        Args: {
          p_amount: number
          p_method: Database["public"]["Enums"]["payment_method"]
          p_notes?: string
          p_reader_id?: string
          p_sale_id: string
          p_stripe_pi?: string
          p_tenant_id: string
          p_user_id: string
        }
        Returns: {
          o_balance: number
          o_counted: boolean
          o_paid_total: number
          o_payment_id: string
        }[]
      }
      sale_add_tenders: {
        Args: {
          p_lines: Json
          p_sale_id: string
          p_tenant_id: string
          p_user_id: string
        }
        Returns: Json
      }
      sale_card_payment_failed: {
        Args: { p_payment_id: string; p_reason?: string }
        Returns: {
          o_failed: boolean
          o_sale_id: string
          o_tenant_id: string
        }[]
      }
      sale_card_payment_set_details: {
        Args: { p_brand: string; p_last4: string; p_payment_id: string }
        Returns: boolean
      }
      sale_card_payment_set_tip: {
        Args: { p_payment_id: string; p_tip: number }
        Returns: {
          o_recorded: boolean
          o_sale_id: string
          o_tenant_id: string
          o_tip: number
          o_user_id: string
        }[]
      }
      sale_card_payment_succeeded: {
        Args: { p_payment_id: string }
        Returns: {
          amount: number
          applied: boolean
          paid_total: number
          reason: string
          sale_id: string
          tenant_id: string
        }[]
      }
      sale_complete: {
        Args: { p_sale_id: string; p_tenant_id: string; p_user_id: string }
        Returns: {
          o_completed: boolean
          o_reason: string
        }[]
      }
      sale_create: {
        Args: {
          p_customer_id: string
          p_discount: number
          p_items: Json
          p_notes: string
          p_register_session_id: string
          p_sale_kind: Database["public"]["Enums"]["sale_kind"]
          p_tax_exempt_certificate?: string
          p_tax_exempt_reason?: string
          p_tax_mode?: string
          p_tax_rate: number
          p_tenant_id: string
          p_user_id: string
        }
        Returns: {
          o_sale_id: string
          o_sale_number: string
          o_total: number
        }[]
      }
      sale_search_by_items: {
        Args: {
          p_from?: string
          p_limit?: number
          p_tenant_id: string
          p_terms: string[]
          p_to?: string
        }
        Returns: {
          sale_id: string
        }[]
      }
      sales_import_lightspeed: {
        Args: { p_sales: Json; p_tenant_id: string }
        Returns: number
      }
      sales_tax_quote: {
        Args: { p_net: number[]; p_qty: number[]; p_tenant_id: string }
        Returns: {
          o_breakdown: Json
          o_line_tax: number[]
          o_rate: number
          o_tax: number
        }[]
      }
      sales_tax_quote_lines: {
        Args: { p_lines: Json; p_net: number[]; p_qty: number[] }
        Returns: {
          o_breakdown: Json
          o_line_tax: number[]
          o_rate: number
          o_tax: number
        }[]
      }
      seed_appointment_reminder_templates: {
        Args: { p_tenant_id: string }
        Returns: undefined
      }
      seed_custom_quote_templates: {
        Args: { p_tenant_id: string }
        Returns: undefined
      }
      seed_default_message_templates: {
        Args: { p_tenant_id: string }
        Returns: undefined
      }
      seed_default_repair_stages: {
        Args: {
          p_reset?: boolean
          p_service_type?: Database["public"]["Enums"]["service_type"]
          p_tenant_id: string
        }
        Returns: undefined
      }
      seed_layaway_tracking_templates: {
        Args: { p_tenant_id: string }
        Returns: undefined
      }
      seed_loan_reminder_templates: {
        Args: { p_tenant_id: string }
        Returns: undefined
      }
      seed_online_order_templates: {
        Args: { p_tenant_id: string }
        Returns: undefined
      }
      seed_pawn_intake_categories: {
        Args: { p_tenant_id: string }
        Returns: undefined
      }
      seed_pawn_intake_subcategories: {
        Args: { p_tenant_id: string }
        Returns: undefined
      }
      seed_pawn_tracking_templates: {
        Args: { p_tenant_id: string }
        Returns: undefined
      }
      seed_repair_quote_templates: {
        Args: { p_tenant_id: string }
        Returns: undefined
      }
      seed_repair_tracking_templates: {
        Args: { p_tenant_id: string }
        Returns: undefined
      }
      session_status: { Args: { p_session: string }; Returns: string }
      sessions_end: {
        Args: {
          p_by?: string
          p_keep?: string
          p_reason: string
          p_tenant?: string
          p_user: string
        }
        Returns: number
      }
      sessions_list: {
        Args: { p_user: string }
        Returns: {
          id: string
          ip: string
          last_active_at: string
          signed_in_at: string
          user_agent: string
        }[]
      }
      set_platform_secret: {
        Args: { p_kind: string; p_value: string }
        Returns: string
      }
      set_tenant_secret: {
        Args: { p_kind: string; p_tenant_id: string; p_value: string }
        Returns: string
      }
      shipping_label_apply: {
        Args: {
          p_bought: boolean
          p_carrier: string
          p_cost: number
          p_est_delivery: string
          p_id: string
          p_rate_id: string
          p_refund_status: string
          p_service: string
          p_status: string
          p_tenant: string
          p_tracker_id: string
          p_tracking_code: string
          p_tracking_detail: string
          p_tracking_status: string
        }
        Returns: string
      }
      shipping_label_claim: {
        Args: { p_id: string; p_markup: number; p_tenant: string }
        Returns: {
          carrier: string | null
          created_at: string
          created_by: string | null
          customer_id: string
          easypost_mode: string
          easypost_rate_id: string | null
          easypost_shipment_id: string
          easypost_tracker_id: string | null
          est_delivery_date: string | null
          from_city: string
          from_company: string | null
          from_name: string | null
          from_phone: string | null
          from_state: string
          from_street1: string
          from_street2: string | null
          from_zip: string
          height_in: number | null
          id: string
          label_cost: number | null
          label_format: string
          label_source_url: string | null
          label_storage_path: string | null
          last_tracking_at: string | null
          length_in: number | null
          markup: number | null
          purchased_at: string | null
          rates: NonNullable<Json>
          refund_requested_at: string | null
          refund_status: string | null
          service: string | null
          status: string
          tenant_id: string
          to_city: string
          to_company: string | null
          to_email: string | null
          to_name: string | null
          to_phone: string | null
          to_state: string
          to_street1: string
          to_street2: string | null
          to_zip: string
          total_charged: number | null
          tracking_code: string | null
          tracking_status: string | null
          tracking_status_detail: string | null
          updated_at: string
          voided_at: string | null
          weight_oz: number
          width_in: number | null
        }[]
        SetofOptions: {
          from: "*"
          to: "shipping_labels"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      shipping_label_release: {
        Args: { p_id: string; p_tenant: string }
        Returns: undefined
      }
      shipping_label_ring_up: {
        Args: {
          p_description: string
          p_id: string
          p_session: string
          p_tenant: string
          p_user: string
        }
        Returns: {
          o_sale_id: string
          o_sale_number: string
          o_total: number
        }[]
      }
      shipping_label_sale_of: { Args: { p_label: string }; Returns: string }
      shipping_label_set_file: {
        Args: {
          p_id: string
          p_path: string
          p_source_url: string
          p_tenant: string
        }
        Returns: undefined
      }
      social_auto_candidates: {
        Args: { p_limit?: number }
        Returns: {
          inventory_item_id: string
          tenant_id: string
        }[]
      }
      social_item_postable: {
        Args: { p_item: string; p_tenant: string }
        Returns: string
      }
      social_post_claim: {
        Args: { p_limit?: number; p_per_channel?: number }
        Returns: {
          account_ref: string
          attempts: number
          caption: string
          channel_id: string
          container_ref: string
          format: string
          id: string
          inventory_item_id: string
          tenant_id: string
        }[]
      }
      social_post_create: {
        Args: {
          p_actor: string
          p_caption: string
          p_item: string
          p_source: string
          p_status: string
          p_tenant: string
        }
        Returns: Json
      }
      social_post_create_platform: {
        Args: {
          p_actor: string
          p_caption: string
          p_channel: string
          p_client_key: string
          p_paths: string[]
          p_when: string
        }
        Returns: Json
      }
      social_post_decide: {
        Args: {
          p_action: string
          p_actor: string
          p_caption: string
          p_post: string
          p_tenant: string
        }
        Returns: Json
      }
      social_post_done: {
        Args: {
          p_error_code: string
          p_error_text: string
          p_media_id: string
          p_outcome: string
          p_permalink: string
          p_post: string
          p_reset: boolean
          p_wait_seconds: number
        }
        Returns: string
      }
      social_post_progress: {
        Args: { p_container: string; p_media: Json; p_post: string }
        Returns: undefined
      }
      social_post_reschedule: {
        Args: { p_actor: string; p_post: string; p_when: string }
        Returns: Json
      }
      social_posts_cancel_channel: {
        Args: { p_actor: string; p_channel: string; p_tenant: string }
        Returns: number
      }
      social_settings_save: {
        Args: {
          p_actor: string
          p_hashtags: string
          p_include_price: boolean
          p_mode: string
          p_template: string
          p_tenant: string
        }
        Returns: Json
      }
      staff_pin_match: {
        Args: { p_device_user: string; p_pin: string; p_tenant: string }
        Returns: Json
      }
      staff_pin_set: {
        Args: {
          p_actor: string
          p_pin: string
          p_tenant: string
          p_user: string
        }
        Returns: string
      }
      store_credit_redeem_on_sale: {
        Args: {
          p_amount: number
          p_performed_by?: string
          p_sale_id: string
          p_tenant_id: string
        }
        Returns: {
          o_event_id: string
          o_new_balance: number
          o_sale_payment_id: string
        }[]
      }
      store_credit_restore_for_sale: {
        Args: {
          p_performed_by?: string
          p_sale_id: string
          p_tenant_id: string
        }
        Returns: {
          o_restored_amount: number
          o_restored_count: number
        }[]
      }
      store_credit_undo_sale_redemption: {
        Args: {
          p_event_id: string
          p_performed_by?: string
          p_tenant_id: string
        }
        Returns: {
          o_event_id: string
          o_new_balance: number
        }[]
      }
      storefront_authenticate: {
        Args: { p_bucket: string; p_limit: number; p_token_hash: string }
        Returns: {
          o_allowed: boolean
          o_retry_after: number
          o_site_id: string
          o_tenant_id: string
          o_token_id: string
        }[]
      }
      storefront_coalesce_type: {
        Args: { p_new: string; p_waiting: string }
        Returns: string
      }
      storefront_enqueue: {
        Args: {
          p_data: Json
          p_key: string
          p_site_id?: string
          p_tenant_id: string
          p_type: string
        }
        Returns: undefined
      }
      storefront_event_done: {
        Args: {
          p_error: string
          p_give_up: boolean
          p_id: string
          p_ok: boolean
          p_retry_seconds: number
          p_status: number
          p_tried: string
        }
        Returns: undefined
      }
      storefront_events_claim: {
        Args: { p_limit: number; p_per_site: number }
        Returns: {
          attempts: number
          created_at: string
          data: NonNullable<Json>
          dedupe_key: string
          delivered_at: string | null
          failed_at: string | null
          first_tried_at: string | null
          id: string
          last_error: string | null
          last_status: number | null
          leased_until: string | null
          next_attempt_at: string
          ping_key: string
          site_id: string
          tenant_id: string
          type: string
        }[]
        SetofOptions: {
          from: "*"
          to: "storefront_events"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      storefront_events_claim_site: {
        Args: { p_limit: number; p_site_id: string }
        Returns: {
          attempts: number
          created_at: string
          data: NonNullable<Json>
          dedupe_key: string
          delivered_at: string | null
          failed_at: string | null
          first_tried_at: string | null
          id: string
          last_error: string | null
          last_status: number | null
          leased_until: string | null
          next_attempt_at: string
          ping_key: string
          site_id: string
          tenant_id: string
          type: string
        }[]
        SetofOptions: {
          from: "*"
          to: "storefront_events"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      storefront_events_tidy: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      storefront_has_pings: { Args: { p_tenant: string }; Returns: boolean }
      storefront_hosts_ok: { Args: { p_hosts: string[] }; Returns: boolean }
      storefront_idem_claim: {
        Args: {
          p_hash: string
          p_key: string
          p_order_token: string
          p_site_id: string
        }
        Returns: {
          o_body: Json
          o_state: string
          o_status: number
        }[]
      }
      storefront_idem_finish: {
        Args: {
          p_body: Json
          p_key: string
          p_site_id: string
          p_status: number
        }
        Returns: undefined
      }
      storefront_idem_release: {
        Args: { p_key: string; p_site_id: string }
        Returns: undefined
      }
      storefront_item_listed: {
        Args: {
          i: Omit<
            Database["public"]["Tables"]["inventory_items"]["Row"],
            Database["public"]["Tables"]["inventory_items"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      storefront_items_page: {
        Args: {
          p_after_at: string
          p_after_sku: string
          p_category: string
          p_limit: number
          p_max: number
          p_metal: string
          p_min: number
          p_since: string
          p_site_id: string
          p_sku: string
          p_tenant_id: string
          p_words: string
        }
        Returns: {
          o_brand: string
          o_category: string
          o_changed_at: string
          o_condition: string
          o_created_at: string
          o_description: string
          o_id: string
          o_instagram_url: string
          o_karat: string
          o_list_price: number
          o_metal: string
          o_model: string
          o_online_description: string
          o_sku: string
          o_tiktok_url: string
          o_weight_dwt: number
          o_weight_grams: number
        }[]
      }
      storefront_order_status: { Args: { p_status: string }; Returns: string }
      storefront_quote: {
        Args: {
          p_fulfillment: string
          p_ship_state: string
          p_site_id: string
          p_skus: string[]
          p_tenant_id: string
        }
        Returns: Json
      }
      storefront_reserve: {
        Args: {
          p_email: string
          p_fulfillment: string
          p_language: string
          p_name: string
          p_phone: string
          p_ship_city: string
          p_ship_line1: string
          p_ship_line2: string
          p_ship_postal: string
          p_ship_state: string
          p_site_id: string
          p_skus: string[]
          p_tenant_id: string
          p_token: string
          p_zelle: boolean
        }
        Returns: {
          o_expires_at: string
          o_order_id: string
          o_order_number: string
          o_total: number
        }[]
      }
      storefront_restore_key: {
        Args: { p_id: string; p_ping_key: string }
        Returns: string
      }
      storefront_sandbox_claim: {
        Args: {
          p_code_hash: string
          p_token_hash: string
          p_token_hint: string
        }
        Returns: {
          o_email: string
          o_host: string
          o_site_id: string
        }[]
      }
      storefront_sandbox_request: {
        Args: {
          p_code_hash: string
          p_email: string
          p_host: string
          p_ip_hash: string
          p_purpose: string
        }
        Returns: string
      }
      storefront_sandbox_reset: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      storefront_sandbox_tenant: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      storefront_site_create_builder: {
        Args: {
          p_actor: string
          p_color: string
          p_hosts: string[]
          p_name: string
          p_order_template: string
          p_product_template: string
          p_style: string
          p_tenant_id: string
        }
        Returns: string
      }
      storefront_site_decide: {
        Args: {
          p_actor: string
          p_decision: string
          p_expect: string
          p_reason: string
          p_site_id: string
        }
        Returns: {
          o_from: string
          o_tenant_id: string
          o_to: string
        }[]
      }
      storefront_site_has_piece: {
        Args: { p_item_id: string; p_pieces: string }
        Returns: boolean
      }
      storefront_site_piece_counts: {
        Args: { p_tenant_id: string }
        Returns: {
          o_all: number
          o_with_photos: number
        }[]
      }
      storefront_site_request_approval: {
        Args: { p_actor: string; p_site_id: string; p_tenant_id: string }
        Returns: string
      }
      storefront_sold_item: {
        Args: { p_site_id: string; p_sku: string; p_tenant_id: string }
        Returns: {
          o_category: string
          o_description: string
          o_karat: string
          o_metal: string
          o_sku: string
          o_sold: boolean
        }[]
      }
      storefront_style_catalog_apply: {
        Args: {
          p_etag: string
          p_source_url: string
          p_styles: Json
          p_version: string
        }
        Returns: Json
      }
      storefront_template_ok: {
        Args: { p_hosts: string[]; p_placeholder: string; p_template: string }
        Returns: boolean
      }
      storefront_tenant_listed: { Args: { p_tenant: string }; Returns: boolean }
      storefront_wish_add: {
        Args: {
          p_email: string
          p_language: string
          p_name: string
          p_phone: string
          p_site_id: string
          p_sku: string
        }
        Returns: string
      }
      storefront_wish_add_core: {
        Args: {
          p_email: string
          p_item_id: string
          p_language: string
          p_name: string
          p_phone: string
          p_site_id: string
          p_tenant_id: string
        }
        Returns: string
      }
      storefront_wish_lead_dismiss: {
        Args: { p_actor: string; p_lead_id: string; p_tenant_id: string }
        Returns: string
      }
      storefront_wish_lead_link: {
        Args: {
          p_actor: string
          p_customer_id: string
          p_lead_id: string
          p_tenant_id: string
        }
        Returns: string
      }
      storefront_wish_match: {
        Args: { p_email: string; p_phone: string; p_tenant_id: string }
        Returns: string
      }
      storefront_wish_norm_email: { Args: { p: string }; Returns: string }
      storefront_wish_norm_phone: { Args: { p: string }; Returns: string }
      storefront_wish_put: {
        Args: {
          p_customer_id: string
          p_description: string
          p_item_id: string
          p_site_id: string
          p_tenant_id: string
        }
        Returns: string
      }
      storefront_wish_remove: {
        Args: {
          p_email: string
          p_phone: string
          p_site_id: string
          p_sku: string
        }
        Returns: string
      }
      supplier_catalog_counts: {
        Args: { p_connection_id: string; p_tenant_id: string }
        Returns: Json
      }
      supplier_catalog_import_finish: {
        Args: { p_error?: string; p_import_id: string; p_tenant_id: string }
        Returns: Json
      }
      supplier_catalog_import_start: {
        Args: {
          p_connection_id: string
          p_file_name: string
          p_kind: string
          p_tenant_id: string
          p_user_id: string
        }
        Returns: string
      }
      supplier_catalog_item_save: {
        Args: { p_connection_id: string; p_row: Json; p_tenant_id: string }
        Returns: string
      }
      supplier_catalog_load: {
        Args: {
          p_import_id: string
          p_problems?: Json
          p_rejected?: number
          p_rows: Json
          p_tenant_id: string
        }
        Returns: Json
      }
      supplier_catalog_search: {
        Args: {
          p_connection_id: string
          p_in_stock_only?: boolean
          p_limit?: number
          p_offset?: number
          p_tenant_id: string
          p_terms: string[]
        }
        Returns: {
          category: string
          connection_id: string
          cost: number
          description: string
          dimensions: string
          discontinued_at: string
          id: string
          image_urls: string[]
          in_stock: boolean
          karat: string
          last_seen_at: string
          metal: string
          msrp: number
          stock_qty: number
          style_number: string
          weight_grams: number
        }[]
      }
      tenant_apply_plan_store_type: {
        Args: { p_tenant: string }
        Returns: undefined
      }
      tenant_buy_hold_days: { Args: { p_tenant_id: string }; Returns: number }
      tenant_convert_to_chain: {
        Args: { p_actor: string; p_hq_name: string; p_shop_id: string }
        Returns: string
      }
      tenant_copy_setup: {
        Args: { p_actor: string; p_from: string; p_to: string }
        Returns: Json
      }
      tenant_grace_days: { Args: { p_tenant_id: string }; Returns: number }
      tenant_promo_price_set: {
        Args: {
          p_actor: string
          p_on: boolean
          p_reason?: string
          p_tenant: string
        }
        Returns: boolean
      }
      tenant_promo_reminded: { Args: { p_tenant: string }; Returns: boolean }
      tenant_promo_review_set: {
        Args: {
          p_actor: string
          p_kind: string
          p_on: boolean
          p_tenant: string
        }
        Returns: boolean
      }
      tenant_promo_start: {
        Args: { p_at: string; p_tenant: string }
        Returns: boolean
      }
      tenant_today: { Args: { p_tenant_id: string }; Returns: string }
      tenant_website_comp_set: {
        Args: {
          p_actor: string
          p_comp: boolean
          p_reason: string
          p_tenant: string
        }
        Returns: boolean
      }
      tender_check: {
        Args: { p_line: Json; p_tenant: string }
        Returns: Database["public"]["Enums"]["payment_method"]
      }
      tender_set: { Args: { p_line: Json }; Returns: undefined }
      text_campaign_claim: {
        Args: { p_limit?: number; p_per_tenant?: number }
        Returns: {
          body: string
          campaign_id: string
          customer_id: string
          language: string
          parts: number
          phone: string
          recipient_id: string
          tenant_id: string
        }[]
      }
      text_campaign_control: {
        Args: {
          p_action: string
          p_actor: string
          p_campaign: string
          p_expect: string
          p_tenant: string
        }
        Returns: string
      }
      text_campaign_cost_due: {
        Args: { p_before: string; p_limit: number }
        Returns: {
          recipient_id: string
          sent_at: string
          tenant_id: string
          twilio_sid: string
        }[]
      }
      text_campaign_cost_record: {
        Args: {
          p_parts: number
          p_price: number
          p_recipient_id: string
          p_status: string
        }
        Returns: boolean
      }
      text_campaign_cost_rows: {
        Args: { p_since: string }
        Returns: {
          campaign_id: string
          charged: number
          charged_checked: number
          checked: number
          checked_parts: number
          day: string
          overcounted: number
          tenant_id: string
          texts: number
          twilio_price: number
          undercounted: number
        }[]
      }
      text_campaign_counts: {
        Args: { p_campaigns: string[]; p_tenant: string }
        Returns: {
          campaign_id: string
          charged: number
          failed: number
          queued: number
          sending: number
          sent: number
          skipped: number
          unknown: number
        }[]
      }
      text_campaign_delete_draft: {
        Args: { p_campaign: string; p_tenant: string }
        Returns: undefined
      }
      text_campaign_leave_out: {
        Args: { p_campaign: string; p_recipient: string; p_tenant: string }
        Returns: boolean
      }
      text_campaign_maybe_finish: {
        Args: { p_campaign: string }
        Returns: undefined
      }
      text_campaign_quote: {
        Args: { p_campaign: string; p_tenant: string }
        Returns: {
          balance: number
          cost: number
          parts: number
          rate: number
          recipients: number
          registration_ok: boolean
        }[]
      }
      text_campaign_recipient_done: {
        Args: {
          p_error: string
          p_message_log_id: string
          p_parts: number
          p_recipient: string
          p_skip_reason: string
          p_status: string
        }
        Returns: number
      }
      text_campaign_registration_ok: {
        Args: { p_tenant: string }
        Returns: boolean
      }
      text_campaign_set_audience: {
        Args: {
          p_actor: string
          p_campaign: string
          p_filter: Json
          p_rows: Json
          p_tenant: string
        }
        Returns: number
      }
      text_campaign_start: {
        Args: {
          p_actor: string
          p_campaign: string
          p_expect_cost: number
          p_tenant: string
        }
        Returns: Json
      }
      text_cost_days_due: {
        Args: { p_since: string }
        Returns: {
          checked_at: string
          day: string
          tenant_id: string
        }[]
      }
      text_credit_adjust: {
        Args: {
          p_actor: string
          p_amount: number
          p_note: string
          p_tenant: string
        }
        Returns: string
      }
      text_credit_balance: { Args: { p_tenant: string }; Returns: number }
      text_credit_balances: {
        Args: Record<PropertyKey, never>
        Returns: {
          balance: number
          last_entry_at: string
          tenant_id: string
        }[]
      }
      text_credit_rate: { Args: Record<PropertyKey, never>; Returns: number }
      text_credit_statement: {
        Args: { p_limit?: number; p_tenant: string }
        Returns: {
          amount: number
          at: string
          campaign_id: string
          campaign_name: string
          day: string
          kind: string
          note: string
          parts: number
          texts: number
        }[]
      }
      text_credit_topup: {
        Args: {
          p_actor: string
          p_amount: number
          p_payment_intent: string
          p_session: string
          p_tenant: string
        }
        Returns: {
          created: boolean
          entry_id: string
        }[]
      }
      text_inbox_customers: {
        Args: { p_keys: string[]; p_tenant: string }
        Returns: {
          customer_id: string
          first_name: string
          language: string
          last_name: string
          phone_key: string
          text_consent: string
        }[]
      }
      text_inbox_outgoing: {
        Args: { p_key: string; p_limit?: number; p_tenant: string }
        Returns: {
          at: string
          body: string
          channel: string
          id: string
          kind: string
          status: string
        }[]
      }
      text_inbox_thread_channels: {
        Args: { p_keys: string[]; p_tenant: string }
        Returns: {
          channel: string
          phone_key: string
        }[]
      }
      text_inbox_threads: {
        Args: { p_limit?: number; p_tenant: string }
        Returns: {
          from_number: string
          last_inbound_at: string
          last_inbound_body: string
          last_inbound_channel: string
          last_opt_word: string
          last_outbound_at: string
          last_outbound_body: string
          last_outbound_channel: string
          phone_key: string
          unread: number
        }[]
      }
      text_phone_key: { Args: { p: string }; Returns: string }
      texting_marketing_resubmit: {
        Args: {
          p_actor: string
          p_failed_sid: string
          p_review: Json
          p_setup: string
        }
        Returns: boolean
      }
      texting_switch_sending: {
        Args: { p_check_only?: boolean; p_tenant: string; p_user: string }
        Returns: Json
      }
      ticket_counter_highest_used: {
        Args: { p_counter: string; p_tenant: string }
        Returns: number
      }
      ticket_counter_set_next: {
        Args: {
          p_actor: string
          p_counter: string
          p_next: number
          p_tenant: string
        }
        Returns: Json
      }
      ticket_counter_status: { Args: { p_tenant: string }; Returns: Json }
      timeclock_fix: {
        Args: {
          p_actor: string
          p_in: string
          p_out: string
          p_reason: string
          p_shift: string
          p_tenant: string
          p_user: string
        }
        Returns: string
      }
      timeclock_is_staff: {
        Args: { p_tenant: string; p_user: string }
        Returns: boolean
      }
      timeclock_overlaps: {
        Args: {
          p_in: string
          p_out: string
          p_skip: string
          p_tenant: string
          p_user: string
        }
        Returns: boolean
      }
      timeclock_punch: {
        Args: {
          p_actor: string
          p_method: string
          p_tenant: string
          p_user: string
        }
        Returns: Json
      }
      timeclock_void: {
        Args: {
          p_actor: string
          p_reason: string
          p_shift: string
          p_tenant: string
        }
        Returns: undefined
      }
      vendor_payment_record: {
        Args: { p_actor: string; p_payment: Json; p_tenant_id: string }
        Returns: string
      }
      vendor_payment_void: {
        Args: {
          p_actor: string
          p_payment_id: string
          p_reason: string
          p_tenant_id: string
        }
        Returns: undefined
      }
      voice_customers_by_name: {
        Args: { p_name: string; p_tenant: string }
        Returns: string[]
      }
      voice_customers_by_phone: {
        Args: { p_phone_key: string; p_tenant: string }
        Returns: string[]
      }
      voice_name_key: { Args: { p: string }; Returns: string }
      wish_heart_open_opportunity: { Args: { p_wish: string }; Returns: string }
      write_market_data_point: {
        Args: {
          p_amount: number
          p_est_value?: number
          p_item_category: Database["public"]["Enums"]["inventory_category"]
          p_item_description: string
          p_karat?: string
          p_metal_type?: Database["public"]["Enums"]["metal_type"]
          p_source_row_id: string
          p_source_table: string
          p_tenant_id: string
          p_transaction_date: string
          p_transaction_type: string
          p_weight_grams?: number
        }
        Returns: undefined
      }
      xpawn_import_apply: {
        Args: {
          p_actor: string
          p_dry: boolean
          p_from: number
          p_run: string
          p_tenant: string
          p_to: number
        }
        Returns: Json
      }
      xpawn_import_finish: {
        Args: {
          p_actor: string
          p_leave_out: boolean
          p_run: string
          p_tenant: string
        }
        Returns: Json
      }
      xpawn_import_plan: {
        Args: { p_run: string; p_tenant: string }
        Returns: Json
      }
      xpawn_import_stage_add: {
        Args: {
          p_events: Json
          p_items: Json
          p_loans: Json
          p_rate_approximated: number
          p_run: string
          p_skipped: Json
          p_skipped_open: Json
          p_tenant: string
        }
        Returns: Json
      }
      xpawn_import_start: {
        Args: { p_actor: string; p_source: Json; p_tenant: string }
        Returns: string
      }
    }
    Enums: {
      appraisal_photo_kind:
        | "front"
        | "back"
        | "detail"
        | "serial"
        | "cert"
        | "reference"
      appraisal_purpose:
        | "insurance"
        | "estate"
        | "sale"
        | "pawn_intake"
        | "collateral_review"
        | "customer_request"
      appraisal_status: "draft" | "finalized" | "voided"
      billing_cycle: "monthly" | "yearly"
      card_present_status:
        | "not_used"
        | "pending"
        | "succeeded"
        | "failed"
        | "refunded"
      comm_preference: "email" | "sms" | "whatsapp" | "none"
      custom_piece_category:
        | "ring"
        | "earrings"
        | "chain"
        | "bracelet"
        | "pendant"
        | "nameplate"
        | "grillz"
        | "other"
      custom_quote_line_kind:
        | "metal"
        | "wax"
        | "labor"
        | "stone"
        | "setting"
        | "extra"
      custom_quote_status:
        | "draft"
        | "sent"
        | "accepted"
        | "declined"
        | "expired"
        | "converted"
        | "voided"
      customer_doc_kind: "id_scan" | "signature"
      ebay_environment: "sandbox" | "production"
      ebay_listing_event_kind:
        | "create_offer"
        | "publish"
        | "update"
        | "end"
        | "sync"
        | "webhook_received"
      ebay_listing_format: "FIXED_PRICE" | "AUCTION"
      ebay_listing_status:
        | "draft"
        | "submitting"
        | "active"
        | "ended"
        | "sold"
        | "error"
      email_campaign_recipient_status:
        | "queued"
        | "sent"
        | "delivered"
        | "bounced"
        | "complained"
        | "failed"
        | "skipped"
      email_campaign_status:
        | "draft"
        | "scheduled"
        | "sending"
        | "sent"
        | "canceled"
      id_document_type:
        | "drivers_license"
        | "state_id"
        | "passport"
        | "military_id"
        | "permanent_resident_card"
        | "other"
      inventory_category:
        | "ring"
        | "necklace"
        | "bracelet"
        | "earrings"
        | "pendant"
        | "chain"
        | "watch"
        | "coin"
        | "bullion"
        | "loose_stone"
        | "electronics"
        | "tool"
        | "instrument"
        | "other"
        | "firearm"
      inventory_coating:
        | "none"
        | "gold_plated"
        | "gold_filled"
        | "vermeil"
        | "pvd"
      inventory_condition: "new" | "used" | "restored" | "vintage" | "antique"
      inventory_location:
        | "case"
        | "safe"
        | "vault"
        | "display"
        | "workshop"
        | "offsite"
        | "transfer"
      inventory_source:
        | "pawn_forfeit"
        | "bought"
        | "consigned"
        | "new_stock"
        | "repair_excess"
        | "abandoned_repair"
      inventory_status:
        | "available"
        | "held"
        | "sold"
        | "scrapped"
        | "transferred"
        | "returned"
        | "used_in_repair"
      laser_order_status:
        | "new"
        | "received"
        | "cut"
        | "done"
        | "rejected"
        | "cancelled"
      layaway_status: "active" | "completed" | "cancelled" | "defaulted"
      loan_event_type:
        | "issued"
        | "payment"
        | "extension"
        | "redemption"
        | "forfeiture"
        | "void"
      loan_status:
        | "active"
        | "extended"
        | "partial_paid"
        | "redeemed"
        | "forfeited"
        | "voided"
      message_channel: "sms" | "whatsapp" | "email"
      message_kind:
        | "loan_maturity_t7"
        | "loan_maturity_t1"
        | "loan_due_today"
        | "loan_overdue_t1"
        | "loan_overdue_t7"
        | "repair_ready"
        | "repair_pickup_reminder"
        | "layaway_payment_due"
        | "layaway_overdue"
        | "layaway_completed"
        | "custom"
        | "saas_trial_ending"
        | "saas_payment_failed"
        | "saas_payment_recovered"
        | "saas_subscription_cancelled"
        | "portal_invite"
        | "email_campaign"
        | "loan_final_notice"
        | "birthday_greeting"
        | "dormant_winback"
        | "forfeiture_winback"
        | "redemption_thankyou"
        | "repair_tracking_link"
        | "custom_quote_link"
        | "online_order_confirmed"
        | "online_order_ready"
        | "online_order_shipped"
        | "pawn_tracking_link"
        | "layaway_tracking_link"
        | "live_pay_link"
        | "support_ticket"
        | "repair_quote"
        | "clienteling_message"
        | "storefront_site_approval"
        | "storefront_sandbox_verify"
        | "saas_promo_ending"
        | "inbox_reply"
        | "ffl_buyer_link"
        | "campaign_text"
        | "saas_text_credit_low"
        | "appointment_reminder"
      message_status: "queued" | "sent" | "delivered" | "failed" | "opted_out"
      metal_purity:
        | "pure_24k"
        | "22k"
        | "18k"
        | "14k"
        | "10k"
        | "sterling_925"
        | "platinum_950"
        | "palladium_950"
        | "fine"
      metal_type:
        | "gold"
        | "silver"
        | "platinum"
        | "palladium"
        | "rose_gold"
        | "white_gold"
        | "tungsten"
        | "titanium"
        | "stainless_steel"
        | "mixed"
        | "none"
        | "other"
      payment_method:
        | "cash"
        | "card"
        | "check"
        | "other"
        | "store_credit"
        | "transfer"
        | "layaway_credit"
      police_report_format: "fl_leadsonline"
      register_session_status: "open" | "closed" | "reconciled"
      repair_event_type:
        | "intake"
        | "quote_set"
        | "approved"
        | "started"
        | "paused"
        | "resumed"
        | "parts_needed"
        | "parts_received"
        | "completed"
        | "pickup"
        | "abandoned_conversion"
        | "void"
        | "note"
        | "photo_added"
        | "assigned_to_tech"
        | "claimed_by_tech"
        | "qa_started"
        | "qa_completed"
        | "qa_returned"
        | "sent_out"
        | "workshop_returned"
      repair_photo_kind:
        | "intake"
        | "in_progress"
        | "final"
        | "reference"
        | "sendout_out"
        | "sendout_back"
      repair_status:
        | "intake"
        | "quoted"
        | "awaiting_approval"
        | "assigned"
        | "in_progress"
        | "needs_parts"
        | "tech_qa"
        | "ready"
        | "picked_up"
        | "abandoned"
        | "voided"
      return_status: "issued" | "voided"
      sale_kind: "retail" | "layaway" | "metal"
      sale_status:
        | "open"
        | "completed"
        | "voided"
        | "partial_returned"
        | "fully_returned"
      service_type:
        | "repair"
        | "stone_setting"
        | "sizing"
        | "restring"
        | "plating"
        | "engraving"
        | "nameplate"
        | "custom"
      subscription_status:
        | "trialing"
        | "active"
        | "past_due"
        | "cancelled"
        | "unpaid"
        | "incomplete"
        | "incomplete_expired"
      tenant_role:
        | "owner"
        | "chain_admin"
        | "manager"
        | "pawn_clerk"
        | "repair_tech"
        | "appraiser"
        | "client"
      tenant_type: "chain_hq" | "shop" | "standalone"
      text_consent: "not_asked" | "yes" | "no"
      transfer_status:
        | "pending"
        | "in_transit"
        | "received"
        | "cancelled"
        | "accepted"
        | "rejected"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      appraisal_photo_kind: [
        "front",
        "back",
        "detail",
        "serial",
        "cert",
        "reference",
      ],
      appraisal_purpose: [
        "insurance",
        "estate",
        "sale",
        "pawn_intake",
        "collateral_review",
        "customer_request",
      ],
      appraisal_status: ["draft", "finalized", "voided"],
      billing_cycle: ["monthly", "yearly"],
      card_present_status: [
        "not_used",
        "pending",
        "succeeded",
        "failed",
        "refunded",
      ],
      comm_preference: ["email", "sms", "whatsapp", "none"],
      custom_piece_category: [
        "ring",
        "earrings",
        "chain",
        "bracelet",
        "pendant",
        "nameplate",
        "grillz",
        "other",
      ],
      custom_quote_line_kind: [
        "metal",
        "wax",
        "labor",
        "stone",
        "setting",
        "extra",
      ],
      custom_quote_status: [
        "draft",
        "sent",
        "accepted",
        "declined",
        "expired",
        "converted",
        "voided",
      ],
      customer_doc_kind: ["id_scan", "signature"],
      ebay_environment: ["sandbox", "production"],
      ebay_listing_event_kind: [
        "create_offer",
        "publish",
        "update",
        "end",
        "sync",
        "webhook_received",
      ],
      ebay_listing_format: ["FIXED_PRICE", "AUCTION"],
      ebay_listing_status: [
        "draft",
        "submitting",
        "active",
        "ended",
        "sold",
        "error",
      ],
      email_campaign_recipient_status: [
        "queued",
        "sent",
        "delivered",
        "bounced",
        "complained",
        "failed",
        "skipped",
      ],
      email_campaign_status: [
        "draft",
        "scheduled",
        "sending",
        "sent",
        "canceled",
      ],
      id_document_type: [
        "drivers_license",
        "state_id",
        "passport",
        "military_id",
        "permanent_resident_card",
        "other",
      ],
      inventory_category: [
        "ring",
        "necklace",
        "bracelet",
        "earrings",
        "pendant",
        "chain",
        "watch",
        "coin",
        "bullion",
        "loose_stone",
        "electronics",
        "tool",
        "instrument",
        "other",
        "firearm",
      ],
      inventory_coating: [
        "none",
        "gold_plated",
        "gold_filled",
        "vermeil",
        "pvd",
      ],
      inventory_condition: ["new", "used", "restored", "vintage", "antique"],
      inventory_location: [
        "case",
        "safe",
        "vault",
        "display",
        "workshop",
        "offsite",
        "transfer",
      ],
      inventory_source: [
        "pawn_forfeit",
        "bought",
        "consigned",
        "new_stock",
        "repair_excess",
        "abandoned_repair",
      ],
      inventory_status: [
        "available",
        "held",
        "sold",
        "scrapped",
        "transferred",
        "returned",
        "used_in_repair",
      ],
      laser_order_status: [
        "new",
        "received",
        "cut",
        "done",
        "rejected",
        "cancelled",
      ],
      layaway_status: ["active", "completed", "cancelled", "defaulted"],
      loan_event_type: [
        "issued",
        "payment",
        "extension",
        "redemption",
        "forfeiture",
        "void",
      ],
      loan_status: [
        "active",
        "extended",
        "partial_paid",
        "redeemed",
        "forfeited",
        "voided",
      ],
      message_channel: ["sms", "whatsapp", "email"],
      message_kind: [
        "loan_maturity_t7",
        "loan_maturity_t1",
        "loan_due_today",
        "loan_overdue_t1",
        "loan_overdue_t7",
        "repair_ready",
        "repair_pickup_reminder",
        "layaway_payment_due",
        "layaway_overdue",
        "layaway_completed",
        "custom",
        "saas_trial_ending",
        "saas_payment_failed",
        "saas_payment_recovered",
        "saas_subscription_cancelled",
        "portal_invite",
        "email_campaign",
        "loan_final_notice",
        "birthday_greeting",
        "dormant_winback",
        "forfeiture_winback",
        "redemption_thankyou",
        "repair_tracking_link",
        "custom_quote_link",
        "online_order_confirmed",
        "online_order_ready",
        "online_order_shipped",
        "pawn_tracking_link",
        "layaway_tracking_link",
        "live_pay_link",
        "support_ticket",
        "repair_quote",
        "clienteling_message",
        "storefront_site_approval",
        "storefront_sandbox_verify",
        "saas_promo_ending",
        "inbox_reply",
        "ffl_buyer_link",
        "campaign_text",
        "saas_text_credit_low",
        "appointment_reminder",
      ],
      message_status: ["queued", "sent", "delivered", "failed", "opted_out"],
      metal_purity: [
        "pure_24k",
        "22k",
        "18k",
        "14k",
        "10k",
        "sterling_925",
        "platinum_950",
        "palladium_950",
        "fine",
      ],
      metal_type: [
        "gold",
        "silver",
        "platinum",
        "palladium",
        "rose_gold",
        "white_gold",
        "tungsten",
        "titanium",
        "stainless_steel",
        "mixed",
        "none",
        "other",
      ],
      payment_method: [
        "cash",
        "card",
        "check",
        "other",
        "store_credit",
        "transfer",
        "layaway_credit",
      ],
      police_report_format: ["fl_leadsonline"],
      register_session_status: ["open", "closed", "reconciled"],
      repair_event_type: [
        "intake",
        "quote_set",
        "approved",
        "started",
        "paused",
        "resumed",
        "parts_needed",
        "parts_received",
        "completed",
        "pickup",
        "abandoned_conversion",
        "void",
        "note",
        "photo_added",
        "assigned_to_tech",
        "claimed_by_tech",
        "qa_started",
        "qa_completed",
        "qa_returned",
        "sent_out",
        "workshop_returned",
      ],
      repair_photo_kind: [
        "intake",
        "in_progress",
        "final",
        "reference",
        "sendout_out",
        "sendout_back",
      ],
      repair_status: [
        "intake",
        "quoted",
        "awaiting_approval",
        "assigned",
        "in_progress",
        "needs_parts",
        "tech_qa",
        "ready",
        "picked_up",
        "abandoned",
        "voided",
      ],
      return_status: ["issued", "voided"],
      sale_kind: ["retail", "layaway", "metal"],
      sale_status: [
        "open",
        "completed",
        "voided",
        "partial_returned",
        "fully_returned",
      ],
      service_type: [
        "repair",
        "stone_setting",
        "sizing",
        "restring",
        "plating",
        "engraving",
        "nameplate",
        "custom",
      ],
      subscription_status: [
        "trialing",
        "active",
        "past_due",
        "cancelled",
        "unpaid",
        "incomplete",
        "incomplete_expired",
      ],
      tenant_role: [
        "owner",
        "chain_admin",
        "manager",
        "pawn_clerk",
        "repair_tech",
        "appraiser",
        "client",
      ],
      tenant_type: ["chain_hq", "shop", "standalone"],
      text_consent: ["not_asked", "yes", "no"],
      transfer_status: [
        "pending",
        "in_transit",
        "received",
        "cancelled",
        "accepted",
        "rejected",
      ],
    },
  },
} as const

// Hand-written aliases — re-exported so they survive every regen.
export * from './database-aliases'
