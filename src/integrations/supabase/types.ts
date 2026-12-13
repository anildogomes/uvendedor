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
      acessos_loja: {
        Row: {
          analisado_em: string | null
          analisado_por: string | null
          cnpj: string
          criado_em: string
          email: string
          empresa_id: string
          id: string
          nome_contato: string
          razao_social: string | null
          status: string
          telefone: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          analisado_em?: string | null
          analisado_por?: string | null
          cnpj: string
          criado_em?: string
          email: string
          empresa_id: string
          id?: string
          nome_contato: string
          razao_social?: string | null
          status?: string
          telefone?: string | null
          user_id?: string | null
        }
        Update: {
          analisado_em?: string | null
          analisado_por?: string | null
          cnpj?: string
          criado_em?: string
          email?: string
          empresa_id?: string
          id?: string
          nome_contato?: string
          razao_social?: string | null
          status?: string
          telefone?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "acessos_loja_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_log: {
        Row: {
          action: string
          company_id: string
          created_at: string
          entity_id: string | null
          entity_name: string | null
          entity_type: string
          id: string
          metadata: Json | null
          user_id: string | null
          user_name: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          company_id: string
          created_at?: string
          entity_id?: string | null
          entity_name?: string | null
          entity_type: string
          id?: string
          metadata?: Json | null
          user_id?: string | null
          user_name?: string | null
        }
        Update: {
          action?: string
          company_id?: string
          created_at?: string
          entity_id?: string | null
          entity_name?: string | null
          entity_type?: string
          id?: string
          metadata?: Json | null
          user_id?: string | null
          user_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_log_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      brand_logos: {
        Row: {
          brand_name: string
          company_id: string
          created_at: string | null
          created_by: string | null
          hidden_from_store: boolean
          id: string
          logo_url: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          brand_name: string
          company_id: string
          created_at?: string | null
          created_by?: string | null
          hidden_from_store?: boolean
          id?: string
          logo_url?: string | null
          updated_at?: string | null
        }
        Update: {
          brand_name?: string
          company_id?: string
          created_at?: string | null
          created_by?: string | null
          hidden_from_store?: boolean
          id?: string
          logo_url?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "brand_logos_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      buyer_cart_items: {
        Row: {
          cart_id: string
          company_id: string
          created_at: string
          id: string
          product_id: string
          quantity: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cart_id: string
          company_id: string
          created_at?: string
          id?: string
          product_id: string
          quantity: number
          updated_at?: string
        }
        Update: {
          cart_id?: string
          company_id?: string
          created_at?: string
          id?: string
          product_id?: string
          quantity?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "buyer_cart_items_cart_id_fkey"
            columns: ["cart_id"]
            isOneToOne: false
            referencedRelation: "buyer_carts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "buyer_cart_items_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "buyer_cart_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      buyer_cart_orders: {
        Row: {
          cart_id: string
          company_id: string
          created_at: string
          customer_profile_id: string
          item_count: number
          quote_id: string
          total: number
        }
        ComputedFields: never
        Insert: {
          cart_id: string
          company_id: string
          created_at?: string
          customer_profile_id: string
          item_count?: number
          quote_id: string
          total?: number
        }
        Update: {
          cart_id?: string
          company_id?: string
          created_at?: string
          customer_profile_id?: string
          item_count?: number
          quote_id?: string
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "buyer_cart_orders_cart_id_fkey"
            columns: ["cart_id"]
            isOneToOne: true
            referencedRelation: "buyer_carts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "buyer_cart_orders_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "buyer_cart_orders_customer_profile_id_fkey"
            columns: ["customer_profile_id"]
            isOneToOne: false
            referencedRelation: "customer_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "buyer_cart_orders_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: true
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      buyer_carts: {
        Row: {
          company_id: string
          created_at: string
          customer_profile_id: string
          id: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          created_at?: string
          customer_profile_id: string
          id?: string
          status?: string
          updated_at?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          customer_profile_id?: string
          id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "buyer_carts_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "buyer_carts_customer_profile_id_fkey"
            columns: ["customer_profile_id"]
            isOneToOne: false
            referencedRelation: "customer_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      catalog_restore_log: {
        Row: {
          company_id: string
          created_at: string
          created_count: number
          error_count: number
          fields: string[]
          id: string
          recreate_missing: boolean
          restored_by: string | null
          safety_snapshot_id: string | null
          snapshot_id: string | null
          updated_count: number
        }
        ComputedFields: never
        Insert: {
          company_id: string
          created_at?: string
          created_count?: number
          error_count?: number
          fields?: string[]
          id?: string
          recreate_missing?: boolean
          restored_by?: string | null
          safety_snapshot_id?: string | null
          snapshot_id?: string | null
          updated_count?: number
        }
        Update: {
          company_id?: string
          created_at?: string
          created_count?: number
          error_count?: number
          fields?: string[]
          id?: string
          recreate_missing?: boolean
          restored_by?: string | null
          safety_snapshot_id?: string | null
          snapshot_id?: string | null
          updated_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "catalog_restore_log_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "catalog_restore_log_safety_snapshot_id_fkey"
            columns: ["safety_snapshot_id"]
            isOneToOne: false
            referencedRelation: "catalog_snapshots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "catalog_restore_log_snapshot_id_fkey"
            columns: ["snapshot_id"]
            isOneToOne: false
            referencedRelation: "catalog_snapshots"
            referencedColumns: ["id"]
          },
        ]
      }
      catalog_snapshots: {
        Row: {
          byte_size: number
          company_id: string
          created_at: string
          created_by: string | null
          id: string
          notes: string | null
          product_count: number
          source: string
          storage_path: string
        }
        ComputedFields: never
        Insert: {
          byte_size?: number
          company_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          product_count?: number
          source?: string
          storage_path: string
        }
        Update: {
          byte_size?: number
          company_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          product_count?: number
          source?: string
          storage_path?: string
        }
        Relationships: [
          {
            foreignKeyName: "catalog_snapshots_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      companies: {
        Row: {
          accent_color: string | null
          access_blocked: boolean
          created_at: string
          description: string | null
          entity_type: Database["public"]["Enums"]["entity_type"] | null
          id: string
          legal_name: string | null
          logo_url: string | null
          name: string
          og_description: string | null
          og_image_url: string | null
          og_title: string | null
          og_updated_at: string | null
          plan: string
          primary_color: string | null
          show_prices: boolean
          slug: string
          store_default_stock_filter: string
          store_display_name: string | null
          store_enabled: boolean
          store_maintenance_message: string | null
          store_search_filter: string
          store_show_brand_showcase: boolean
          store_show_stock: boolean
          store_access_mode: string
          store_type: string
          tax_id: string | null
          timezone: string
          updated_at: string
          visibilidade_precos: string
          whatsapp_number: string | null
        }
        ComputedFields: never
        Insert: {
          accent_color?: string | null
          access_blocked?: boolean
          created_at?: string
          description?: string | null
          entity_type?: Database["public"]["Enums"]["entity_type"] | null
          id?: string
          legal_name?: string | null
          logo_url?: string | null
          name: string
          og_description?: string | null
          og_image_url?: string | null
          og_title?: string | null
          og_updated_at?: string | null
          plan?: string
          primary_color?: string | null
          show_prices?: boolean
          slug: string
          store_default_stock_filter?: string
          store_display_name?: string | null
          store_enabled?: boolean
          store_maintenance_message?: string | null
          store_search_filter?: string
          store_show_brand_showcase?: boolean
          store_show_stock?: boolean
          store_access_mode?: string
          store_type?: string
          tax_id?: string | null
          timezone?: string
          updated_at?: string
          visibilidade_precos?: string
          whatsapp_number?: string | null
        }
        Update: {
          accent_color?: string | null
          access_blocked?: boolean
          created_at?: string
          description?: string | null
          entity_type?: Database["public"]["Enums"]["entity_type"] | null
          id?: string
          legal_name?: string | null
          logo_url?: string | null
          name?: string
          og_description?: string | null
          og_image_url?: string | null
          og_title?: string | null
          og_updated_at?: string | null
          plan?: string
          primary_color?: string | null
          show_prices?: boolean
          slug?: string
          store_default_stock_filter?: string
          store_display_name?: string | null
          store_enabled?: boolean
          store_maintenance_message?: string | null
          store_search_filter?: string
          store_show_brand_showcase?: boolean
          store_show_stock?: boolean
          store_access_mode?: string
          store_type?: string
          tax_id?: string | null
          timezone?: string
          updated_at?: string
          visibilidade_precos?: string
          whatsapp_number?: string | null
        }
        Relationships: []
      }
      company_usage_daily: {
        Row: {
          browser_egress_bytes_estimated: number
          browser_ingress_bytes_estimated: number
          browser_requests: number
          collected_at: string
          collection_error: string | null
          collection_status: string
          company_id: string
          created_at: string
          customers_count: number
          database_bytes_estimated: number
          egress_bytes_estimated: number | null
          id: string
          image_egress_bytes_estimated: number
          image_views: number
          metric_date: string
          orders_count: number
          products_count: number
          quotes_count: number
          requests_count: number | null
          server_egress_bytes: number
          server_ingress_bytes: number
          server_requests: number
          storage_by_bucket: NonNullable<Json>
          storage_bytes: number
          storage_files_count: number
          traffic_consolidated_at: string | null
          updated_at: string
          users_count: number
        }
        ComputedFields: never
        Insert: {
          browser_egress_bytes_estimated?: number
          browser_ingress_bytes_estimated?: number
          browser_requests?: number
          collected_at?: string
          collection_error?: string | null
          collection_status?: string
          company_id: string
          created_at?: string
          customers_count?: number
          database_bytes_estimated?: number
          egress_bytes_estimated?: number | null
          id?: string
          image_egress_bytes_estimated?: number
          image_views?: number
          metric_date: string
          orders_count?: number
          products_count?: number
          quotes_count?: number
          requests_count?: number | null
          server_egress_bytes?: number
          server_ingress_bytes?: number
          server_requests?: number
          storage_by_bucket?: NonNullable<Json>
          storage_bytes?: number
          storage_files_count?: number
          traffic_consolidated_at?: string | null
          updated_at?: string
          users_count?: number
        }
        Update: {
          browser_egress_bytes_estimated?: number
          browser_ingress_bytes_estimated?: number
          browser_requests?: number
          collected_at?: string
          collection_error?: string | null
          collection_status?: string
          company_id?: string
          created_at?: string
          customers_count?: number
          database_bytes_estimated?: number
          egress_bytes_estimated?: number | null
          id?: string
          image_egress_bytes_estimated?: number
          image_views?: number
          metric_date?: string
          orders_count?: number
          products_count?: number
          quotes_count?: number
          requests_count?: number | null
          server_egress_bytes?: number
          server_ingress_bytes?: number
          server_requests?: number
          storage_by_bucket?: NonNullable<Json>
          storage_bytes?: number
          storage_files_count?: number
          traffic_consolidated_at?: string | null
          updated_at?: string
          users_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "company_usage_daily_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_notifications: {
        Row: {
          action_kind: string | null
          action_label: string | null
          body: string | null
          client_name: string | null
          company_id: string
          created_at: string
          dedupe_key: string | null
          id: string
          interaction_id: string | null
          prospect_id: string | null
          read_at: string | null
          scheduled_at: string | null
          seller_name: string | null
          seller_type: string | null
          severity: string
          title: string
          type: string
          user_id: string | null
          viewed_at: string | null
        }
        ComputedFields: never
        Insert: {
          action_kind?: string | null
          action_label?: string | null
          body?: string | null
          client_name?: string | null
          company_id: string
          created_at?: string
          dedupe_key?: string | null
          id?: string
          interaction_id?: string | null
          prospect_id?: string | null
          read_at?: string | null
          scheduled_at?: string | null
          seller_name?: string | null
          seller_type?: string | null
          severity?: string
          title: string
          type: string
          user_id?: string | null
          viewed_at?: string | null
        }
        Update: {
          action_kind?: string | null
          action_label?: string | null
          body?: string | null
          client_name?: string | null
          company_id?: string
          created_at?: string
          dedupe_key?: string | null
          id?: string
          interaction_id?: string | null
          prospect_id?: string | null
          read_at?: string | null
          scheduled_at?: string | null
          seller_name?: string | null
          seller_type?: string | null
          severity?: string
          title?: string
          type?: string
          user_id?: string | null
          viewed_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "crm_notifications_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_notifications_interaction_id_fkey"
            columns: ["interaction_id"]
            isOneToOne: false
            referencedRelation: "crm_appointments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_notifications_interaction_id_fkey"
            columns: ["interaction_id"]
            isOneToOne: false
            referencedRelation: "crm_customer_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_notifications_interaction_id_fkey"
            columns: ["interaction_id"]
            isOneToOne: false
            referencedRelation: "crm_prospect_overview"
            referencedColumns: ["next_contact_id"]
          },
          {
            foreignKeyName: "crm_notifications_interaction_id_fkey"
            columns: ["interaction_id"]
            isOneToOne: false
            referencedRelation: "service_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_notifications_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "crm_prospect_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_notifications_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "crm_prospects"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_prospect_history: {
        Row: {
          action: string
          actor_id: string | null
          company_id: string
          created_at: string
          from_status: string | null
          id: string
          new_values: Json | null
          notes: string | null
          previous_values: Json | null
          prospect_id: string
          to_status: string | null
        }
        ComputedFields: never
        Insert: {
          action?: string
          actor_id?: string | null
          company_id: string
          created_at?: string
          from_status?: string | null
          id?: string
          new_values?: Json | null
          notes?: string | null
          previous_values?: Json | null
          prospect_id: string
          to_status?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          company_id?: string
          created_at?: string
          from_status?: string | null
          id?: string
          new_values?: Json | null
          notes?: string | null
          previous_values?: Json | null
          prospect_id?: string
          to_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "crm_prospect_history_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_prospect_history_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "crm_prospect_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_prospect_history_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "crm_prospects"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_prospects: {
        Row: {
          address: string | null
          city: string | null
          company_id: string
          company_name: string
          contact_name: string | null
          converted_at: string | null
          converted_by: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          document: string | null
          email: string | null
          first_contact_at: string | null
          id: string
          loss_notes: string | null
          loss_reason: string | null
          lost_at: string | null
          lost_by: string | null
          next_contact_at: string | null
          notes: string | null
          opportunity: string | null
          origin: string | null
          owner_id: string | null
          phone: string | null
          prospect_date: string | null
          seller_type: string | null
          state: string | null
          status: Database["public"]["Enums"]["crm_prospect_status"]
          updated_at: string
          whatsapp: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          city?: string | null
          company_id: string
          company_name: string
          contact_name?: string | null
          converted_at?: string | null
          converted_by?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          document?: string | null
          email?: string | null
          first_contact_at?: string | null
          id?: string
          loss_notes?: string | null
          loss_reason?: string | null
          lost_at?: string | null
          lost_by?: string | null
          next_contact_at?: string | null
          notes?: string | null
          opportunity?: string | null
          origin?: string | null
          owner_id?: string | null
          phone?: string | null
          prospect_date?: string | null
          seller_type?: string | null
          state?: string | null
          status?: Database["public"]["Enums"]["crm_prospect_status"]
          updated_at?: string
          whatsapp?: string | null
        }
        Update: {
          address?: string | null
          city?: string | null
          company_id?: string
          company_name?: string
          contact_name?: string | null
          converted_at?: string | null
          converted_by?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          document?: string | null
          email?: string | null
          first_contact_at?: string | null
          id?: string
          loss_notes?: string | null
          loss_reason?: string | null
          lost_at?: string | null
          lost_by?: string | null
          next_contact_at?: string | null
          notes?: string | null
          opportunity?: string | null
          origin?: string | null
          owner_id?: string | null
          phone?: string | null
          prospect_date?: string | null
          seller_type?: string | null
          state?: string | null
          status?: Database["public"]["Enums"]["crm_prospect_status"]
          updated_at?: string
          whatsapp?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "crm_prospects_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_prospects_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_seller_profiles: {
        Row: {
          company_id: string
          created_at: string
          id: string
          seller_type: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          created_at?: string
          id?: string
          seller_type?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          company_id?: string
          created_at?: string
          id?: string
          seller_type?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_seller_profiles_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_contacts: {
        Row: {
          birth_date: string | null
          company_id: string
          created_at: string
          customer_id: string
          id: string
          name: string
          role: string | null
          updated_at: string
          whatsapp: string | null
        }
        ComputedFields: never
        Insert: {
          birth_date?: string | null
          company_id: string
          created_at?: string
          customer_id: string
          id?: string
          name: string
          role?: string | null
          updated_at?: string
          whatsapp?: string | null
        }
        Update: {
          birth_date?: string | null
          company_id?: string
          created_at?: string
          customer_id?: string
          id?: string
          name?: string
          role?: string | null
          updated_at?: string
          whatsapp?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customer_contacts_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_contacts_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_profiles: {
        Row: {
          company_name: string | null
          created_at: string
          customer_type: string | null
          document: string | null
          email: string
          id: string
          name: string
          phone: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          company_name?: string | null
          created_at?: string
          customer_type?: string | null
          document?: string | null
          email: string
          id?: string
          name: string
          phone?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          company_name?: string | null
          created_at?: string
          customer_type?: string | null
          document?: string | null
          email?: string
          id?: string
          name?: string
          phone?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      customers: {
        Row: {
          address: string | null
          address_complement: string | null
          address_number: string | null
          birth_date: string | null
          city: string | null
          company_id: string
          contact_person: string | null
          created_at: string
          created_by: string | null
          customer_profile_id: string | null
          customer_type: string
          document: string | null
          email: string | null
          id: string
          name: string
          neighborhood: string | null
          notes: string | null
          phone: string | null
          price_list_id: string | null
          seller_name: string | null
          state: string | null
          state_registration: string | null
          status: string
          trade_name: string | null
          updated_at: string
          zip_code: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          address_complement?: string | null
          address_number?: string | null
          birth_date?: string | null
          city?: string | null
          company_id: string
          contact_person?: string | null
          created_at?: string
          created_by?: string | null
          customer_profile_id?: string | null
          customer_type?: string
          document?: string | null
          email?: string | null
          id?: string
          name: string
          neighborhood?: string | null
          notes?: string | null
          phone?: string | null
          price_list_id?: string | null
          seller_name?: string | null
          state?: string | null
          state_registration?: string | null
          status?: string
          trade_name?: string | null
          updated_at?: string
          zip_code?: string | null
        }
        Update: {
          address?: string | null
          address_complement?: string | null
          address_number?: string | null
          birth_date?: string | null
          city?: string | null
          company_id?: string
          contact_person?: string | null
          created_at?: string
          created_by?: string | null
          customer_profile_id?: string | null
          customer_type?: string
          document?: string | null
          email?: string | null
          id?: string
          name?: string
          neighborhood?: string | null
          notes?: string | null
          phone?: string | null
          price_list_id?: string | null
          seller_name?: string | null
          state?: string | null
          state_registration?: string | null
          status?: string
          trade_name?: string | null
          updated_at?: string
          zip_code?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customers_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customers_customer_profile_id_fkey"
            columns: ["customer_profile_id"]
            isOneToOne: false
            referencedRelation: "customer_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customers_price_list_id_fkey"
            columns: ["price_list_id"]
            isOneToOne: false
            referencedRelation: "price_lists"
            referencedColumns: ["id"]
          },
        ]
      }
      distributor_customer_status_history: {
        Row: {
          company_id: string
          created_at: string
          customer_email: string | null
          customer_id: string | null
          customer_name: string | null
          decided_by: string | null
          decided_by_name: string | null
          distributor_customer_id: string | null
          id: string
          new_status: Database["public"]["Enums"]["distributor_customer_status"]
          previous_status: Database["public"]["Enums"]["distributor_customer_status"] | null
          reason: string | null
        }
        ComputedFields: never
        Insert: {
          company_id: string
          created_at?: string
          customer_email?: string | null
          customer_id?: string | null
          customer_name?: string | null
          decided_by?: string | null
          decided_by_name?: string | null
          distributor_customer_id?: string | null
          id?: string
          new_status: Database["public"]["Enums"]["distributor_customer_status"]
          previous_status?: Database["public"]["Enums"]["distributor_customer_status"] | null
          reason?: string | null
        }
        Update: {
          company_id?: string
          created_at?: string
          customer_email?: string | null
          customer_id?: string | null
          customer_name?: string | null
          decided_by?: string | null
          decided_by_name?: string | null
          distributor_customer_id?: string | null
          id?: string
          new_status?: Database["public"]["Enums"]["distributor_customer_status"]
          previous_status?: Database["public"]["Enums"]["distributor_customer_status"] | null
          reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "distributor_customer_status_history_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "distributor_customer_status_history_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customer_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "distributor_customer_status_history_distributor_customer_id_fkey"
            columns: ["distributor_customer_id"]
            isOneToOne: false
            referencedRelation: "distributor_customers"
            referencedColumns: ["id"]
          },
        ]
      }
      distributor_customers: {
        Row: {
          approved_at: string | null
          blocked_at: string | null
          company_id: string
          created_at: string
          customer_id: string
          decided_by: string | null
          decision_reason: string | null
          id: string
          linked_customer_id: string | null
          rejected_at: string | null
          requested_at: string
          status: Database["public"]["Enums"]["distributor_customer_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          blocked_at?: string | null
          company_id: string
          created_at?: string
          customer_id: string
          decided_by?: string | null
          decision_reason?: string | null
          id?: string
          linked_customer_id?: string | null
          rejected_at?: string | null
          requested_at?: string
          status?: Database["public"]["Enums"]["distributor_customer_status"]
          updated_at?: string
        }
        Update: {
          approved_at?: string | null
          blocked_at?: string | null
          company_id?: string
          created_at?: string
          customer_id?: string
          decided_by?: string | null
          decision_reason?: string | null
          id?: string
          linked_customer_id?: string | null
          rejected_at?: string | null
          requested_at?: string
          status?: Database["public"]["Enums"]["distributor_customer_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "distributor_customers_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "distributor_customers_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customer_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "distributor_customers_linked_customer_id_fkey"
            columns: ["linked_customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      goals: {
        Row: {
          company_id: string
          created_at: string
          id: string
          month: string
          target_value: number
        }
        ComputedFields: never
        Insert: {
          company_id: string
          created_at?: string
          id?: string
          month: string
          target_value?: number
        }
        Update: {
          company_id?: string
          created_at?: string
          id?: string
          month?: string
          target_value?: number
        }
        Relationships: [
          {
            foreignKeyName: "goals_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      invites: {
        Row: {
          company_id: string
          created_at: string
          email: string
          expires_at: string
          id: string
          invited_by: string | null
          is_manager: boolean
          job_title: string | null
          permissions: string[]
          role: Database["public"]["Enums"]["membership_role"]
          status: Database["public"]["Enums"]["invite_status"]
          token: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          created_at?: string
          email: string
          expires_at?: string
          id?: string
          invited_by?: string | null
          is_manager?: boolean
          job_title?: string | null
          permissions?: string[]
          role?: Database["public"]["Enums"]["membership_role"]
          status?: Database["public"]["Enums"]["invite_status"]
          token: string
        }
        Update: {
          company_id?: string
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          invited_by?: string | null
          is_manager?: boolean
          job_title?: string | null
          permissions?: string[]
          role?: Database["public"]["Enums"]["membership_role"]
          status?: Database["public"]["Enums"]["invite_status"]
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "invites_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      member_permissions: {
        Row: {
          allowed: boolean
          created_at: string
          id: string
          membership_id: string
          permission_key: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          allowed?: boolean
          created_at?: string
          id?: string
          membership_id: string
          permission_key: string
          updated_at?: string
        }
        Update: {
          allowed?: boolean
          created_at?: string
          id?: string
          membership_id?: string
          permission_key?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "member_permissions_membership_id_fkey"
            columns: ["membership_id"]
            isOneToOne: false
            referencedRelation: "memberships"
            referencedColumns: ["id"]
          },
        ]
      }
      memberships: {
        Row: {
          company_id: string
          created_at: string
          id: string
          is_manager: boolean
          job_title: string | null
          role: Database["public"]["Enums"]["membership_role"]
          status: Database["public"]["Enums"]["membership_status"]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          created_at?: string
          id?: string
          is_manager?: boolean
          job_title?: string | null
          role?: Database["public"]["Enums"]["membership_role"]
          status?: Database["public"]["Enums"]["membership_status"]
          updated_at?: string
          user_id: string
        }
        Update: {
          company_id?: string
          created_at?: string
          id?: string
          is_manager?: boolean
          job_title?: string | null
          role?: Database["public"]["Enums"]["membership_role"]
          status?: Database["public"]["Enums"]["membership_status"]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "memberships_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      order_items: {
        Row: {
          created_at: string
          id: string
          order_id: string
          price: number
          product_id: string | null
          product_name: string
          product_sku: string | null
          quantity: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          order_id: string
          price: number
          product_id?: string | null
          product_name: string
          product_sku?: string | null
          quantity: number
        }
        Update: {
          created_at?: string
          id?: string
          order_id?: string
          price?: number
          product_id?: string | null
          product_name?: string
          product_sku?: string | null
          quantity?: number
        }
        Relationships: [
          {
            foreignKeyName: "order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "crm_categorized_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "visible_products"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          buyer_customer_profile_id: string | null
          company_id: string
          created_at: string
          customer_id: string | null
          customer_name: string | null
          discount: number
          id: string
          installments: number
          interval_days: number
          number: number | null
          price_list_id: string | null
          quote_id: string | null
          seller_id: string | null
          status: string
          total: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          buyer_customer_profile_id?: string | null
          company_id: string
          created_at?: string
          customer_id?: string | null
          customer_name?: string | null
          discount?: number
          id?: string
          installments?: number
          interval_days?: number
          number?: number | null
          price_list_id?: string | null
          quote_id?: string | null
          seller_id?: string | null
          status?: string
          total?: number | null
          updated_at?: string
        }
        Update: {
          buyer_customer_profile_id?: string | null
          company_id?: string
          created_at?: string
          customer_id?: string | null
          customer_name?: string | null
          discount?: number
          id?: string
          installments?: number
          interval_days?: number
          number?: number | null
          price_list_id?: string | null
          quote_id?: string | null
          seller_id?: string | null
          status?: string
          total?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "orders_buyer_customer_profile_id_fkey"
            columns: ["buyer_customer_profile_id"]
            isOneToOne: false
            referencedRelation: "customer_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_price_list_id_fkey"
            columns: ["price_list_id"]
            isOneToOne: false
            referencedRelation: "price_lists"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_rules: {
        Row: {
          company_id: string
          created_at: string
          id: string
          max_term_days: number
          min_installment_value: number
          single_payment_max_days: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          created_at?: string
          id?: string
          max_term_days?: number
          min_installment_value?: number
          single_payment_max_days?: number
          updated_at?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          id?: string
          max_term_days?: number
          min_installment_value?: number
          single_payment_max_days?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_rules_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      price_lists: {
        Row: {
          adjustment_percent: number
          adjustment_type: string
          company_id: string
          created_at: string
          id: string
          is_default: boolean
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          adjustment_percent?: number
          adjustment_type?: string
          company_id: string
          created_at?: string
          id?: string
          is_default?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          adjustment_percent?: number
          adjustment_type?: string
          company_id?: string
          created_at?: string
          id?: string
          is_default?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "price_lists_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      product_audit_log: {
        Row: {
          company_id: string
          created_at: string
          field: string
          id: string
          new_value: string | null
          old_value: string | null
          product_id: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          company_id: string
          created_at?: string
          field: string
          id?: string
          new_value?: string | null
          old_value?: string | null
          product_id: string
          user_id?: string | null
        }
        Update: {
          company_id?: string
          created_at?: string
          field?: string
          id?: string
          new_value?: string | null
          old_value?: string | null
          product_id?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "product_audit_log_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      product_categories: {
        Row: {
          company_id: string
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          image_url: string | null
          is_active: boolean
          name: string
          parent_id: string | null
          position: number
          slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          image_url?: string | null
          is_active?: boolean
          name: string
          parent_id?: string | null
          position?: number
          slug: string
          updated_at?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          image_url?: string | null
          is_active?: boolean
          name?: string
          parent_id?: string | null
          position?: number
          slug?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_categories_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_categories_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "product_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      product_category_assignments: {
        Row: {
          category_id: string
          company_id: string
          created_at: string
          id: string
          product_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category_id: string
          company_id: string
          created_at?: string
          id?: string
          product_id: string
          updated_at?: string
        }
        Update: {
          category_id?: string
          company_id?: string
          created_at?: string
          id?: string
          product_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_category_assignments_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "product_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_category_assignments_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_category_assignments_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "crm_categorized_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_category_assignments_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_category_assignments_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "visible_products"
            referencedColumns: ["id"]
          },
        ]
      }
      product_conversions: {
        Row: {
          brand: string | null
          company_id: string
          created_at: string
          equivalent_sku: string
          id: string
          original_sku: string
        }
        ComputedFields: never
        Insert: {
          brand?: string | null
          company_id: string
          created_at?: string
          equivalent_sku: string
          id?: string
          original_sku: string
        }
        Update: {
          brand?: string | null
          company_id?: string
          created_at?: string
          equivalent_sku?: string
          id?: string
          original_sku?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_conversions_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      product_demands: {
        Row: {
          company_id: string
          created_at: string
          id: string
          image_urls: string[]
          notes: string | null
          product_id: string | null
          product_name: string
          requested_qty: number
          requester_contact: string | null
          requester_name: string | null
          requester_user_id: string | null
          requester_whatsapp: string | null
          restock_notified_at: string | null
          restock_pending: boolean
          source: string
          status: string
          suggested_brand: string | null
          suggested_details: string | null
          suggested_reference: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          created_at?: string
          id?: string
          image_urls?: string[]
          notes?: string | null
          product_id?: string | null
          product_name: string
          requested_qty?: number
          requester_contact?: string | null
          requester_name?: string | null
          requester_user_id?: string | null
          requester_whatsapp?: string | null
          restock_notified_at?: string | null
          restock_pending?: boolean
          source?: string
          status?: string
          suggested_brand?: string | null
          suggested_details?: string | null
          suggested_reference?: string | null
          updated_at?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          id?: string
          image_urls?: string[]
          notes?: string | null
          product_id?: string | null
          product_name?: string
          requested_qty?: number
          requester_contact?: string | null
          requester_name?: string | null
          requester_user_id?: string | null
          requester_whatsapp?: string | null
          restock_notified_at?: string | null
          restock_pending?: boolean
          source?: string
          status?: string
          suggested_brand?: string | null
          suggested_details?: string | null
          suggested_reference?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_demands_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_demands_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "crm_categorized_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_demands_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_demands_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "visible_products"
            referencedColumns: ["id"]
          },
        ]
      }
      product_image_archive: {
        Row: {
          brand_key: string
          company_id: string
          created_at: string
          image_url: string
          sku_key: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          brand_key: string
          company_id: string
          created_at?: string
          image_url: string
          sku_key: string
          updated_at?: string
        }
        Update: {
          brand_key?: string
          company_id?: string
          created_at?: string
          image_url?: string
          sku_key?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_image_archive_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      product_import_backups: {
        Row: {
          created_at: string
          delete_pending: boolean
          deleted_at: string | null
          id: string
          job_id: string
          payload: NonNullable<Json>
          product_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          delete_pending?: boolean
          deleted_at?: string | null
          id?: string
          job_id: string
          payload: NonNullable<Json>
          product_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          delete_pending?: boolean
          deleted_at?: string | null
          id?: string
          job_id?: string
          payload?: NonNullable<Json>
          product_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_import_backups_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "product_import_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      product_import_jobs: {
        Row: {
          company_id: string
          completed_at: string | null
          created_at: string
          created_by: string
          created_count: number
          delete_total: number
          deleted_at: string | null
          deleted_count: number
          duplicate_count: number
          error_message: string | null
          file_name: string
          id: string
          invalid_count: number
          processed: number
          started_at: string | null
          status: string
          total: number
          updated_at: string
          updated_count: number
        }
        ComputedFields: never
        Insert: {
          company_id: string
          completed_at?: string | null
          created_at?: string
          created_by: string
          created_count?: number
          delete_total?: number
          deleted_at?: string | null
          deleted_count?: number
          duplicate_count?: number
          error_message?: string | null
          file_name: string
          id?: string
          invalid_count?: number
          processed?: number
          started_at?: string | null
          status?: string
          total: number
          updated_at?: string
          updated_count?: number
        }
        Update: {
          company_id?: string
          completed_at?: string | null
          created_at?: string
          created_by?: string
          created_count?: number
          delete_total?: number
          deleted_at?: string | null
          deleted_count?: number
          duplicate_count?: number
          error_message?: string | null
          file_name?: string
          id?: string
          invalid_count?: number
          processed?: number
          started_at?: string | null
          status?: string
          total?: number
          updated_at?: string
          updated_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "product_import_jobs_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      product_import_rows: {
        Row: {
          created_at: string
          deleted_at: string | null
          id: string
          job_id: string
          payload: NonNullable<Json>
          processed: boolean
          row_number: number
          target_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          id?: string
          job_id: string
          payload: NonNullable<Json>
          processed?: boolean
          row_number: number
          target_id?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          id?: string
          job_id?: string
          payload?: NonNullable<Json>
          processed?: boolean
          row_number?: number
          target_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_import_rows_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "product_import_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          brand: string | null
          category: string | null
          company_id: string
          cost_price: number | null
          created_at: string
          description: string | null
          hidden: boolean
          id: string
          image_thumbnail_url: string | null
          image_url: string | null
          internal_code: string
          name: string
          price: number
          resale_margin: number | null
          sku: string
          source_product_id: string | null
          stock: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          brand?: string | null
          category?: string | null
          company_id: string
          cost_price?: number | null
          created_at?: string
          description?: string | null
          hidden?: boolean
          id?: string
          image_thumbnail_url?: string | null
          image_url?: string | null
          internal_code?: string
          name: string
          price?: number
          resale_margin?: number | null
          sku: string
          source_product_id?: string | null
          stock?: number | null
          updated_at?: string
        }
        Update: {
          brand?: string | null
          category?: string | null
          company_id?: string
          cost_price?: number | null
          created_at?: string
          description?: string | null
          hidden?: boolean
          id?: string
          image_thumbnail_url?: string | null
          image_url?: string | null
          internal_code?: string
          name?: string
          price?: number
          resale_margin?: number | null
          sku?: string
          source_product_id?: string | null
          stock?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "products_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_source_product_id_fkey"
            columns: ["source_product_id"]
            isOneToOne: false
            referencedRelation: "crm_categorized_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_source_product_id_fkey"
            columns: ["source_product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_source_product_id_fkey"
            columns: ["source_product_id"]
            isOneToOne: false
            referencedRelation: "visible_products"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          company_id: string | null
          created_at: string
          email: string
          id: string
          name: string
          role: Database["public"]["Enums"]["user_role"]
          suspended: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          company_id?: string | null
          created_at?: string
          email: string
          id: string
          name: string
          role?: Database["public"]["Enums"]["user_role"]
          suspended?: boolean
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          company_id?: string | null
          created_at?: string
          email?: string
          id?: string
          name?: string
          role?: Database["public"]["Enums"]["user_role"]
          suspended?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_items: {
        Row: {
          id: string
          base_price: number | null
          discount: number
          price: number
          product_id: string | null
          product_name: string | null
          product_sku: string | null
          quantity: number
          quote_id: string
          subtotal: number | null
        }
        ComputedFields: never
        Insert: {
          id?: string
          base_price?: number | null
          discount?: number
          price: number
          product_id?: string | null
          product_name?: string | null
          product_sku?: string | null
          quantity?: number
          quote_id: string
          subtotal?: never
        }
        Update: {
          id?: string
          base_price?: number | null
          discount?: number
          price?: number
          product_id?: string | null
          product_name?: string | null
          product_sku?: string | null
          quantity?: number
          quote_id?: string
          subtotal?: never
        }
        Relationships: [
          {
            foreignKeyName: "quote_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "crm_categorized_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "visible_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_items_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_status_history: {
        Row: {
          buyer_customer_profile_id: string | null
          changed_by: string | null
          changed_by_name: string | null
          company_id: string
          created_at: string
          id: string
          new_status: string
          note: string | null
          previous_status: string | null
          quote_id: string
        }
        ComputedFields: never
        Insert: {
          buyer_customer_profile_id?: string | null
          changed_by?: string | null
          changed_by_name?: string | null
          company_id: string
          created_at?: string
          id?: string
          new_status: string
          note?: string | null
          previous_status?: string | null
          quote_id: string
        }
        Update: {
          buyer_customer_profile_id?: string | null
          changed_by?: string | null
          changed_by_name?: string | null
          company_id?: string
          created_at?: string
          id?: string
          new_status?: string
          note?: string | null
          previous_status?: string | null
          quote_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "quote_status_history_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      quotes: {
        Row: {
          b2b_confirmed_at: string | null
          buyer_customer_profile_id: string | null
          commercial_terms: Json | null
          company_id: string
          created_at: string
          customer_company: string | null
          customer_id: string | null
          customer_name: string | null
          deleted_at: string | null
          discount: number
          expected_delivery: string | null
          id: string
          installments: number
          interval_days: number
          notes: string | null
          number: number | null
          origin: string
          price_list_id: string | null
          seller_id: string | null
          status: string | null
          total: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          b2b_confirmed_at?: string | null
          buyer_customer_profile_id?: string | null
          commercial_terms?: Json | null
          company_id: string
          created_at?: string
          customer_company?: string | null
          customer_id?: string | null
          customer_name?: string | null
          deleted_at?: string | null
          discount?: number
          expected_delivery?: string | null
          id?: string
          installments?: number
          interval_days?: number
          notes?: string | null
          number?: number | null
          origin?: string
          price_list_id?: string | null
          seller_id?: string | null
          status?: string | null
          total?: number | null
          updated_at?: string
        }
        Update: {
          b2b_confirmed_at?: string | null
          buyer_customer_profile_id?: string | null
          commercial_terms?: Json | null
          company_id?: string
          created_at?: string
          customer_company?: string | null
          customer_id?: string | null
          customer_name?: string | null
          deleted_at?: string | null
          discount?: number
          expected_delivery?: string | null
          id?: string
          installments?: number
          interval_days?: number
          notes?: string | null
          number?: number | null
          origin?: string
          price_list_id?: string | null
          seller_id?: string | null
          status?: string | null
          total?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "quotes_buyer_customer_profile_id_fkey"
            columns: ["buyer_customer_profile_id"]
            isOneToOne: false
            referencedRelation: "customer_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_price_list_id_fkey"
            columns: ["price_list_id"]
            isOneToOne: false
            referencedRelation: "price_lists"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      sales_metrics: {
        Row: {
          company_id: string
          created_at: string
          date: string
          id: string
          revenue: number
        }
        ComputedFields: never
        Insert: {
          company_id: string
          created_at?: string
          date?: string
          id?: string
          revenue?: number
        }
        Update: {
          company_id?: string
          created_at?: string
          date?: string
          id?: string
          revenue?: number
        }
        Relationships: [
          {
            foreignKeyName: "sales_metrics_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      service_interaction_history: {
        Row: {
          action: string
          actor_id: string | null
          company_id: string
          created_at: string
          from_scheduled_at: string | null
          from_status: string | null
          id: string
          interaction_assigned_to: string | null
          interaction_created_by: string | null
          interaction_id: string | null
          interaction_scheduled_at: string | null
          interaction_subject: string | null
          new_values: Json | null
          notes: string | null
          previous_values: Json | null
          result: string | null
          to_scheduled_at: string | null
          to_status: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          company_id: string
          created_at?: string
          from_scheduled_at?: string | null
          from_status?: string | null
          id?: string
          interaction_assigned_to?: string | null
          interaction_created_by?: string | null
          interaction_id?: string | null
          interaction_scheduled_at?: string | null
          interaction_subject?: string | null
          new_values?: Json | null
          notes?: string | null
          previous_values?: Json | null
          result?: string | null
          to_scheduled_at?: string | null
          to_status?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          company_id?: string
          created_at?: string
          from_scheduled_at?: string | null
          from_status?: string | null
          id?: string
          interaction_assigned_to?: string | null
          interaction_created_by?: string | null
          interaction_id?: string | null
          interaction_scheduled_at?: string | null
          interaction_subject?: string | null
          new_values?: Json | null
          notes?: string | null
          previous_values?: Json | null
          result?: string | null
          to_scheduled_at?: string | null
          to_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "service_interaction_history_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interaction_history_interaction_id_fkey"
            columns: ["interaction_id"]
            isOneToOne: false
            referencedRelation: "crm_appointments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interaction_history_interaction_id_fkey"
            columns: ["interaction_id"]
            isOneToOne: false
            referencedRelation: "crm_customer_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interaction_history_interaction_id_fkey"
            columns: ["interaction_id"]
            isOneToOne: false
            referencedRelation: "crm_prospect_overview"
            referencedColumns: ["next_contact_id"]
          },
          {
            foreignKeyName: "service_interaction_history_interaction_id_fkey"
            columns: ["interaction_id"]
            isOneToOne: false
            referencedRelation: "service_interactions"
            referencedColumns: ["id"]
          },
        ]
      }
      service_interactions: {
        Row: {
          appointment_id: string | null
          assigned_to: string | null
          cancel_reason: string | null
          channel: Database["public"]["Enums"]["service_channel"]
          check_in_at: string | null
          check_out_at: string | null
          company_id: string
          completed_at: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          description: string | null
          follow_up_of: string | null
          id: string
          last_contact_at: string | null
          next_appointment_id: string | null
          objective: string | null
          previous_appointment_id: string | null
          prospect_id: string | null
          prospect_name: string | null
          prospect_phone: string | null
          record_kind: string
          reschedule_reason: string | null
          rescheduled_at: string | null
          rescheduled_by: string | null
          result: Database["public"]["Enums"]["service_result"] | null
          result_notes: string | null
          scheduled_at: string | null
          seller_type: string | null
          source_contact_id: string | null
          status: Database["public"]["Enums"]["service_status"]
          subject: string | null
          type: Database["public"]["Enums"]["service_type"]
          updated_at: string
          visit_address: string | null
          visit_location: string | null
          visit_notes: string | null
        }
        ComputedFields: never
        Insert: {
          appointment_id?: string | null
          assigned_to?: string | null
          cancel_reason?: string | null
          channel?: Database["public"]["Enums"]["service_channel"]
          check_in_at?: string | null
          check_out_at?: string | null
          company_id: string
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          description?: string | null
          follow_up_of?: string | null
          id?: string
          last_contact_at?: string | null
          next_appointment_id?: string | null
          objective?: string | null
          previous_appointment_id?: string | null
          prospect_id?: string | null
          prospect_name?: string | null
          prospect_phone?: string | null
          record_kind: string
          reschedule_reason?: string | null
          rescheduled_at?: string | null
          rescheduled_by?: string | null
          result?: Database["public"]["Enums"]["service_result"] | null
          result_notes?: string | null
          scheduled_at?: string | null
          seller_type?: string | null
          source_contact_id?: string | null
          status?: Database["public"]["Enums"]["service_status"]
          subject?: string | null
          type?: Database["public"]["Enums"]["service_type"]
          updated_at?: string
          visit_address?: string | null
          visit_location?: string | null
          visit_notes?: string | null
        }
        Update: {
          appointment_id?: string | null
          assigned_to?: string | null
          cancel_reason?: string | null
          channel?: Database["public"]["Enums"]["service_channel"]
          check_in_at?: string | null
          check_out_at?: string | null
          company_id?: string
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          description?: string | null
          follow_up_of?: string | null
          id?: string
          last_contact_at?: string | null
          next_appointment_id?: string | null
          objective?: string | null
          previous_appointment_id?: string | null
          prospect_id?: string | null
          prospect_name?: string | null
          prospect_phone?: string | null
          record_kind?: string
          reschedule_reason?: string | null
          rescheduled_at?: string | null
          rescheduled_by?: string | null
          result?: Database["public"]["Enums"]["service_result"] | null
          result_notes?: string | null
          scheduled_at?: string | null
          seller_type?: string | null
          source_contact_id?: string | null
          status?: Database["public"]["Enums"]["service_status"]
          subject?: string | null
          type?: Database["public"]["Enums"]["service_type"]
          updated_at?: string
          visit_address?: string | null
          visit_location?: string | null
          visit_notes?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "service_interactions_appointment_id_fkey"
            columns: ["appointment_id"]
            isOneToOne: false
            referencedRelation: "crm_appointments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_appointment_id_fkey"
            columns: ["appointment_id"]
            isOneToOne: false
            referencedRelation: "crm_customer_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_appointment_id_fkey"
            columns: ["appointment_id"]
            isOneToOne: false
            referencedRelation: "crm_prospect_overview"
            referencedColumns: ["next_contact_id"]
          },
          {
            foreignKeyName: "service_interactions_appointment_id_fkey"
            columns: ["appointment_id"]
            isOneToOne: false
            referencedRelation: "service_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_follow_up_of_fkey"
            columns: ["follow_up_of"]
            isOneToOne: false
            referencedRelation: "crm_appointments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_follow_up_of_fkey"
            columns: ["follow_up_of"]
            isOneToOne: false
            referencedRelation: "crm_customer_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_follow_up_of_fkey"
            columns: ["follow_up_of"]
            isOneToOne: false
            referencedRelation: "crm_prospect_overview"
            referencedColumns: ["next_contact_id"]
          },
          {
            foreignKeyName: "service_interactions_follow_up_of_fkey"
            columns: ["follow_up_of"]
            isOneToOne: false
            referencedRelation: "service_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_next_appointment_id_fkey"
            columns: ["next_appointment_id"]
            isOneToOne: false
            referencedRelation: "crm_appointments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_next_appointment_id_fkey"
            columns: ["next_appointment_id"]
            isOneToOne: false
            referencedRelation: "crm_customer_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_next_appointment_id_fkey"
            columns: ["next_appointment_id"]
            isOneToOne: false
            referencedRelation: "crm_prospect_overview"
            referencedColumns: ["next_contact_id"]
          },
          {
            foreignKeyName: "service_interactions_next_appointment_id_fkey"
            columns: ["next_appointment_id"]
            isOneToOne: false
            referencedRelation: "service_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_previous_appointment_id_fkey"
            columns: ["previous_appointment_id"]
            isOneToOne: false
            referencedRelation: "crm_appointments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_previous_appointment_id_fkey"
            columns: ["previous_appointment_id"]
            isOneToOne: false
            referencedRelation: "crm_customer_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_previous_appointment_id_fkey"
            columns: ["previous_appointment_id"]
            isOneToOne: false
            referencedRelation: "crm_prospect_overview"
            referencedColumns: ["next_contact_id"]
          },
          {
            foreignKeyName: "service_interactions_previous_appointment_id_fkey"
            columns: ["previous_appointment_id"]
            isOneToOne: false
            referencedRelation: "service_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "crm_prospect_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "crm_prospects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_source_contact_id_fkey"
            columns: ["source_contact_id"]
            isOneToOne: false
            referencedRelation: "crm_appointments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_source_contact_id_fkey"
            columns: ["source_contact_id"]
            isOneToOne: false
            referencedRelation: "crm_customer_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_source_contact_id_fkey"
            columns: ["source_contact_id"]
            isOneToOne: false
            referencedRelation: "crm_prospect_overview"
            referencedColumns: ["next_contact_id"]
          },
          {
            foreignKeyName: "service_interactions_source_contact_id_fkey"
            columns: ["source_contact_id"]
            isOneToOne: false
            referencedRelation: "service_interactions"
            referencedColumns: ["id"]
          },
        ]
      }
      storefront_sections: {
        Row: {
          company_id: string
          created_at: string
          id: string
          position: number
          product_ids: string[]
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          created_at?: string
          id?: string
          position?: number
          product_ids?: string[]
          title: string
          updated_at?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          id?: string
          position?: number
          product_ids?: string[]
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "storefront_sections_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      suppliers: {
        Row: {
          address: string | null
          cep: string | null
          city: string | null
          company_id: string
          contact_name: string | null
          created_at: string | null
          created_by: string | null
          document: string | null
          email: string | null
          id: string
          logo_url: string | null
          name: string
          notes: string | null
          phone: string | null
          state: string | null
          updated_at: string | null
          whatsapp: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          cep?: string | null
          city?: string | null
          company_id: string
          contact_name?: string | null
          created_at?: string | null
          created_by?: string | null
          document?: string | null
          email?: string | null
          id?: string
          logo_url?: string | null
          name: string
          notes?: string | null
          phone?: string | null
          state?: string | null
          updated_at?: string | null
          whatsapp?: string | null
        }
        Update: {
          address?: string | null
          cep?: string | null
          city?: string | null
          company_id?: string
          contact_name?: string | null
          created_at?: string | null
          created_by?: string | null
          document?: string | null
          email?: string | null
          id?: string
          logo_url?: string | null
          name?: string
          notes?: string | null
          phone?: string | null
          state?: string | null
          updated_at?: string | null
          whatsapp?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "suppliers_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      thumbnail_failures: {
        Row: {
          attempt_token: string
          attempts: number
          company_id: string
          created_at: string
          id: string
          image_url: string
          kind: string
          last_attempt_at: string
          message: string | null
        }
        ComputedFields: never
        Insert: {
          attempt_token?: string
          attempts?: number
          company_id: string
          created_at?: string
          id?: string
          image_url: string
          kind: string
          last_attempt_at?: string
          message?: string | null
        }
        Update: {
          attempt_token?: string
          attempts?: number
          company_id?: string
          created_at?: string
          id?: string
          image_url?: string
          kind?: string
          last_attempt_at?: string
          message?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "thumbnail_failures_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      usage_events: {
        Row: {
          bytes_received: number
          bytes_sent: number
          channel: string
          client_key: string | null
          company_hint: string | null
          company_id: string | null
          created_at: string
          id: string
          image_bytes: number
          image_views: number
          method: string
          occurred_at: string
          packet_id: string
          requests: number
          source: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bytes_received?: number
          bytes_sent?: number
          channel: string
          client_key?: string | null
          company_hint?: string | null
          company_id?: string | null
          created_at?: string
          id?: string
          image_bytes?: number
          image_views?: number
          method: string
          occurred_at?: string
          packet_id: string
          requests?: number
          source: string
          updated_at?: string
        }
        Update: {
          bytes_received?: number
          bytes_sent?: number
          channel?: string
          client_key?: string | null
          company_hint?: string | null
          company_id?: string | null
          created_at?: string
          id?: string
          image_bytes?: number
          image_views?: number
          method?: string
          occurred_at?: string
          packet_id?: string
          requests?: number
          source?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "usage_events_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      usage_rejected_packets: {
        Row: {
          client_key: string | null
          created_at: string
          id: string
          reason: string
          source: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          client_key?: string | null
          created_at?: string
          id?: string
          reason: string
          source?: string | null
          updated_at?: string
        }
        Update: {
          client_key?: string | null
          created_at?: string
          id?: string
          reason?: string
          source?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      usage_unattributed_daily: {
        Row: {
          browser_egress_bytes_estimated: number
          browser_requests: number
          created_at: string
          image_egress_bytes_estimated: number
          image_views: number
          metric_date: string
          server_egress_bytes: number
          server_requests: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          browser_egress_bytes_estimated?: number
          browser_requests?: number
          created_at?: string
          image_egress_bytes_estimated?: number
          image_views?: number
          metric_date: string
          server_egress_bytes?: number
          server_requests?: number
          updated_at?: string
        }
        Update: {
          browser_egress_bytes_estimated?: number
          browser_requests?: number
          created_at?: string
          image_egress_bytes_estimated?: number
          image_views?: number
          metric_date?: string
          server_egress_bytes?: number
          server_requests?: number
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      b2b_customer_reconciliation_candidates: {
        Row: {
          company_id: string
          customer_profile_id: string | null
          customer_type: string
          document: string | null
          email: string | null
          id: string
          name: string
          phone: string | null
          price_list_id: string | null
        }
        ComputedFields: never
        Insert: {
          company_id?: string
          customer_profile_id?: string | null
          customer_type?: string
          document?: string | null
          email?: string | null
          id?: string
          name?: string
          phone?: string | null
          price_list_id?: string | null
        }
        Update: {
          company_id?: string
          customer_profile_id?: string | null
          customer_type?: string
          document?: string | null
          email?: string | null
          id?: string
          name?: string
          phone?: string | null
          price_list_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customers_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      b2b_distributor_customer_directory: {
        Row: {
          approved_at: string | null
          blocked_at: string | null
          company_id: string
          company_name: string
          created_at: string
          customer_company_name: string | null
          customer_document: string | null
          customer_email: string
          customer_id: string
          customer_name: string
          customer_phone: string | null
          customer_type: string | null
          decided_by: string | null
          decision_reason: string | null
          id: string
          linked_customer_id: string | null
          linked_customer_name: string | null
          linked_customer_profile_id: string | null
          rejected_at: string | null
          requested_at: string
          status: Database["public"]["Enums"]["distributor_customer_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          blocked_at?: string | null
          company_id?: string
          company_name?: string
          created_at?: string
          customer_company_name?: string | null
          customer_document?: string | null
          customer_email?: string
          customer_id?: string
          customer_name?: string
          customer_phone?: string | null
          customer_type?: string | null
          decided_by?: string | null
          decision_reason?: string | null
          id?: string
          linked_customer_id?: string | null
          linked_customer_name?: string | null
          linked_customer_profile_id?: string | null
          rejected_at?: string | null
          requested_at?: string
          status?: Database["public"]["Enums"]["distributor_customer_status"]
          updated_at?: string
        }
        Update: {
          approved_at?: string | null
          blocked_at?: string | null
          company_id?: string
          company_name?: string
          created_at?: string
          customer_company_name?: string | null
          customer_document?: string | null
          customer_email?: string
          customer_id?: string
          customer_name?: string
          customer_phone?: string | null
          customer_type?: string | null
          decided_by?: string | null
          decision_reason?: string | null
          id?: string
          linked_customer_id?: string | null
          linked_customer_name?: string | null
          linked_customer_profile_id?: string | null
          rejected_at?: string | null
          requested_at?: string
          status?: Database["public"]["Enums"]["distributor_customer_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "distributor_customers_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "distributor_customers_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customer_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_appointments: {
        Row: {
          appointment_id: string | null
          assigned_to: string | null
          cancel_reason: string | null
          channel: Database["public"]["Enums"]["service_channel"] | null
          check_in_at: string | null
          check_out_at: string | null
          company_id: string | null
          company_timezone: string | null
          company_today: string | null
          completed_at: string | null
          completed_local: string | null
          created_at: string | null
          created_by: string | null
          customer_city: string | null
          customer_document: string | null
          customer_id: string | null
          customer_name: string | null
          customer_phone: string | null
          description: string | null
          follow_up_of: string | null
          id: string | null
          last_contact_at: string | null
          next_appointment_id: string | null
          objective: string | null
          origin_completed_at: string | null
          origin_kind: string | null
          origin_scheduled_at: string | null
          origin_status: Database["public"]["Enums"]["service_status"] | null
          origin_subject: string | null
          previous_appointment_id: string | null
          prospect_company_name: string | null
          prospect_contact_name: string | null
          prospect_id: string | null
          prospect_name: string | null
          prospect_phone: string | null
          prospect_status:
            | Database["public"]["Enums"]["crm_prospect_status"]
            | null
          record_kind: string | null
          rescheduled_at: string | null
          rescheduled_by: string | null
          result: Database["public"]["Enums"]["service_result"] | null
          result_notes: string | null
          scheduled_at: string | null
          scheduled_local: string | null
          seller_name: string | null
          seller_type: string | null
          source_contact_id: string | null
          status: Database["public"]["Enums"]["service_status"] | null
          status_derived: string | null
          subject: string | null
          type: Database["public"]["Enums"]["service_type"] | null
          updated_at: string | null
          visit_address: string | null
          visit_location: string | null
          visit_notes: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "service_interactions_appointment_id_fkey"
            columns: ["appointment_id"]
            isOneToOne: false
            referencedRelation: "crm_appointments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_appointment_id_fkey"
            columns: ["appointment_id"]
            isOneToOne: false
            referencedRelation: "crm_customer_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_appointment_id_fkey"
            columns: ["appointment_id"]
            isOneToOne: false
            referencedRelation: "crm_prospect_overview"
            referencedColumns: ["next_contact_id"]
          },
          {
            foreignKeyName: "service_interactions_appointment_id_fkey"
            columns: ["appointment_id"]
            isOneToOne: false
            referencedRelation: "service_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_follow_up_of_fkey"
            columns: ["follow_up_of"]
            isOneToOne: false
            referencedRelation: "crm_appointments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_follow_up_of_fkey"
            columns: ["follow_up_of"]
            isOneToOne: false
            referencedRelation: "crm_customer_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_follow_up_of_fkey"
            columns: ["follow_up_of"]
            isOneToOne: false
            referencedRelation: "crm_prospect_overview"
            referencedColumns: ["next_contact_id"]
          },
          {
            foreignKeyName: "service_interactions_follow_up_of_fkey"
            columns: ["follow_up_of"]
            isOneToOne: false
            referencedRelation: "service_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_next_appointment_id_fkey"
            columns: ["next_appointment_id"]
            isOneToOne: false
            referencedRelation: "crm_appointments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_next_appointment_id_fkey"
            columns: ["next_appointment_id"]
            isOneToOne: false
            referencedRelation: "crm_customer_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_next_appointment_id_fkey"
            columns: ["next_appointment_id"]
            isOneToOne: false
            referencedRelation: "crm_prospect_overview"
            referencedColumns: ["next_contact_id"]
          },
          {
            foreignKeyName: "service_interactions_next_appointment_id_fkey"
            columns: ["next_appointment_id"]
            isOneToOne: false
            referencedRelation: "service_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_previous_appointment_id_fkey"
            columns: ["previous_appointment_id"]
            isOneToOne: false
            referencedRelation: "crm_appointments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_previous_appointment_id_fkey"
            columns: ["previous_appointment_id"]
            isOneToOne: false
            referencedRelation: "crm_customer_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_previous_appointment_id_fkey"
            columns: ["previous_appointment_id"]
            isOneToOne: false
            referencedRelation: "crm_prospect_overview"
            referencedColumns: ["next_contact_id"]
          },
          {
            foreignKeyName: "service_interactions_previous_appointment_id_fkey"
            columns: ["previous_appointment_id"]
            isOneToOne: false
            referencedRelation: "service_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "crm_prospect_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "crm_prospects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_source_contact_id_fkey"
            columns: ["source_contact_id"]
            isOneToOne: false
            referencedRelation: "crm_appointments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_source_contact_id_fkey"
            columns: ["source_contact_id"]
            isOneToOne: false
            referencedRelation: "crm_customer_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_source_contact_id_fkey"
            columns: ["source_contact_id"]
            isOneToOne: false
            referencedRelation: "crm_prospect_overview"
            referencedColumns: ["next_contact_id"]
          },
          {
            foreignKeyName: "service_interactions_source_contact_id_fkey"
            columns: ["source_contact_id"]
            isOneToOne: false
            referencedRelation: "service_interactions"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_categorized_products: {
        Row: {
          brand: string | null
          category: string | null
          category_ids: string[] | null
          category_names: string | null
          company_id: string | null
          created_at: string | null
          description: string | null
          hidden: boolean | null
          id: string | null
          image_thumbnail_url: string | null
          image_url: string | null
          internal_code: string | null
          name: string | null
          price: number | null
          resale_margin: number | null
          sku: string | null
          source_product_id: string | null
          stock: number | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "products_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_source_product_id_fkey"
            columns: ["source_product_id"]
            isOneToOne: false
            referencedRelation: "crm_categorized_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_source_product_id_fkey"
            columns: ["source_product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_source_product_id_fkey"
            columns: ["source_product_id"]
            isOneToOne: false
            referencedRelation: "visible_products"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_classifications: {
        Row: {
          categoria: string | null
          codigo: string | null
          ordem: number | null
          rotulo: string | null
          valor: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      crm_commercial_timeline: {
        Row: {
          actor_id: string | null
          channel: string | null
          company_id: string | null
          created_at: string | null
          customer_id: string | null
          customer_name: string | null
          description: string | null
          event_at: string | null
          event_id: string | null
          event_kind: string | null
          interaction_id: string | null
          next_action: string | null
          notes: string | null
          origin: string | null
          prospect_id: string | null
          prospect_name: string | null
          resolved_customer_id: string | null
          result: string | null
          result_notes: string | null
          seller_id: string | null
          seller_name: string | null
          seller_type: string | null
          status_derived: string | null
          subject: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      crm_customer_interactions: {
        Row: {
          appointment_id: string | null
          channel: Database["public"]["Enums"]["service_channel"] | null
          company_id: string | null
          company_timezone: string | null
          company_today: string | null
          completed_at: string | null
          completed_local: string | null
          created_at: string | null
          created_by: string | null
          customer_city: string | null
          customer_document: string | null
          customer_id: string | null
          customer_name: string | null
          customer_phone: string | null
          description: string | null
          id: string | null
          interaction_type: Database["public"]["Enums"]["service_type"] | null
          last_contact_at: string | null
          next_action: string | null
          next_appointment_id: string | null
          previous_appointment_id: string | null
          prospect_company_name: string | null
          prospect_contact_name: string | null
          prospect_id: string | null
          prospect_status:
            | Database["public"]["Enums"]["crm_prospect_status"]
            | null
          record_kind: string | null
          result: Database["public"]["Enums"]["service_result"] | null
          result_notes: string | null
          scheduled_at: string | null
          seller_id: string | null
          seller_name: string | null
          seller_type: string | null
          source_contact_id: string | null
          status: Database["public"]["Enums"]["service_status"] | null
          subject: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "service_interactions_appointment_id_fkey"
            columns: ["appointment_id"]
            isOneToOne: false
            referencedRelation: "crm_appointments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_appointment_id_fkey"
            columns: ["appointment_id"]
            isOneToOne: false
            referencedRelation: "crm_customer_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_appointment_id_fkey"
            columns: ["appointment_id"]
            isOneToOne: false
            referencedRelation: "crm_prospect_overview"
            referencedColumns: ["next_contact_id"]
          },
          {
            foreignKeyName: "service_interactions_appointment_id_fkey"
            columns: ["appointment_id"]
            isOneToOne: false
            referencedRelation: "service_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_next_appointment_id_fkey"
            columns: ["next_appointment_id"]
            isOneToOne: false
            referencedRelation: "crm_appointments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_next_appointment_id_fkey"
            columns: ["next_appointment_id"]
            isOneToOne: false
            referencedRelation: "crm_customer_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_next_appointment_id_fkey"
            columns: ["next_appointment_id"]
            isOneToOne: false
            referencedRelation: "crm_prospect_overview"
            referencedColumns: ["next_contact_id"]
          },
          {
            foreignKeyName: "service_interactions_next_appointment_id_fkey"
            columns: ["next_appointment_id"]
            isOneToOne: false
            referencedRelation: "service_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_previous_appointment_id_fkey"
            columns: ["previous_appointment_id"]
            isOneToOne: false
            referencedRelation: "crm_appointments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_previous_appointment_id_fkey"
            columns: ["previous_appointment_id"]
            isOneToOne: false
            referencedRelation: "crm_customer_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_previous_appointment_id_fkey"
            columns: ["previous_appointment_id"]
            isOneToOne: false
            referencedRelation: "crm_prospect_overview"
            referencedColumns: ["next_contact_id"]
          },
          {
            foreignKeyName: "service_interactions_previous_appointment_id_fkey"
            columns: ["previous_appointment_id"]
            isOneToOne: false
            referencedRelation: "service_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "crm_prospect_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "crm_prospects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_source_contact_id_fkey"
            columns: ["source_contact_id"]
            isOneToOne: false
            referencedRelation: "crm_appointments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_source_contact_id_fkey"
            columns: ["source_contact_id"]
            isOneToOne: false
            referencedRelation: "crm_customer_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_interactions_source_contact_id_fkey"
            columns: ["source_contact_id"]
            isOneToOne: false
            referencedRelation: "crm_prospect_overview"
            referencedColumns: ["next_contact_id"]
          },
          {
            foreignKeyName: "service_interactions_source_contact_id_fkey"
            columns: ["source_contact_id"]
            isOneToOne: false
            referencedRelation: "service_interactions"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_prospect_overview: {
        Row: {
          address: string | null
          city: string | null
          company_id: string | null
          company_name: string | null
          contact_name: string | null
          converted_at: string | null
          created_at: string | null
          created_by: string | null
          customer_city: string | null
          customer_document: string | null
          customer_id: string | null
          customer_name: string | null
          customer_phone: string | null
          document: string | null
          email: string | null
          first_contact_at: string | null
          follow_up_status: string | null
          id: string | null
          last_contact_at: string | null
          last_contact_channel: string | null
          last_contact_result: string | null
          loss_notes: string | null
          loss_reason: string | null
          lost_at: string | null
          next_contact_at: string | null
          next_contact_at_view: string | null
          next_contact_id: string | null
          next_contact_objective: string | null
          next_contact_status: string | null
          notes: string | null
          opportunity: string | null
          origin: string | null
          owner_id: string | null
          owner_name: string | null
          phone: string | null
          prospect_date: string | null
          seller_type: string | null
          seller_type_resolved: string | null
          state: string | null
          status: Database["public"]["Enums"]["crm_prospect_status"] | null
          updated_at: string | null
          whatsapp: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "crm_prospects_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_prospects_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      store_catalog_public: {
        Row: {
          brand: string | null
          category: string | null
          company_id: string
          description: string | null
          id: string
          image_thumbnail_url: string | null
          image_url: string | null
          name: string
          price: number | null
          sku: string | null
          stock: number | null
        }
        ComputedFields: never
        Insert: {
          brand?: string | null
          category?: string | null
          company_id?: string
          description?: string | null
          id?: string
          image_thumbnail_url?: string | null
          image_url?: string | null
          name?: string
          price?: number | null
          sku?: string | null
          stock?: number | null
        }
        Update: {
          brand?: string | null
          category?: string | null
          company_id?: string
          description?: string | null
          id?: string
          image_thumbnail_url?: string | null
          image_url?: string | null
          name?: string
          price?: number | null
          sku?: string | null
          stock?: number | null
        }
        Relationships: []
      }
      visible_products: {
        Row: {
          brand: string | null
          category: string | null
          company_id: string | null
          created_at: string | null
          description: string | null
          hidden: boolean | null
          id: string | null
          image_thumbnail_url: string | null
          image_url: string | null
          internal_code: string | null
          name: string | null
          price: number | null
          resale_margin: number | null
          sku: string | null
          source_product_id: string | null
          stock: number | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          brand?: string | null
          category?: string | null
          company_id?: string | null
          created_at?: string | null
          description?: string | null
          hidden?: boolean | null
          id?: string | null
          image_thumbnail_url?: string | null
          image_url?: string | null
          internal_code?: string | null
          name?: string | null
          price?: number | null
          resale_margin?: number | null
          sku?: string | null
          source_product_id?: string | null
          stock?: number | null
          updated_at?: string | null
        }
        Update: {
          brand?: string | null
          category?: string | null
          company_id?: string | null
          created_at?: string | null
          description?: string | null
          hidden?: boolean | null
          id?: string | null
          image_thumbnail_url?: string | null
          image_url?: string | null
          internal_code?: string | null
          name?: string | null
          price?: number | null
          resale_margin?: number | null
          sku?: string | null
          source_product_id?: string | null
          stock?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "products_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_source_product_id_fkey"
            columns: ["source_product_id"]
            isOneToOne: false
            referencedRelation: "crm_categorized_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_source_product_id_fkey"
            columns: ["source_product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_source_product_id_fkey"
            columns: ["source_product_id"]
            isOneToOne: false
            referencedRelation: "visible_products"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      accept_invite: { Args: { _token: string }; Returns: Json }
      assign_product_categories: {
        Args: { _categories: string[]; _company: string; _products: string[] }
        Returns: Json
      }
      authorize_product_import: {
        Args: { _company: string }
        Returns: undefined
      }
      b2b_access_request_history: {
        Args: { p_link_id: string }
        Returns: {
          id: string
          previous_status: string | null
          new_status: string
          reason: string | null
          customer_name: string
          customer_email: string
          decided_by_name: string | null
          created_at: string
        }[]
      }
      b2b_associate_customer_profile: {
        Args: { p_customer_id: string; p_customer_profile_id: string }
        Returns: string
      }
      b2b_can_decide_customer_access: {
        Args: { p_company_id: string }
        Returns: boolean
      }
      b2b_can_manage_store_access: {
        Args: { p_company_id: string }
        Returns: boolean
      }
      b2b_can_view_protected_price: {
        Args: { p_company_id: string }
        Returns: boolean
      }
      b2b_cart_add_item: {
        Args: { p_company_id: string; p_product_id: string; p_quantity: number }
        Returns: string
      }
      b2b_cart_count: {
        Args: { p_company_id: string }
        Returns: number
      }
      b2b_cart_get: {
        Args: { p_company_id: string }
        Returns: {
          cart_id: string
          product_id: string
          name: string
          sku: string | null
          image_url: string | null
          stock: number | null
          hidden: boolean
          quantity: number
          unit_price: number | null
          line_total: number | null
        }[]
      }
      b2b_cart_remove_item: {
        Args: { p_company_id: string; p_product_id: string }
        Returns: boolean
      }
      b2b_cart_set_item_qty: {
        Args: { p_company_id: string; p_product_id: string; p_quantity: number }
        Returns: boolean
      }
      b2b_claim_customer_profile: {
        Args: { p_customer_id: string }
        Returns: string
      }
      b2b_company_accepts_access_requests: {
        Args: { p_company_id: string }
        Returns: boolean
      }
      b2b_company_publishes_prices: {
        Args: { p_company_id: string }
        Returns: boolean
      }
      b2b_create_order: {
        Args: { p_company_id: string; p_notes?: string | null }
        Returns: {
          quote_id: string
          number: number
          total: number
          item_count: number
        }[]
      }
      b2b_current_customer_profile: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      b2b_customer_access_state: {
        Args: { p_company_id: string }
        Returns: {
          status: string
          decision_reason: string | null
          previous_reason: string | null
          requested_at: string | null
          decided_at: string | null
          attempts: number
          can_request: boolean
          company_name: string | null
          company_accepts_requests: boolean
        }[]
      }
      b2b_decide_distributor_access: {
        Args: {
          p_link_id: string
          p_approved: boolean
          p_reason?: string | null
        }
        Returns: Database["public"]["Enums"]["distributor_customer_status"]
      }
      b2b_effective_price: {
        Args: {
          p_company_id: string
          p_customer_profile_id: string
          p_product_id: string
        }
        Returns: number
      }
      b2b_effective_price_for_current: {
        Args: { p_company_id: string; p_product_id: string }
        Returns: number
      }
      b2b_ensure_customer_profile: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      b2b_has_recent_demand: {
        Args: {
          p_company_id: string
          p_contact: string
          p_days?: number
          p_product_id: string
        }
        Returns: boolean
      }
      b2b_is_distributor_member: {
        Args: { p_company_id: string }
        Returns: boolean
      }
      b2b_is_public_store: {
        Args: { p_company_id: string }
        Returns: boolean
      }
      b2b_list_access_requests: {
        Args: {
          p_company_id: string
          p_status?: string | null
          p_search?: string | null
          p_limit?: number
          p_offset?: number
        }
        Returns: {
          link_id: string
          customer_profile_id: string
          customer_name: string
          customer_email: string
          customer_company: string
          customer_phone: string
          customer_document: string
          status: Database["public"]["Enums"]["distributor_customer_status"]
          requested_at: string
          approved_at: string | null
          rejected_at: string | null
          blocked_at: string | null
          decided_at: string | null
          decision_reason: string | null
          linked_customer_id: string | null
          linked_customer_name: string | null
          attempts: number
          history_count: number
          total_count: number
        }[]
      }
      b2b_my_carts: {
        Args: Record<PropertyKey, never>
        Returns: {
          company_id: string
          name: string
          slug: string
          logo_url: string | null
          primary_color: string | null
          cart_id: string
          item_count: number
          quantity_total: number
          total: number
          updated_at: string | null
        }[]
      }
      b2b_my_distributors: {
        Args: Record<PropertyKey, never>
        Returns: {
          company_id: string
          name: string
          slug: string
          order_count: number
        }[]
      }
      b2b_my_order_detail: {
        Args: { p_quote_id: string }
        Returns: Json
      }
      b2b_my_orders: {
        Args: {
          p_company_id?: string | null
          p_status?: string | null
          p_from?: string | null
          p_to?: string | null
          p_search?: string | null
          p_limit?: number | null
          p_offset?: number | null
        }
        Returns: {
          id: string
          number: number
          company_id: string
          distributor_name: string
          distributor_slug: string
          status: string
          total: number
          item_count: number
          quantity_total: number
          created_at: string
          expected_delivery: string | null
          installments: number
          interval_days: number
        }[]
      }
      b2b_my_profile: {
        Args: Record<PropertyKey, never>
        Returns: {
          id: string
          email: string
          name: string
          company_name: string | null
          phone: string | null
          document: string | null
          customer_type: string | null
          status: string
          created_at: string | null
          updated_at: string | null
        }[]
      }
      b2b_my_relationships: {
        Args: Record<PropertyKey, never>
        Returns: {
          company_id: string
          name: string
          slug: string
          logo_url: string | null
          primary_color: string | null
          store_enabled: boolean
          status: string
          requested_at: string | null
          decided_at: string | null
          decision_reason: string | null
          can_request: boolean
          order_count: number
          cart_item_count: number
          cart_total: number
        }[]
      }
      b2b_my_summary: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      b2b_owns_customer_profile: {
        Args: { p_customer_profile_id: string }
        Returns: boolean
      }
      b2b_relationship_status: {
        Args: { p_company_id: string }
        Returns: string
      }
      b2b_request_distributor_access: {
        Args: { p_company_id: string }
        Returns: string
      }
      b2b_require_approved_relationship: {
        Args: { p_company_id: string }
        Returns: string
      }
      b2b_set_order_status: {
        Args: {
          p_quote_id: string
          p_status: string
          p_note?: string | null
        }
        Returns: {
          quote_id: string
          number: number
          status: string
        }[]
      }
      b2b_set_store_access_mode: {
        Args: { p_company_id: string; p_mode: string }
        Returns: string
      }
      b2b_store_access_granted: {
        Args: { p_company_id: string }
        Returns: boolean
      }
      b2b_store_access_mode: {
        Args: { p_company_id: string }
        Returns: string
      }
      b2b_store_catalog_visible: {
        Args: { p_company_id: string }
        Returns: boolean
      }
      b2b_store_catalog_priced: {
        Args: { p_company_id: string }
        Returns: {
          id: string
          name: string
          brand: string | null
          category: string | null
          description: string | null
          sku: string | null
          stock: number | null
          price: number | null
          price_list_id: string | null
          image_url: string | null
          image_thumbnail_url: string | null
        }[]
      }
      b2b_store_prices: {
        Args: { p_company_id: string; p_product_ids: string[] }
        Returns: {
          product_id: string
          name: string
          sku: string | null
          stock: number | null
          price: number | null
        }[]
      }
      b2b_update_distributor_access: {
        Args: {
          p_link_id: string
          p_action: string
          p_reason?: string | null
        }
        Returns: Database["public"]["Enums"]["distributor_customer_status"]
      }
      b2b_update_my_profile: {
        Args: {
          p_name: string
          p_company_name?: string | null
          p_phone?: string | null
          p_document?: string | null
          p_customer_type?: string | null
        }
        Returns: {
          id: string
          email: string
          name: string
          company_name: string | null
          phone: string | null
          document: string | null
          customer_type: string | null
          status: string
          created_at: string | null
          updated_at: string | null
        }[]
      }
      begin_product_import: {
        Args: {
          _company: string
          _duplicates: number
          _file: string
          _invalid: number
          _total: number
        }
        Returns: string
      }
      brand_visibility_key: { Args: { value: string }; Returns: string }
      can_view_company_usage: { Args: { _company: string }; Returns: boolean }
      cancel_product_import: { Args: { _job: string }; Returns: undefined }
      collect_company_usage: { Args: { _date?: string }; Returns: Json }
      company_activity_feed: {
        Args: {
          _company: string
          _from: string
          _limit?: number
          _only_images?: boolean
          _to: string
          _user?: string
        }
        Returns: {
          action: string
          created_at: string
          entity_name: string
          entity_type: string
          id: string
          user_id: string
          user_name: string
        }[]
      }
      company_activity_feed_filtered: {
        Args: {
          _action?: string
          _company: string
          _from: string
          _limit?: number
          _to: string
          _user?: string
        }
        Returns: {
          action: string
          created_at: string
          entity_name: string
          entity_type: string
          id: string
          user_id: string
          user_name: string
        }[]
      }
      company_activity_summary: {
        Args: { _company: string; _from: string; _to: string }
        Returns: {
          creates: number
          deletes: number
          images: number
          last_at: string
          total: number
          updates: number
          user_id: string
          user_name: string
        }[]
      }
      company_activity_summary_filtered: {
        Args: {
          _action?: string
          _company: string
          _from: string
          _to: string
          _user?: string
        }
        Returns: {
          creates: number
          deletes: number
          images: number
          last_at: string
          total: number
          updates: number
          user_id: string
          user_name: string
        }[]
      }
      company_brand_stats: { Args: { _company: string }; Returns: Json }
      company_catalog_facets: { Args: { _company: string }; Returns: Json }
      company_has_members: { Args: { _company: string }; Returns: boolean }
      company_image_coverage: { Args: { _company: string }; Returns: Json }
      company_image_uploads: {
        Args: { _company: string; _from: string; _to: string }
        Returns: {
          created_at: string
          entity_id: string
          user_id: string
          user_name: string
        }[]
      }
      company_search_brands: {
        Args: { _company: string; _term?: string }
        Returns: Json
      }
      consolidate_company_traffic: { Args: { _date?: string }; Returns: Json }
      convert_quote: { Args: { _quote: string }; Returns: undefined }
      count_audit_log: { Args: Record<PropertyKey, never>; Returns: number }
      create_company_with_owner: {
        Args: {
          _entity_type: Database["public"]["Enums"]["entity_type"]
          _legal_name: string
          _name: string
          _slug: string
          _tax_id: string
        }
        Returns: {
          id: string
          slug: string
        }[]
      }
      crm_alerts: {
        Args: { p_company: string }
        Returns: {
          body: string
          delay_minutes: number
          id: string
          interaction_id: string
          record_kind: string
          scheduled_at: string
          title: string
          type: string
          user_id: string
        }[]
      }
      crm_alerts_center: {
        Args: { p_company: string }
        Returns: {
          action_kind: string
          action_label: string
          body: string
          client_name: string
          created_at: string
          id: string
          interaction_id: string
          prospect_id: string
          scheduled_at: string
          seller_name: string
          seller_type: string
          severity: string
          status_derived: string
          title: string
          type: string
          viewed_at: string
        }[]
      }
      crm_can_edit_interaction: {
        Args: { p_assigned: string; p_company: string; p_created: string }
        Returns: boolean
      }
      crm_can_manage_company: { Args: { _company: string }; Returns: boolean }
      crm_cancel_appointment: {
        Args: { p_interaction: string; p_reason: string }
        Returns: undefined
      }
      crm_company_sellers: {
        Args: { p_company: string }
        Returns: {
          email: string
          is_manager: boolean
          name: string
          role: Database["public"]["Enums"]["membership_role"]
          seller_type: string
          user_id: string
        }[]
      }
      crm_convert_prospect: {
        Args: { p_payload: Json; p_prospect: string }
        Returns: string
      }
      crm_create_appointment: {
        Args: { p_company: string; p_payload: Json }
        Returns: Json
      }
      crm_create_prospect: {
        Args: { p_company: string; p_payload: Json }
        Returns: string
      }
      crm_enum_label: {
        Args: { p_default?: string; p_type_name: string; p_value: string }
        Returns: string
      }
      crm_insert_interaction: {
        Args: {
          p_assigned: string
          p_channel: Database["public"]["Enums"]["service_channel"]
          p_company: string
          p_customer: string
          p_description: string
          p_follow_up_of: string
          p_objective: string
          p_prospect_id?: string
          p_prospect_name: string
          p_prospect_phone: string
          p_record_kind?: string
          p_result: Database["public"]["Enums"]["service_result"]
          p_result_notes?: string
          p_scheduled_at: string
          p_seller_type: string
          p_status: Database["public"]["Enums"]["service_status"]
          p_subject: string
          p_type: Database["public"]["Enums"]["service_type"]
          p_visit_address: string
          p_visit_location: string
        }
        Returns: string
      }
      crm_link_origin: {
        Args: { p_interaction: string; p_origin: string }
        Returns: undefined
      }
      crm_link_prospect_customer: {
        Args: { p_customer: string; p_prospect: string }
        Returns: string
      }
      crm_management_dashboard: {
        Args: {
          p_channel?: string
          p_company: string
          p_end: string
          p_seller?: string
          p_seller_type?: string
          p_stage?: string
          p_start: string
          p_status?: string
        }
        Returns: Json
      }
      crm_period_bounds: {
        Args: { p_anchor?: string; p_company: string; p_period: string }
        Returns: {
          end_at: string
          start_at: string
        }[]
      }
      crm_register_contact: {
        Args: {
          p_close?: boolean
          p_interaction: string
          p_next?: Json
          p_notes: string
          p_result: string
        }
        Returns: Json
      }
      crm_reschedule_appointment: {
        Args: {
          p_interaction: string
          p_reason: string
          p_scheduled_at: string
        }
        Returns: undefined
      }
      crm_set_alert_viewed: {
        Args: { p_company: string; p_notification: string; p_viewed?: boolean }
        Returns: string
      }
      crm_set_prospect_stage: {
        Args: {
          p_notes?: string
          p_prospect: string
          p_reason?: string
          p_stage: string
        }
        Returns: string
      }
      crm_set_seller_profile: {
        Args: { p_company: string; p_seller_type: string }
        Returns: string
      }
      crm_sync_alerts: {
        Args: { p_company: string; p_minutes?: number }
        Returns: number
      }
      crm_update_appointment: {
        Args: { p_interaction: string; p_payload: Json }
        Returns: undefined
      }
      crm_update_prospect: {
        Args: { p_payload: Json; p_prospect: string }
        Returns: undefined
      }
      current_user_companies: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      enqueue_product_import: {
        Args: { _confirmation: string; _job: string }
        Returns: undefined
      }
      fuzzy_product_search: {
        Args: {
          _company: string
          _limit_count?: number
          _order_by?: string
          _order_dir?: string
          _query: string
          _show_all?: boolean
        }
        Returns: {
          brand: string
          category: string
          id: string
          image_url: string
          name: string
          price: number
          similarity: number
          sku: string
          stock: number
        }[]
      }
      get_invite_by_token: {
        Args: { _token: string }
        Returns: {
          company_id: string
          company_name: string
          company_slug: string
          email: string
          expires_at: string
          id: string
          role: Database["public"]["Enums"]["membership_role"]
          status: string
        }[]
      }
      get_user_company_id: { Args: { _user_id: string }; Returns: string }
      has_company_role: {
        Args: {
          _company: string
          _role: Database["public"]["Enums"]["membership_role"]
        }
        Returns: boolean
      }
      has_permission: {
        Args: { _key: string; _membership_id: string }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["user_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_member_of: { Args: { _company: string }; Returns: boolean }
      member_can: { Args: { _company: string; _key: string }; Returns: boolean }
      next_order_number: { Args: { _company: string }; Returns: number }
      next_quote_number: { Args: { _company: string }; Returns: number }
      prepare_product_import: { Args: { _job: string }; Returns: Json }
      process_product_import_queue: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      product_costs: {
        Args: { _company: string; _ids: string[] }
        Returns: {
          cost_price: number
          id: string
        }[]
      }
      purge_deleted_quotes: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      purge_old_audit_log: { Args: Record<PropertyKey, never>; Returns: number }
      read_audit_log: {
        Args: { p_limit?: number; p_offset?: number }
        Returns: {
          action: string
          created_at: string
          entity_id: string
          entity_name: string
          entity_type: string
          id: string
          metadata: Json
          user_name: string
        }[]
      }
      show_limit: { Args: Record<PropertyKey, never>; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
      store_catalog_facets: {
        Args: { _company: string }
        Returns: Json
      }
      store_category_facets: {
        Args: { _company: string }
        Returns: {
          category_id: string
          name: string
          parent_id: string
          path: string
          position: number
          product_count: number
        }[]
      }
      store_product_ids_by_category: {
        Args: { _category: string; _company: string }
        Returns: {
          product_id: string
        }[]
      }
      upload_product_import_rows: {
        Args: { _job: string; _offset: number; _rows: Json }
        Returns: undefined
      }
      usage_company_data: { Args: { _company: string }; Returns: Json }
      usage_object_sizes: {
        Args: { _paths: string[] }
        Returns: {
          path: string
          size: number
        }[]
      }
      usage_storage_by_company: {
        Args: Record<PropertyKey, never>
        Returns: {
          bucket_id: string
          company_id: string
          files_count: number
          total_bytes: number
        }[]
      }
      usage_storage_orphans: {
        Args: Record<PropertyKey, never>
        Returns: {
          bucket_id: string
          files_count: number
          path_prefix: string
          total_bytes: number
        }[]
      }
      usage_traffic_daily_job: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      verify_catalog_snapshot_cron: {
        Args: { _secret: string; _task: string }
        Returns: boolean
      }
    }
    Enums: {
      crm_prospect_status:
        | "novo"
        | "primeiro_contato"
        | "em_negociacao"
        | "aguardando_retorno"
        | "convertido"
        | "sem_interesse"
        | "perdido"
      distributor_customer_status: "pending" | "approved" | "rejected" | "blocked"
      entity_type: "PF" | "PJ"
      invite_status: "PENDING" | "ACCEPTED" | "REVOKED"
      membership_role: "OWNER" | "SELLER"
      membership_status: "ACTIVE" | "INVITED"
      service_channel:
        | "telefone"
        | "whatsapp"
        | "presencial_interno"
        | "presencial_externo"
        | "redes_sociais"
        | "presencial"
      service_result:
        | "sem_resposta"
        | "interessado"
        | "negociando"
        | "venda_concluida"
        | "nao_interessado"
        | "contato_realizado"
        | "nao_conseguiu_contato"
        | "solicitou_cotacao"
        | "retornar_depois"
      service_status:
        | "aberto"
        | "em_andamento"
        | "aguardando_retorno"
        | "concluido"
        | "cancelado"
        | "reagendado"
      service_type:
        | "venda"
        | "financeiro"
        | "suporte"
        | "prospeccao"
        | "atendimento"
        | "pos_venda"
        | "retorno"
      user_role: "admin" | "owner" | "seller"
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
      crm_prospect_status: [
        "novo",
        "primeiro_contato",
        "em_negociacao",
        "aguardando_retorno",
        "convertido",
        "sem_interesse",
        "perdido",
      ],
      distributor_customer_status: ["pending", "approved", "rejected", "blocked"],
      entity_type: ["PF", "PJ"],
      invite_status: ["PENDING", "ACCEPTED", "REVOKED"],
      membership_role: ["OWNER", "SELLER"],
      membership_status: ["ACTIVE", "INVITED"],
      service_channel: [
        "telefone",
        "whatsapp",
        "presencial_interno",
        "presencial_externo",
        "redes_sociais",
        "presencial",
      ],
      service_result: [
        "sem_resposta",
        "interessado",
        "negociando",
        "venda_concluida",
        "nao_interessado",
        "contato_realizado",
        "nao_conseguiu_contato",
        "solicitou_cotacao",
        "retornar_depois",
      ],
      service_status: [
        "aberto",
        "em_andamento",
        "aguardando_retorno",
        "concluido",
        "cancelado",
        "reagendado",
      ],
      service_type: [
        "venda",
        "financeiro",
        "suporte",
        "prospeccao",
        "atendimento",
        "pos_venda",
        "retorno",
      ],
      user_role: ["admin", "owner", "seller"],
    },
  },
} as const
