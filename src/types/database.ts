export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type UserRole =
  | "PLATFORM_ADMIN"
  | "RESEARCH_ADMIN"
  | "SUPPORT_AGENT"
  | "ORGANIZATION_OWNER"
  | "BUSINESS_MANAGER"
  | "BUSINESS_STAFF"
  | "INDIVIDUAL_USER";

export type OrgMemberRole = "OWNER" | "ADMIN" | "MANAGER" | "MEMBER" | "VIEWER";

export type BusinessStatus = "ACTIVE" | "INACTIVE" | "PENDING" | "SUSPENDED";

export type SubscriptionStatus = "ACTIVE" | "INACTIVE" | "PAST_DUE" | "CANCELLED" | "TRIAL";

export type PaymentStatus = "PENDING" | "COMPLETED" | "FAILED" | "REFUNDED" | "CANCELLED";

export type SourceStatus = "ACTIVE" | "INACTIVE" | "ERROR" | "PENDING_REVIEW";

export type IdeaStatus = "IDEA" | "PLANNING" | "STARTED" | "ARCHIVED";
export type IdeaSectionType = "market" | "plan" | "finance" | "inventory" | "report";
export type IdeaSectionStatus = "pending" | "generating" | "ready" | "failed";

export type ResearchJobStatus = "PENDING" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";

