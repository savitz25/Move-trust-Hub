/**
 * Supabase Database types for Move Trust Hub (savitz25).
 * Regenerate after schema changes:
 *   npx supabase gen types typescript --project-id <ref> > types/supabase.ts
 */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type QuoteStatus = 'new' | 'contacted' | 'matched' | 'closed' | 'spam';
export type QuoteServiceType = 'moving' | 'auto-transport';

export type Database = {
  public: {
    Tables: {
      companies: {
        Row: {
          id: string;
          slug: string;
          name: string;
          logo: string | null;
          short_description: string | null;
          description: string | null;
          founded_year: number | null;
          headquarters: string | null;
          website: string | null;
          physical_address: string | null;
          phone: string | null;
          email: string | null;
          service_scope: string;
          coverage_counties: Json;
          usdot_number: string | null;
          mc_number: string | null;
          fmcsa_safety_rating: string | null;
          fmcsa_complaints: number;
          fmcsa_shipments: number;
          bbb_rating: string | null;
          bbb_accredited: boolean;
          overall_rating: number | null;
          review_count: number;
          reputation_score: number;
          years_in_business: number | null;
          avg_price_per_move: number | null;
          price_range: string | null;
          coverage: string | null;
          services: Json;
          specialties: Json;
          rating_breakdown: Json | null;
          is_verified: boolean;
          last_updated: string;
          fmcsa_last_checked: string | null;
          authority_active: boolean | null;
          out_of_service: boolean;
          complaints_last_12m: number;
          revocation_date: string | null;
          data_hash: string | null;
          fmcsa_legal_name: string | null;
          fmcsa_raw: Json | null;
          bbb_last_checked: string | null;
          complaints_last_36m: number;
          bbb_customer_reviews: number;
          bbb_data_hash: string | null;
          bbb_business_id: string | null;
          bbb_alert_count: number;
          bbb_raw: Json | null;
          google_data: Json | null;
          public_scrape_data: Json | null;
          created_at: string;
          updated_at: string;
        };
        Insert: Partial<Database['public']['Tables']['companies']['Row']>;
        Update: Partial<Database['public']['Tables']['companies']['Row']>;
        Relationships: [];
      };
      company_destination_assignments: {
        Row: {
          id: string;
          company_id: string;
          company_slug: string;
          state_slug: string;
          county_slug: string;
          destination_slug: string | null;
          headquarters: string | null;
          source: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          company_id: string;
          company_slug: string;
          state_slug: string;
          county_slug: string;
          destination_slug?: string | null;
          headquarters?: string | null;
          source?: string;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['company_destination_assignments']['Row']>;
        Relationships: [];
      };
      bbb_refresh_runs: {
        Row: {
          id: string;
          idempotency_key: string;
          mode: string;
          status: string;
          triggered_by: string;
          companies_total: number;
          companies_processed: number;
          companies_updated: number;
          companies_failed: number;
          changes_detected: number;
          error_summary: string | null;
          started_at: string;
          finished_at: string | null;
          metadata: Json | null;
        };
        Insert: Partial<Database['public']['Tables']['bbb_refresh_runs']['Row']>;
        Update: Partial<Database['public']['Tables']['bbb_refresh_runs']['Row']>;
        Relationships: [];
      };
      bbb_change_log: {
        Row: {
          id: string;
          run_id: string | null;
          company_id: string;
          company_slug: string | null;
          company_name: string | null;
          field_name: string;
          old_value: string | null;
          new_value: string | null;
          severity: string;
          created_at: string;
        };
        Insert: Partial<Database['public']['Tables']['bbb_change_log']['Row']>;
        Update: Partial<Database['public']['Tables']['bbb_change_log']['Row']>;
        Relationships: [];
      };
      fmcsa_refresh_runs: {
        Row: {
          id: string;
          idempotency_key: string;
          mode: string;
          status: string;
          triggered_by: string;
          companies_total: number;
          companies_processed: number;
          companies_updated: number;
          companies_failed: number;
          changes_detected: number;
          error_summary: string | null;
          started_at: string;
          finished_at: string | null;
          metadata: Json | null;
        };
        Insert: Partial<Database['public']['Tables']['fmcsa_refresh_runs']['Row']>;
        Update: Partial<Database['public']['Tables']['fmcsa_refresh_runs']['Row']>;
        Relationships: [];
      };
      fmcsa_change_log: {
        Row: {
          id: string;
          run_id: string | null;
          company_id: string;
          company_slug: string | null;
          company_name: string | null;
          field_name: string;
          old_value: string | null;
          new_value: string | null;
          severity: string;
          created_at: string;
        };
        Insert: Partial<Database['public']['Tables']['fmcsa_change_log']['Row']>;
        Update: Partial<Database['public']['Tables']['fmcsa_change_log']['Row']>;
        Relationships: [];
      };
      reviews: {
        Row: {
          id: string;
          company_id: string;
          author: string;
          rating: number;
          date: string;
          source: string;
          title: string | null;
          content: string;
          verified: boolean;
          location: string | null;
          created_at: string;
        };
        Insert: Partial<Database['public']['Tables']['reviews']['Row']>;
        Update: Partial<Database['public']['Tables']['reviews']['Row']>;
        Relationships: [];
      };
      quote_requests: {
        Row: {
          id: string;
          name: string;
          email: string;
          phone: string | null;
          from_zip: string;
          to_zip: string;
          move_date: string | null;
          home_size: string | null;
          estimated_volume: number | null;
          estimated_weight: number | null;
          inventory: Json | null;
          notes: string | null;
          destination_slug: string | null;
          market_priority: number | null;
          source: string | null;
          service_type: QuoteServiceType;
          auto_transport: Json | null;
          status: QuoteStatus;
          deleted_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          name: string;
          email: string;
          phone?: string | null;
          from_zip: string;
          to_zip: string;
          move_date?: string | null;
          home_size?: string | null;
          estimated_volume?: number | null;
          estimated_weight?: number | null;
          inventory?: Json | null;
          notes?: string | null;
          destination_slug?: string | null;
          market_priority?: number | null;
          source?: string | null;
          service_type?: QuoteServiceType;
          auto_transport?: Json | null;
          status?: QuoteStatus;
        };
        Update: Partial<Database['public']['Tables']['quote_requests']['Row']>;
        Relationships: [];
      };
      saved_quotes: {
        Row: {
          id: string;
          user_id: string;
          quote_request_id: string | null;
          label: string | null;
          payload: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          quote_request_id?: string | null;
          label?: string | null;
          payload?: Json;
        };
        Update: Partial<Database['public']['Tables']['saved_quotes']['Row']>;
        Relationships: [];
      };
      moving_companies: {
        Row: {
          id: string;
          dot_number: string | null;
          mc_number: string | null;
          slug: string;
          name: string;
          address: string | null;
          city: string | null;
          state: string | null;
          zip: string | null;
          phone: string | null;
          website: string | null;
          avg_rating: number;
          review_count: number;
          approved_review_count: number;
          legacy_company_id: string | null;
          source: string;
          created_at: string;
          updated_at: string;
        };
        Insert: Partial<Database['public']['Tables']['moving_companies']['Row']> & {
          slug: string;
          name: string;
        };
        Update: Partial<Database['public']['Tables']['moving_companies']['Row']>;
        Relationships: [];
      };
      company_reviews: {
        Row: {
          id: string;
          company_id: string;
          user_id: string | null;
          reviewer_name: string;
          reviewer_email: string;
          rating: number;
          title: string | null;
          content: string;
          photo_urls: Json;
          status: 'pending' | 'approved' | 'rejected';
          moderation_note: string | null;
          moderated_at: string | null;
          moderated_by: string | null;
          submitter_ip: string | null;
          email_hash: string;
          move_date: string | null;
          source_page: string | null;
          verification_tier: 'email_pending' | 'verified_mth';
          created_at: string;
          updated_at: string;
        };
        Insert: {
          company_id: string;
          reviewer_name: string;
          reviewer_email: string;
          rating: number;
          content: string;
          email_hash: string;
          verification_tier?: 'email_pending' | 'verified_mth';
          title?: string | null;
          photo_urls?: Json;
          status?: 'pending' | 'approved' | 'rejected';
          submitter_ip?: string | null;
          move_date?: string | null;
          source_page?: string | null;
          user_id?: string | null;
        };
        Update: Partial<Database['public']['Tables']['company_reviews']['Row']>;
        Relationships: [];
      };
      review_rate_limits: {
        Row: {
          id: string;
          ip_hash: string;
          email_hash: string | null;
          attempt_count: number;
          window_start: string;
          last_attempt_at: string;
        };
        Insert: {
          ip_hash: string;
          email_hash?: string | null;
        };
        Update: Partial<Database['public']['Tables']['review_rate_limits']['Row']>;
        Relationships: [];
      };
      dot_verifications: {
        Row: {
          id: string;
          dot_number: string;
          number_type: 'DOT' | 'MC';
          searched_at: string;
          user_ip: string | null;
          source_page: string | null;
        };
        Insert: {
          dot_number: string;
          number_type?: 'DOT' | 'MC';
          user_ip?: string | null;
          source_page?: string | null;
        };
        Update: Partial<Database['public']['Tables']['dot_verifications']['Row']>;
        Relationships: [];
      };
      company_suggestions: {
        Row: {
          id: string;
          name: string;
          usdot: string | null;
          mc_number: string | null;
          details: string | null;
          status: 'pending' | 'approved' | 'rejected';
          suggested_by_name: string | null;
          suggested_by_email: string | null;
          submitter_ip: string | null;
          ip_hash: string | null;
          email_hash: string | null;
          source_page: string | null;
          legal_name: string | null;
          headquarters: string | null;
          phone: string | null;
          contact_email: string | null;
          authority_status: string | null;
          fmcsa_preview: Json | null;
          fmcsa_raw: Json | null;
          google_data: Json | null;
          public_scrape_data: Json | null;
          company_id: string | null;
          moderation_note: string | null;
          moderated_at: string | null;
          moderated_by: string | null;
          service_scope: string;
          selected_counties: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          name: string;
          email_hash: string;
          usdot?: string | null;
          mc_number?: string | null;
          details?: string | null;
          status?: 'pending' | 'approved' | 'rejected';
          suggested_by_name?: string | null;
          suggested_by_email?: string | null;
          submitter_ip?: string | null;
          ip_hash?: string | null;
          source_page?: string | null;
          legal_name?: string | null;
          headquarters?: string | null;
          phone?: string | null;
          contact_email?: string | null;
          authority_status?: string | null;
          fmcsa_preview?: Json | null;
          fmcsa_raw?: Json | null;
          google_data?: Json | null;
          public_scrape_data?: Json | null;
          service_scope?: string;
          selected_counties?: Json;
        };
        Update: Partial<Database['public']['Tables']['company_suggestions']['Row']>;
        Relationships: [];
      };
      suggestion_rate_limits: {
        Row: {
          id: string;
          ip_hash: string;
          email_hash: string;
          created_at: string;
        };
        Insert: {
          ip_hash: string;
          email_hash: string;
        };
        Update: Partial<Database['public']['Tables']['suggestion_rate_limits']['Row']>;
        Relationships: [];
      };
      saved_comparisons: {
        Row: {
          id: string;
          user_id: string;
          company_slugs: string[];
          name: string | null;
          created_at: string;
          updated_at?: string | null;
          import_attempt_id?: string | null;
        };
        Insert: {
          user_id: string;
          company_slugs: string[];
          name?: string | null;
          import_attempt_id?: string | null;
        };
        Update: Partial<Database['public']['Tables']['saved_comparisons']['Row']>;
        Relationships: [];
      };
      user_profiles: {
        Row: {
          id: string;
          email: string;
          marketing_opt_in: boolean;
          mover_alerts_opt_in: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          email: string;
          marketing_opt_in?: boolean;
          mover_alerts_opt_in?: boolean;
        };
        Update: Partial<Database['public']['Tables']['user_profiles']['Row']>;
        Relationships: [];
      };
      saved_inventories: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          inventory: Json;
          mode: string | null;
          move_preset: string | null;
          total_volume: number | null;
          total_items: number | null;
          created_at: string;
          updated_at: string;
          import_attempt_id?: string | null;
        };
        Insert: {
          user_id: string;
          name?: string;
          inventory?: Json;
          mode?: string | null;
          move_preset?: string | null;
          total_volume?: number | null;
          total_items?: number | null;
          import_attempt_id?: string | null;
        };
        Update: Partial<Database['public']['Tables']['saved_inventories']['Row']>;
        Relationships: [];
      };
      saved_movers: {
        Row: {
          id: string;
          user_id: string;
          company_slug: string;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          company_slug: string;
          notes?: string | null;
        };
        Update: Partial<Database['public']['Tables']['saved_movers']['Row']>;
        Relationships: [];
      };
      saved_move_plans: {
        Row: {
          id: string;
          user_id: string;
          label: string | null;
          payload: Json;
          readiness_score: number | null;
          archived_at: string | null;
          origin_label: string | null;
          destination_label: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          label?: string | null;
          payload?: Json;
          readiness_score?: number | null;
          archived_at?: string | null;
          origin_label?: string | null;
          destination_label?: string | null;
        };
        Update: Partial<Database['public']['Tables']['saved_move_plans']['Row']>;
        Relationships: [];
      };
      magic_link_rate_limits: {
        Row: {
          email_hash: string;
          request_count: number;
          window_start: string;
          last_request_at: string;
        };
        Insert: {
          email_hash: string;
          request_count?: number;
          window_start?: string;
          last_request_at?: string;
        };
        Update: Partial<Database['public']['Tables']['magic_link_rate_limits']['Row']>;
        Relationships: [];
      };
      magic_link_ip_rate_limits: {
        Row: {
          ip_hash: string;
          request_count: number;
          window_start: string;
          last_request_at: string;
        };
        Insert: {
          ip_hash: string;
          request_count?: number;
          window_start?: string;
          last_request_at?: string;
        };
        Update: Partial<Database['public']['Tables']['magic_link_ip_rate_limits']['Row']>;
        Relationships: [];
      };
      my_move_activity_events: {
        Row: {
          id: string;
          user_id: string;
          event_type: string;
          metadata: Json;
          created_at: string;
        };
        Insert: {
          user_id: string;
          event_type: string;
          metadata?: Json;
        };
        Update: Partial<Database['public']['Tables']['my_move_activity_events']['Row']>;
        Relationships: [];
      };
    };
    Views: {
      quote_analytics_summary: {
        Row: {
          day: string;
          quotes: number;
          with_phone: number;
          attributed: number;
        };
        Relationships: [];
      };
    };
    Functions: {
      admin_list_my_move_users: {
        Args: {
          p_search?: string;
          p_sort_column?: string;
          p_sort_dir?: string;
          p_limit?: number;
          p_offset?: number;
        };
        Returns: {
          user_id: string;
          email: string;
          account_created_at: string;
          last_active_at: string;
          inventory_count: number;
          mover_count: number;
          comparison_count: number;
          emails_sent: number;
          total_count: number;
        }[];
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};