export interface AdminUserRow {
  id: string;
  email: string | null;
  full_name: string | null;
  phone: string | null;
  role: UserRole;
  country_code: string | null;
  onboarding_completed: boolean;
  is_suspended: boolean;
  suspended_reason: string | null;
  created_at: string;
  last_sign_in_at: string | null;
  business_count: number;
  total_count: number;
}

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          full_name: string | null;
          avatar_url: string | null;
          phone: string | null;
          country_code: string | null;
          language: string;
          role: UserRole;
          onboarding_completed: boolean;
          bio: string | null;
          is_suspended: boolean;
          suspended_at: string | null;
          suspended_reason: string | null;
          /** {"ai_tasks": false, ...}: missing = on (migration 032) */
          notification_prefs: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          full_name?: string | null;
          avatar_url?: string | null;
          phone?: string | null;
          country_code?: string | null;
          language?: string;
          role?: UserRole;
          onboarding_completed?: boolean;
          bio?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          full_name?: string | null;
          avatar_url?: string | null;
          phone?: string | null;
          country_code?: string | null;
          language?: string;
          role?: UserRole;
          onboarding_completed?: boolean;
          bio?: string | null;
          is_suspended?: boolean;
          suspended_at?: string | null;
          suspended_reason?: string | null;
          notification_prefs?: Json;
          updated_at?: string;
        };
        Relationships: [];
      };
      notifications: {
        Row: {
          id: string; user_id: string; type: string; data: Json; link: string | null;
          dedupe_key: string | null; broadcast_id: string | null; read_at: string | null; created_at: string;
          email_status: "pending" | "sending" | "sent" | "failed" | "skipped" | null;
          email_attempts: number; email_claimed_at: string | null; emailed_at: string | null;
        };
        Insert: { user_id: string; type: string; data?: Json; link?: string | null; dedupe_key?: string | null; broadcast_id?: string | null };
        /** Users may only change read_at */
        Update: { read_at?: string | null };
        Relationships: [];
      };
      notification_broadcasts: {
        Row: {
          id: string; created_by: string | null; audience: "all" | "role" | "user"; audience_value: string | null;
          title: Json; body: Json; link: string | null; recipients: number; send_email: boolean; created_at: string;
        };
        Insert: {
          created_by?: string | null; audience: "all" | "role" | "user"; audience_value?: string | null;
          title: Json; body: Json; link?: string | null; send_email?: boolean;
        };
        Update: { recipients?: number };
        Relationships: [];
      };
      organizations: {
        Row: {
          id: string;
          name: string;
          slug: string;
          description: string | null;
          logo_url: string | null;
          owner_id: string;
          country_code: string | null;
          website: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          slug: string;
          description?: string | null;
          logo_url?: string | null;
          owner_id: string;
          country_code?: string | null;
          website?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          name?: string;
          slug?: string;
          description?: string | null;
          logo_url?: string | null;
          country_code?: string | null;
          website?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      organization_members: {
        Row: {
          id: string;
          org_id: string;
          user_id: string;
          role: OrgMemberRole;
          invited_by: string | null;
          joined_at: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          org_id: string;
          user_id: string;
          role?: OrgMemberRole;
          invited_by?: string | null;
          joined_at?: string;
          created_at?: string;
        };
        Update: {
          role?: OrgMemberRole;
        };
        Relationships: [];
      };
      countries: {
        Row: {
          code: string;
          name: string;
          currency_code: string;
          currency_symbol: string;
          flag_emoji: string | null;
          is_active: boolean;
          sort_order: number;
        };
        Insert: {
          code: string;
          name: string;
          currency_code: string;
          currency_symbol: string;
          flag_emoji?: string | null;
          is_active?: boolean;
          sort_order?: number;
        };
        Update: {
          name?: string;
          currency_code?: string;
          currency_symbol?: string;
          flag_emoji?: string | null;
          is_active?: boolean;
          sort_order?: number;
        };
        Relationships: [];
      };
      country_settings: {
        Row: {
          id: string;
          country_code: string;
          setting_key: string;
          setting_value: string;
        };
        Insert: {
          id?: string;
          country_code: string;
          setting_key: string;
          setting_value: string;
        };
        Update: {
          setting_value?: string;
        };
        Relationships: [];
      };
      cities: {
        Row: {
          id: string;
          country_code: string;
          name: string;
          district: string | null;
          is_active: boolean;
        };
        Insert: {
          id?: string;
          country_code: string;
          name: string;
          district?: string | null;
          is_active?: boolean;
        };
        Update: {
          name?: string;
          district?: string | null;
          is_active?: boolean;
        };
        Relationships: [];
      };
      industries: {
        Row: {
          id: string;
          name: string;
          slug: string;
          description: string | null;
          parent_id: string | null;
          country_code: string | null;
          icon: string | null;
          is_active: boolean;
          sort_order: number;
        };
        Insert: {
          id?: string;
          name: string;
          slug: string;
          description?: string | null;
          parent_id?: string | null;
          country_code?: string | null;
          icon?: string | null;
          is_active?: boolean;
          sort_order?: number;
        };
        Update: {
          name?: string;
          slug?: string;
          description?: string | null;
          parent_id?: string | null;
          icon?: string | null;
          is_active?: boolean;
          sort_order?: number;
        };
        Relationships: [];
      };
      businesses: {
        Row: {
          id: string;
          org_id: string | null;
          owner_id: string;
          name: string;
          description: string | null;
          industry_id: string | null;
          country_code: string | null;
          city_id: string | null;
          address: string | null;
          phone: string | null;
          email: string | null;
          website: string | null;
          logo_url: string | null;
          status: BusinessStatus;
          founded_date: string | null;
          employee_count: number | null;
          annual_revenue: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          org_id?: string | null;
          owner_id: string;
          name: string;
          description?: string | null;
          industry_id?: string | null;
          country_code?: string | null;
          city_id?: string | null;
          address?: string | null;
          phone?: string | null;
          email?: string | null;
          website?: string | null;
          logo_url?: string | null;
          status?: BusinessStatus;
          founded_date?: string | null;
          employee_count?: number | null;
          annual_revenue?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          name?: string;
          description?: string | null;
          industry_id?: string | null;
          country_code?: string | null;
          city_id?: string | null;
          address?: string | null;
          phone?: string | null;
          email?: string | null;
          website?: string | null;
          logo_url?: string | null;
          status?: BusinessStatus;
          founded_date?: string | null;
          employee_count?: number | null;
          annual_revenue?: number | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "businesses_industry_id_fkey";
            columns: ["industry_id"];
            isOneToOne: false;
            referencedRelation: "industries";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "businesses_city_id_fkey";
            columns: ["city_id"];
            isOneToOne: false;
            referencedRelation: "cities";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "businesses_owner_id_fkey";
            columns: ["owner_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      business_members: {
        Row: {
          id: string;
          business_id: string;
          user_id: string;
          role: OrgMemberRole;
          created_at: string;
        };
        Insert: {
          id?: string;
          business_id: string;
          user_id: string;
          role?: OrgMemberRole;
          created_at?: string;
        };
        Update: {
          role?: OrgMemberRole;
        };
        Relationships: [];
      };
      business_goals: {
        Row: {
          id: string;
          business_id: string;
          title: string;
          description: string | null;
          target_value: number | null;
          target_date: string | null;
          achieved: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          business_id: string;
          title: string;
          description?: string | null;
          target_value?: number | null;
          target_date?: string | null;
          achieved?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          title?: string;
          description?: string | null;
          target_value?: number | null;
          target_date?: string | null;
          achieved?: boolean;
          updated_at?: string;
        };
        Relationships: [];
      };
      customers: {
        Row: {
          id: string;
          business_id: string;
          name: string;
          email: string | null;
          phone: string | null;
          address: string | null;
          notes: string | null;
          total_purchases: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          business_id: string;
          name: string;
          email?: string | null;
          phone?: string | null;
          address?: string | null;
          notes?: string | null;
          total_purchases?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          name?: string;
          email?: string | null;
          phone?: string | null;
          address?: string | null;
          notes?: string | null;
          total_purchases?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      suppliers: {
        Row: {
          id: string;
          business_id: string;
          name: string;
          email: string | null;
          phone: string | null;
          address: string | null;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          business_id: string;
          name: string;
          email?: string | null;
          phone?: string | null;
          address?: string | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          name?: string;
          email?: string | null;
          phone?: string | null;
          address?: string | null;
          notes?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      inventory_items: {
        Row: {
          id: string;
          business_id: string;
          name: string;
          sku: string | null;
          description: string | null;
          unit: string;
          unit_cost: number;
          selling_price: number;
          quantity_in_stock: number;
          reorder_point: number;
          supplier_id: string | null;
          is_active: boolean;
          category: string | null;
          planned_quantity: number | null;
          source_idea_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          business_id: string;
          name: string;
          category?: string | null;
          sku?: string | null;
          description?: string | null;
          unit?: string;
          unit_cost?: number;
          selling_price?: number;
          quantity_in_stock?: number;
          reorder_point?: number;
          supplier_id?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          name?: string;
          sku?: string | null;
          description?: string | null;
          unit?: string;
          unit_cost?: number;
          selling_price?: number;
          reorder_point?: number;
          supplier_id?: string | null;
          is_active?: boolean;
          category?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      stock_movements: {
        Row: {
          id: string;
          business_id: string;
          item_id: string;
          kind: "start" | "in" | "out" | "count";
          change: number;
          quantity_after: number;
          unit_cost: number | null;
          note: string | null;
          movement_date: string;
          transaction_id: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      expense_categories: {
        Row: {
          id: string;
          business_id: string;
          name: string;
          description: string | null;
          color: string | null;
          parent_id: string | null;
          applies_to: "INCOME" | "EXPENSE";
          sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          business_id: string;
          name: string;
          description?: string | null;
          color?: string | null;
          parent_id?: string | null;
          applies_to?: "INCOME" | "EXPENSE";
          sort_order?: number;
          created_at?: string;
        };
        Update: {
          name?: string;
          description?: string | null;
          color?: string | null;
          parent_id?: string | null;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      transactions: {
        Row: {
          id: string;
          business_id: string;
          type: "INCOME" | "EXPENSE" | "TRANSFER";
          category_id: string | null;
          customer_id: string | null;
          supplier_id: string | null;
          amount: number;
          currency: string;
          description: string | null;
          reference: string | null;
          transaction_date: string;
          receipt_url: string | null;
          metadata: Json;
          created_by: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          business_id: string;
          type: "INCOME" | "EXPENSE" | "TRANSFER";
          category_id?: string | null;
          customer_id?: string | null;
          supplier_id?: string | null;
          amount: number;
          currency?: string;
          description?: string | null;
          reference?: string | null;
          transaction_date?: string;
          receipt_url?: string | null;
          metadata?: Json;
          created_by: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          type?: "INCOME" | "EXPENSE" | "TRANSFER";
          category_id?: string | null;
          customer_id?: string | null;
          supplier_id?: string | null;
          amount?: number;
          description?: string | null;
          reference?: string | null;
          transaction_date?: string;
          receipt_url?: string | null;
          metadata?: Json;
          updated_at?: string;
        };
        Relationships: [];
      };
      employees: {
        Row: {
          id: string;
          business_id: string;
          full_name: string;
          email: string | null;
          phone: string | null;
          position: string | null;
          department: string | null;
          salary: number | null;
          salary_currency: string;
          hire_date: string | null;
          end_date: string | null;
          is_active: boolean;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          business_id: string;
          full_name: string;
          email?: string | null;
          phone?: string | null;
          position?: string | null;
          department?: string | null;
          salary?: number | null;
          salary_currency?: string;
          hire_date?: string | null;
          end_date?: string | null;
          is_active?: boolean;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          full_name?: string;
          email?: string | null;
          phone?: string | null;
          position?: string | null;
          department?: string | null;
          salary?: number | null;
          hire_date?: string | null;
          end_date?: string | null;
          is_active?: boolean;
          notes?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      business_plans: {
        Row: {
          id: string;
          business_id: string;
          created_by: string | null;
          idea_id: string | null;
          title: string;
          status: string;
          content: Json;
          version: number;
          published_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          business_id: string;
          created_by?: string | null;
          idea_id?: string | null;
          title: string;
          status?: string;
          content?: Json;
          version?: number;
          published_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          title?: string;
          status?: string;
          content?: Json;
          version?: number;
          published_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      business_reports: {
        Row: {
          id: string;
          business_id: string;
          month: string;
          content: Json;
          facts: Json;
          language: "en" | "rw" | "fr";
          model_version_id: string | null;
          prompt_version_id: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          business_id: string;
          month: string;
          content: Json;
          facts?: Json;
          language?: "en" | "rw" | "fr";
          model_version_id?: string | null;
          prompt_version_id?: string | null;
          created_by?: string | null;
        };
        Update: never;
        Relationships: [];
      };
      business_plan_versions: {
        Row: {
          id: string;
          plan_id: string;
          business_id: string;
          version_no: number;
          content: Json;
          source: "copy" | "user" | "restore" | "new";
          note: string | null;
          restored_from: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      financial_forecasts: {
        Row: {
          id: string;
          business_id: string | null;
          idea_id: string | null;
          created_by: string;
          title: string;
          period_months: number;
          assumptions: Json;
          scenarios: Json;
          results: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          business_id?: string | null;
          idea_id?: string | null;
          created_by: string;
          title: string;
          period_months?: number;
          assumptions?: Json;
          scenarios?: Json;
          results?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          title?: string;
          period_months?: number;
          assumptions?: Json;
          scenarios?: Json;
          results?: Json;
          updated_at?: string;
        };
        Relationships: [];
      };
      subscription_plans: {
        Row: {
          id: string;
          name: string;
          slug: string;
          description: string | null;
          price_rwf: number;
          interval: string;
          features: Json;
          limits: Json;
          is_active: boolean;
          sort_order: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          slug: string;
          description?: string | null;
          price_rwf: number;
          interval?: string;
          features?: Json;
          limits?: Json;
          is_active?: boolean;
          sort_order?: number;
          created_at?: string;
        };
        Update: {
          name?: string;
          description?: string | null;
          price_rwf?: number;
          interval?: string;
          features?: Json;
          limits?: Json;
          is_active?: boolean;
          sort_order?: number;
        };
        Relationships: [];
      };
      subscriptions: {
        Row: {
          id: string;
          user_id: string;
          org_id: string | null;
          plan_id: string;
          status: SubscriptionStatus;
          started_at: string;
          expires_at: string | null;
          cancelled_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          org_id?: string | null;
          plan_id: string;
          status?: SubscriptionStatus;
          started_at?: string;
          expires_at?: string | null;
          cancelled_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          status?: SubscriptionStatus;
          expires_at?: string | null;
          cancelled_at?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "subscriptions_plan_id_fkey";
            columns: ["plan_id"];
            isOneToOne: false;
            referencedRelation: "subscription_plans";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "subscriptions_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      payments: {
        Row: {
          id: string;
          user_id: string;
          subscription_id: string | null;
          amount: number;
          currency: string;
          status: PaymentStatus;
          provider: string;
          provider_reference: string | null;
          phone_number: string | null;
          idempotency_key: string;
          metadata: Json;
          plan_id: string | null;
          environment: string | null;
          expires_at: string | null;
          failure_reason: string | null;
          completed_at: string | null;
          checked_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          subscription_id?: string | null;
          plan_id?: string | null;
          environment?: string | null;
          expires_at?: string | null;
          failure_reason?: string | null;
          amount: number;
          currency?: string;
          status?: PaymentStatus;
          provider: string;
          provider_reference?: string | null;
          phone_number?: string | null;
          idempotency_key: string;
          metadata?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          status?: PaymentStatus;
          provider_reference?: string | null;
          subscription_id?: string | null;
          failure_reason?: string | null;
          expires_at?: string | null;
          checked_at?: string | null;
          completed_at?: string | null;
          metadata?: Json;
          updated_at?: string;
        };
        Relationships: [];
      };
      platform_settings: {
        Row: { key: string; value: Json; updated_by: string | null; updated_at: string };
        Insert: { key: string; value: Json; updated_by?: string | null };
        Update: { value?: Json; updated_by?: string | null; updated_at?: string };
        Relationships: [];
      };
      payment_providers: {
        Row: {
          provider: string;
          display_name: string;
          enabled: boolean;
          environment: string;
          receiving_number: string | null;
          receiving_name: string | null;
          config: Json;
          secrets_encrypted: string | null;
          secrets_hint: Json;
          secrets_updated_at: string | null;
          updated_by: string | null;
          updated_at: string;
        };
        Insert: {
          provider: string;
          display_name: string;
          enabled?: boolean;
          environment?: string;
          receiving_number?: string | null;
          receiving_name?: string | null;
          config?: Json;
          secrets_encrypted?: string | null;
          secrets_hint?: Json;
          secrets_updated_at?: string | null;
          updated_by?: string | null;
        };
        Update: {
          display_name?: string;
          enabled?: boolean;
          environment?: string;
          receiving_number?: string | null;
          receiving_name?: string | null;
          config?: Json;
          secrets_encrypted?: string | null;
          secrets_hint?: Json;
          secrets_updated_at?: string | null;
          updated_by?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      invoices: {
        Row: {
          id: string;
          user_id: string;
          subscription_id: string | null;
          payment_id: string | null;
          invoice_number: string;
          amount: number;
          currency: string;
          issued_at: string;
          due_at: string | null;
          paid_at: string | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          subscription_id?: string | null;
          payment_id?: string | null;
          invoice_number: string;
          amount: number;
          currency?: string;
          issued_at?: string;
          due_at?: string | null;
          paid_at?: string | null;
        };
        Update: {
          payment_id?: string | null;
          due_at?: string | null;
          paid_at?: string | null;
        };
        Relationships: [];
      };
      audit_logs: {
        Row: {
          id: string;
          user_id: string | null;
          action: string;
          resource_type: string;
          resource_id: string | null;
          metadata: Json;
          ip_address: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string | null;
          action: string;
          resource_type: string;
          resource_id?: string | null;
          metadata?: Json;
          ip_address?: string | null;
          created_at?: string;
        };
        Update: Record<string, never>;
        Relationships: [];
      };
      business_ideas: {
        Row: {
          id: string;
          user_id: string;
          conversation_id: string | null;
          business_id: string | null;
          title: string;
          summary: string | null;
          industry_name: string | null;
          industry_id: string | null;
          location: string | null;
          startup_cost_rwf: number | null;
          monthly_revenue_rwf: number | null;
          target_customers: string | null;
          revenue_model: string | null;
          next_steps: Json;
          risks: Json;
          details: Json;
          status: IdeaStatus;
          started_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          conversation_id?: string | null;
          business_id?: string | null;
          title: string;
          summary?: string | null;
          industry_name?: string | null;
          industry_id?: string | null;
          location?: string | null;
          startup_cost_rwf?: number | null;
          monthly_revenue_rwf?: number | null;
          target_customers?: string | null;
          revenue_model?: string | null;
          next_steps?: Json;
          risks?: Json;
          details?: Json;
          status?: IdeaStatus;
          started_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          business_id?: string | null;
          title?: string;
          summary?: string | null;
          industry_name?: string | null;
          industry_id?: string | null;
          location?: string | null;
          startup_cost_rwf?: number | null;
          monthly_revenue_rwf?: number | null;
          target_customers?: string | null;
          revenue_model?: string | null;
          next_steps?: Json;
          risks?: Json;
          details?: Json;
          status?: IdeaStatus;
          started_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      idea_sections: {
        Row: {
          id: string;
          idea_id: string;
          user_id: string;
          section_type: IdeaSectionType;
          current_version_id: string | null;
          status: IdeaSectionStatus;
          last_error: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      idea_section_versions: {
        Row: {
          id: string;
          section_id: string;
          idea_id: string;
          user_id: string;
          section_type: IdeaSectionType;
          version_no: number;
          content: Json;
          source: "ai" | "user" | "restore";
          instruction: string | null;
          restored_from: string | null;
          model_version_id: string | null;
          prompt_version_id: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      idea_financial_lines: {
        Row: {
          id: string;
          version_id: string;
          idea_id: string;
          user_id: string;
          kind: "startup" | "monthly_cost" | "revenue";
          label: string;
          amount: number;
          note: string | null;
          sort_order: number;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      idea_inventory_lines: {
        Row: {
          id: string;
          version_id: string;
          idea_id: string;
          user_id: string;
          name: string;
          category: string | null;
          quantity: number;
          unit: string | null;
          unit_cost: number;
          supplier_hint: string | null;
          sort_order: number;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      idea_revisions: {
        Row: {
          id: string;
          idea_id: string;
          user_id: string;
          revision_no: number;
          title: string;
          summary: string | null;
          industry_name: string | null;
          location: string | null;
          startup_cost_rwf: number | null;
          monthly_revenue_rwf: number | null;
          target_customers: string | null;
          revenue_model: string | null;
          next_steps: Json;
          risks: Json;
          changed_by: string | null;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      ai_conversations: {
        Row: {
          id: string;
          user_id: string;
          business_id: string | null;
          idea_id: string | null;
          title: string | null;
          context: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          business_id?: string | null;
          idea_id?: string | null;
          title?: string | null;
          context?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          title?: string | null;
          context?: Json;
          business_id?: string | null;
          idea_id?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      ai_messages: {
        Row: {
          id: string;
          conversation_id: string;
          role: string;
          content: string;
          metadata: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          conversation_id: string;
          role: string;
          content: string;
          metadata?: Json;
          created_at?: string;
        };
        /** Only metadata changes (e.g. saved translations); messages themselves are never edited */
        Update: { metadata?: Json };
        Relationships: [];
      };
      ai_model_versions: {
        Row: {
          id: string;
          version_name: string;
          provider: string;
          model_id: string;
          embedding_model: string;
          configuration: Json;
          is_active: boolean;
          activated_at: string | null;
          deactivated_at: string | null;
          notes: string | null;
          /** "advanced" = big analysis (OpenAI), "standard" = everyday tasks (Gemini) */
          tier: "standard" | "advanced";
          created_at: string;
        };
        Insert: {
          id?: string;
          version_name: string;
          tier?: "standard" | "advanced";
          provider?: string;
          model_id: string;
          embedding_model?: string;
          configuration?: Json;
          is_active?: boolean;
          activated_at?: string | null;
          deactivated_at?: string | null;
          notes?: string | null;
          created_at?: string;
        };
        Update: {
          version_name?: string;
          model_id?: string;
          embedding_model?: string;
          configuration?: Json;
          is_active?: boolean;
          activated_at?: string | null;
          deactivated_at?: string | null;
          notes?: string | null;
        };
        Relationships: [];
      };
      ai_prompt_versions: {
        Row: {
          id: string;
          name: string;
          prompt_type: string;
          content: string;
          variables: Json;
          is_active: boolean;
          model_version_id: string | null;
          activated_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          prompt_type: string;
          content: string;
          variables?: Json;
          is_active?: boolean;
          model_version_id?: string | null;
          activated_at?: string | null;
          created_at?: string;
        };
        Update: {
          name?: string;
          content?: string;
          variables?: Json;
          is_active?: boolean;
          model_version_id?: string | null;
          activated_at?: string | null;
        };
        Relationships: [];
      };
      ai_feedback: {
        Row: {
          id: string;
          user_id: string;
          message_id: string | null;
          rating: number | null;
          feedback_type: string | null;
          comment: string | null;
          is_anonymous: boolean;
          model_version_id: string | null;
          prompt_version_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          message_id?: string | null;
          rating?: number | null;
          feedback_type?: string | null;
          comment?: string | null;
          is_anonymous?: boolean;
          created_at?: string;
        };
        Update: {
          rating?: number | null;
          comment?: string | null;
        };
        Relationships: [];
      };
      ai_recommendations: {
        Row: {
          id: string;
          user_id: string;
          business_id: string | null;
          rec_type: string;
          title: string;
          content: string;
          evidence: Json;
          confidence: number;
          acted_upon: boolean | null;
          outcome_notes: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          business_id?: string | null;
          rec_type: string;
          title: string;
          content: string;
          evidence?: Json;
          confidence?: number;
          acted_upon?: boolean | null;
          outcome_notes?: string | null;
          created_at?: string;
        };
        Update: {
          acted_upon?: boolean | null;
          outcome_notes?: string | null;
        };
        Relationships: [];
      };
      research_sources: {
        Row: {
          id: string;
          name: string;
          slug: string;
          description: string | null;
          url: string;
          country_code: string | null;
          source_type: string;
          reliability_score: number;
          status: string;
          crawl_config: Json;
          last_crawled_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          slug: string;
          description?: string | null;
          url: string;
          country_code?: string | null;
          source_type?: string;
          reliability_score?: number;
          status?: string;
          crawl_config?: Json;
          last_crawled_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          name?: string;
          description?: string | null;
          url?: string;
          reliability_score?: number;
          status?: string;
          crawl_config?: Json;
          last_crawled_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      market_insights: {
        Row: {
          id: string;
          country_code: string;
          industry_id: string | null;
          insight_type: string;
          title: string;
          content: string;
          data_points: Json;
          source_ids: string[];
          confidence: number;
          valid_until: string | null;
          city_id: string | null;
          origin: "ai" | "staff";
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          country_code: string;
          industry_id?: string | null;
          insight_type: string;
          title: string;
          content: string;
          data_points?: Json;
          source_ids?: string[];
          confidence?: number;
          valid_until?: string | null;
          city_id?: string | null;
          origin?: "ai" | "staff";
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          title?: string;
          content?: string;
          insight_type?: string;
          industry_id?: string | null;
          city_id?: string | null;
          source_ids?: string[];
          data_points?: Json;
          confidence?: number;
          valid_until?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      research_jobs: {
        Row: {
          id: string;
          source_id: string | null;
          status: ResearchJobStatus;
          job_type: string;
          config: Json;
          result_summary: Json | null;
          error_message: string | null;
          started_at: string | null;
          completed_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          source_id?: string | null;
          status?: ResearchJobStatus;
          job_type?: string;
          config?: Json;
          result_summary?: Json | null;
          error_message?: string | null;
          started_at?: string | null;
          completed_at?: string | null;
          created_at?: string;
        };
        Update: {
          status?: ResearchJobStatus;
          result_summary?: Json | null;
          error_message?: string | null;
          started_at?: string | null;
          completed_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "research_jobs_source_id_fkey";
            columns: ["source_id"];
            isOneToOne: false;
            referencedRelation: "research_sources";
            referencedColumns: ["id"];
          },
        ];
      };
      ai_usage_log: {
        Row: {
          id: string;
          user_id: string | null;
          task: string;
          requested_tier: "standard" | "advanced";
          used_tier: "standard" | "advanced" | null;
          provider: string | null;
          model_id: string | null;
          model_version_id: string | null;
          fell_back: boolean;
          limited: boolean;
          error: string | null;
          latency_ms: number | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string | null;
          task: string;
          requested_tier: "standard" | "advanced";
          used_tier?: "standard" | "advanced" | null;
          provider?: string | null;
          model_id?: string | null;
          model_version_id?: string | null;
          fell_back?: boolean;
          limited?: boolean;
          error?: string | null;
          latency_ms?: number | null;
          created_at?: string;
        };
        Update: Record<string, never>;
        Relationships: [];
      };
      knowledge_chunks: {
        Row: {
          id: string;
          document_id: string;
          chunk_index: number;
          content: string;
          embedding: string | null;
          country_code: string | null;
          industry_id: string | null;
          chunk_type: string;
          metadata: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          document_id: string;
          chunk_index: number;
          content: string;
          embedding?: string | null;
          country_code?: string | null;
          industry_id?: string | null;
          chunk_type?: string;
          metadata?: Json;
        };
        Update: {
          embedding?: string | null;
          metadata?: Json;
        };
        Relationships: [];
      };
      ai_evaluation_runs: {
        Row: {
          id: string;
          model_version_id: string | null;
          prompt_version_id: string | null;
          eval_type: string;
          config: Json;
          results: Json;
          score: number | null;
          passed: boolean | null;
          notes: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          model_version_id?: string | null;
          prompt_version_id?: string | null;
          eval_type: string;
          config?: Json;
          results?: Json;
          score?: number | null;
          passed?: boolean | null;
          notes?: string | null;
        };
        Update: never;
        Relationships: [];
      };
      research_documents: {
        Row: {
          id: string;
          source_id: string | null;
          job_id: string | null;
          title: string | null;
          url: string | null;
          content_hash: string;
          country_code: string | null;
          industry_id: string | null;
          published_at: string | null;
          language: string;
          is_approved: boolean;
          is_quarantined: boolean;
          metadata: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          source_id?: string | null;
          job_id?: string | null;
          title?: string | null;
          url?: string | null;
          content_hash: string;
          country_code?: string | null;
          industry_id?: string | null;
          published_at?: string | null;
          language?: string;
          is_approved?: boolean;
          is_quarantined?: boolean;
          metadata?: Json;
          created_at?: string;
        };
        Update: {
          title?: string | null;
          is_approved?: boolean;
          is_quarantined?: boolean;
          metadata?: Json;
        };
        Relationships: [
          {
            foreignKeyName: "research_documents_source_id_fkey";
            columns: ["source_id"];
            isOneToOne: false;
            referencedRelation: "research_sources";
            referencedColumns: ["id"];
          },
        ];
      };
      ai_update_proposals: {
        Row: {
          id: string;
          proposal_type: string;
          current_version: Json;
          proposed_version: Json;
          improvements: string[] | null;
          risks: string[] | null;
          eval_run_id: string | null;
          status: string;
          prompt_type: string | null;
          title: string | null;
          summary: string | null;
          origin: "auto" | "manual";
          feedback_ids: string[];
          reviewed_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          proposal_type: string;
          prompt_type?: string | null;
          title?: string | null;
          summary?: string | null;
          origin?: "auto" | "manual";
          feedback_ids?: string[];
          current_version?: Json;
          proposed_version?: Json;
          improvements?: string[] | null;
          risks?: string[] | null;
          eval_run_id?: string | null;
          status?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          status?: string;
          eval_run_id?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      ai_update_approvals: {
        Row: {
          id: string;
          proposal_id: string;
          reviewed_by: string;
          decision: string;
          reason: string | null;
          reviewed_at: string;
        };
        Insert: {
          id?: string;
          proposal_id: string;
          reviewed_by: string;
          decision: string;
          reason?: string | null;
          reviewed_at?: string;
        };
        Update: Record<string, never>;
        Relationships: [];
      };
      ai_release_history: {
        Row: {
          id: string;
          release_name: string;
          model_version_id: string | null;
          previous_version_id: string | null;
          approval_id: string | null;
          rollback_available: boolean;
          rolled_back_at: string | null;
          notes: string | null;
          prompt_version_id: string | null;
          previous_prompt_version_id: string | null;
          proposal_id: string | null;
          released_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          release_name: string;
          model_version_id?: string | null;
          previous_version_id?: string | null;
          approval_id?: string | null;
          rollback_available?: boolean;
          rolled_back_at?: string | null;
          notes?: string | null;
          created_at?: string;
        };
        Update: {
          rollback_available?: boolean;
          rolled_back_at?: string | null;
          notes?: string | null;
        };
        Relationships: [];
      };
      payment_webhook_events: {
        Row: {
          id: string;
          provider: string;
          event_type: string;
          event_id: string;
          payload: Json;
          processed: boolean;
          processed_at: string | null;
          error: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          provider: string;
          event_type: string;
          event_id: string;
          payload: Json;
          processed?: boolean;
          processed_at?: string | null;
          error?: string | null;
          created_at?: string;
        };
        Update: {
          processed?: boolean;
          processed_at?: string | null;
          error?: string | null;
        };
        Relationships: [];
      };
      admin_actions: {
        Row: {
          id: string;
          admin_id: string;
          action_type: string;
          target_id: string | null;
          target_type: string | null;
          details: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          admin_id: string;
          action_type: string;
          target_id?: string | null;
          target_type?: string | null;
          details?: Json;
          created_at?: string;
        };
        Update: Record<string, never>;
        Relationships: [];
      };
      consent_records: {
        Row: {
          id: string;
          user_id: string;
          consent_type: string;
          granted: boolean;
          granted_at: string | null;
          revoked_at: string | null;
          metadata: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          consent_type: string;
          granted?: boolean;
          granted_at?: string | null;
          revoked_at?: string | null;
          metadata?: Json;
          created_at?: string;
        };
        Update: {
          granted?: boolean;
          granted_at?: string | null;
          revoked_at?: string | null;
        };
        Relationships: [];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      admin_list_users: {
        Args: {
          p_search?: string | null;
          p_role?: UserRole | null;
          p_limit?: number;
          p_offset?: number;
        };
        Returns: AdminUserRow[];
      };
      get_active_ai_config: {
        Args: { p_prompt_type: string };
        Returns: Json;
      };
      complete_payment: {
        Args: { p_payment_id: string; p_reported_amount: number; p_financial_id?: string; p_manual_by?: string; p_note?: string };
        Returns: Json;
      };
      available_payment_providers: {
        Args: Record<string, never>;
        Returns: { provider: string; display_name: string; environment: string }[];
      };
      notify: {
        Args: { p_user: string; p_type: string; p_data?: Json; p_link?: string | null; p_dedupe?: string | null };
        Returns: string | null;
      };
      send_broadcast: {
        Args: { p_broadcast: string };
        Returns: number;
      };
      broadcast_read_counts: {
        Args: Record<string, never>;
        Returns: { broadcast_id: string; read_count: number; email_count: number }[];
      };
      admin_delete_user: {
        Args: { p_user: string };
        Returns: string;
      };
      market_facts: {
        Args: { p_country?: string; p_industry?: string | null; p_city?: string | null; p_type?: string | null; p_search?: string | null; p_general?: boolean; p_limit?: number };
        Returns: {
          id: string; insight_type: string; title: string; content: string; confidence: number; valid_until: string | null;
          created_at: string; updated_at: string; origin: "ai" | "staff";
          industry_id: string | null; industry_name: string | null; city_id: string | null; city_name: string | null;
          sources: { name: string; url: string }[];
        }[];
      };
      save_business_plan_version: {
        Args: { p_plan: string; p_content: Json; p_source?: "copy" | "user" | "restore" | "new"; p_note?: string | null; p_restored_from?: string | null };
        Returns: Json;
      };
      create_business_plan: {
        Args: { p_business: string; p_title: string; p_content?: Json; p_source?: "copy" | "user" | "restore" | "new"; p_idea?: string | null };
        Returns: string;
      };
      rename_business_plan: {
        Args: { p_plan: string; p_title: string };
        Returns: undefined;
      };
      copy_idea_plan_to_business: {
        Args: { p_idea: string };
        Returns: string | null;
      };
      copy_idea_inventory_to_business: {
        Args: { p_idea: string };
        Returns: number;
      };
      record_stock_movement: {
        Args: {
          p_item: string; p_kind: "in" | "out" | "count"; p_quantity: number; p_unit_cost?: number | null;
          p_note?: string | null; p_date?: string | null; p_record_money?: boolean;
        };
        Returns: { quantity_after: number; transaction_id: string | null };
      };
      claim_notification_emails: {
        Args: { p_limit?: number };
        Returns: {
          id: string; user_id: string; type: string; data: Json; link: string | null; created_at: string;
          email: string | null; full_name: string | null; language: string | null;
        }[];
      };
      finish_notification_emails: {
        Args: { p_sent: string[]; p_failed: string[]; p_skipped: string[] };
        Returns: undefined;
      };
      billing_enabled: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      my_plan_usage: {
        Args: Record<string, never>;
        Returns: Json;
      };
      plan_limit: {
        Args: { p_user: string; p_key: string };
        Returns: number;
      };
      admin_platform_stats: {
        Args: Record<string, never>;
        Returns: Json;
      };
      admin_activate_model_version: {
        Args: { p_version_id: string; p_notes?: string | null };
        Returns: undefined;
      };
      admin_activate_prompt_version: {
        Args: { p_version_id: string };
        Returns: undefined;
      };
      save_idea_section_version: {
        Args: {
          p_section_id: string;
          p_content: Json;
          p_source?: "ai" | "user" | "restore";
          p_instruction?: string | null;
          p_model_version_id?: string | null;
          p_prompt_version_id?: string | null;
          p_restored_from?: string | null;
        };
        Returns: Json;
      };
      set_idea_section_status: {
        Args: { p_section_id: string; p_status: IdeaSectionStatus; p_error?: string | null };
        Returns: undefined;
      };
      restore_idea_section_version: {
        Args: { p_version_id: string };
        Returns: Json;
      };
      admin_review_proposal: {
        Args: { p_proposal_id: string; p_decision: "APPROVED" | "REJECTED"; p_reason?: string | null };
        Returns: Json;
      };
      admin_rollback_release: {
        Args: { p_release_id: string };
        Returns: undefined;
      };
      match_knowledge_chunks: {
        Args: { p_embedding: string; p_embedding_model: string; p_match_count?: number; p_min_similarity?: number };
        Returns: { id: string; document_id: string; content: string; similarity: number; title: string | null; url: string | null; source_name: string | null }[];
      };
    };
    Enums: {
      user_role: UserRole;
      org_member_role: OrgMemberRole;
      business_status: BusinessStatus;
      subscription_status: SubscriptionStatus;
      payment_status: PaymentStatus;
    };
    CompositeTypes: { [_ in never]: never };
  };
}

// Convenience row types
export type Profile = Database["public"]["Tables"]["profiles"]["Row"];
export type Organization = Database["public"]["Tables"]["organizations"]["Row"];
export type OrganizationMember = Database["public"]["Tables"]["organization_members"]["Row"];
export type Country = Database["public"]["Tables"]["countries"]["Row"];
export type City = Database["public"]["Tables"]["cities"]["Row"];
export type Industry = Database["public"]["Tables"]["industries"]["Row"];
export type Business = Database["public"]["Tables"]["businesses"]["Row"];
export type BusinessMember = Database["public"]["Tables"]["business_members"]["Row"];
export type Customer = Database["public"]["Tables"]["customers"]["Row"];
export type Supplier = Database["public"]["Tables"]["suppliers"]["Row"];
export type InventoryItem = Database["public"]["Tables"]["inventory_items"]["Row"];
export type StockMovement = Database["public"]["Tables"]["stock_movements"]["Row"];
export type Transaction = Database["public"]["Tables"]["transactions"]["Row"];
export type ExpenseCategory = Database["public"]["Tables"]["expense_categories"]["Row"];
export type BusinessPlan = Database["public"]["Tables"]["business_plans"]["Row"];
export type BusinessPlanVersion = Database["public"]["Tables"]["business_plan_versions"]["Row"];
export type BusinessReport = Database["public"]["Tables"]["business_reports"]["Row"];
export type FinancialForecast = Database["public"]["Tables"]["financial_forecasts"]["Row"];
export type Employee = Database["public"]["Tables"]["employees"]["Row"];
export type SubscriptionPlan = Database["public"]["Tables"]["subscription_plans"]["Row"];
export type Subscription = Database["public"]["Tables"]["subscriptions"]["Row"];
export type Payment = Database["public"]["Tables"]["payments"]["Row"];
export type AuditLog = Database["public"]["Tables"]["audit_logs"]["Row"];
export type AiConversation = Database["public"]["Tables"]["ai_conversations"]["Row"];
export type AiMessage = Database["public"]["Tables"]["ai_messages"]["Row"];
export type MarketInsight = Database["public"]["Tables"]["market_insights"]["Row"];
export type ResearchSource = Database["public"]["Tables"]["research_sources"]["Row"];
export type ResearchJob = Database["public"]["Tables"]["research_jobs"]["Row"];
export type ResearchDocument = Database["public"]["Tables"]["research_documents"]["Row"];
export type AiModelVersion = Database["public"]["Tables"]["ai_model_versions"]["Row"];
export type AiPromptVersion = Database["public"]["Tables"]["ai_prompt_versions"]["Row"];
export type AiUpdateProposal = Database["public"]["Tables"]["ai_update_proposals"]["Row"];
export type AiReleaseHistory = Database["public"]["Tables"]["ai_release_history"]["Row"];
export type AiFeedback = Database["public"]["Tables"]["ai_feedback"]["Row"];
export type PaymentWebhookEvent = Database["public"]["Tables"]["payment_webhook_events"]["Row"];
export type AdminAction = Database["public"]["Tables"]["admin_actions"]["Row"];
export type BusinessIdea = Database["public"]["Tables"]["business_ideas"]["Row"];
export type Invoice =Database["public"]["Tables"]["invoices"]["Row"];
export type IdeaSection = Database["public"]["Tables"]["idea_sections"]["Row"];
export type IdeaSectionVersion = Database["public"]["Tables"]["idea_section_versions"]["Row"];
export type IdeaFinancialLine = Database["public"]["Tables"]["idea_financial_lines"]["Row"];
export type IdeaInventoryLine = Database["public"]["Tables"]["idea_inventory_lines"]["Row"];
export type IdeaRevision = Database["public"]["Tables"]["idea_revisions"]["Row"];
export type KnowledgeChunk = Database["public"]["Tables"]["knowledge_chunks"]["Row"];
export type AiEvaluationRun = Database["public"]["Tables"]["ai_evaluation_runs"]["Row"];
export type AppNotification = Database["public"]["Tables"]["notifications"]["Row"];
export type NotificationBroadcast = Database["public"]["Tables"]["notification_broadcasts"]["Row"];
