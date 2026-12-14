import type { Database as GeneratedDatabase, Json } from "@/integrations/supabase/types";

// Companion contracts for the checked-in portal migrations. Never replace generated types.
type QuoteStatusHistoryRow = {
  id: string;
  quote_id: string;
  company_id: string;
  buyer_customer_profile_id: string | null;
  previous_status: string | null;
  new_status: string;
  changed_by: string | null;
  changed_by_name: string | null;
  note: string | null;
  created_at: string;
};

type PortalFunctions = {
  b2b_cart_get: {
    Args: { p_company_id: string | null };
    Returns: {
      cart_id: string | null;
      product_id: string | null;
      name: string | null;
      sku: string | null;
      image_url: string | null;
      stock: number | null;
      hidden: boolean | null;
      quantity: number | null;
      unit_price: number | null;
      line_total: number | null;
    }[];
  };
  b2b_cart_add_item: {
    Args: { p_company_id: string | null; p_product_id: string | null; p_quantity: number | null };
    Returns: string;
  };
  b2b_cart_set_item_qty: {
    Args: { p_company_id: string | null; p_product_id: string | null; p_quantity: number | null };
    Returns: boolean;
  };
  b2b_cart_remove_item: {
    Args: { p_company_id: string | null; p_product_id: string | null };
    Returns: boolean;
  };
  b2b_create_order: {
    Args: { p_company_id: string | null; p_notes?: string | null };
    Returns: {
      quote_id: string | null;
      number: number | null;
      total: number | null;
      item_count: number | null;
    }[];
  };
  b2b_set_order_status: {
    Args: { p_quote_id: string | null; p_status: string | null; p_note?: string | null };
    Returns: { quote_id: string | null; number: number | null; status: string | null }[];
  };
  b2b_my_orders: {
    Args: {
      p_company_id?: string | null;
      p_status?: string | null;
      p_from?: string | null;
      p_to?: string | null;
      p_search?: string | null;
      p_limit?: number | null;
      p_offset?: number | null;
    };
    Returns: {
      id: string | null;
      number: number | null;
      company_id: string | null;
      distributor_name: string | null;
      distributor_slug: string | null;
      status: string | null;
      total: number | null;
      item_count: number | null;
      quantity_total: number | null;
      created_at: string | null;
      expected_delivery: string | null;
      installments: number | null;
      interval_days: number | null;
    }[];
  };
  b2b_my_distributors: {
    Args: {};
    Returns: {
      company_id: string | null;
      name: string | null;
      slug: string | null;
      order_count: number | null;
    }[];
  };
  b2b_my_order_detail: { Args: { p_quote_id: string | null }; Returns: Json };
  b2b_my_relationships: {
    Args: {};
    Returns: {
      company_id: string | null;
      name: string | null;
      slug: string | null;
      logo_url: string | null;
      primary_color: string | null;
      store_enabled: boolean | null;
      status: string | null;
      requested_at: string | null;
      decided_at: string | null;
      decision_reason: string | null;
      can_request: boolean | null;
      order_count: number | null;
      cart_item_count: number | null;
      cart_total: number | null;
    }[];
  };
  b2b_my_carts: {
    Args: {};
    Returns: {
      company_id: string | null;
      name: string | null;
      slug: string | null;
      logo_url: string | null;
      primary_color: string | null;
      cart_id: string | null;
      item_count: number | null;
      quantity_total: number | null;
      total: number | null;
      updated_at: string | null;
    }[];
  };
  b2b_my_summary: { Args: {}; Returns: Json };
  b2b_my_profile: {
    Args: {};
    Returns: {
      id: string | null;
      email: string | null;
      name: string | null;
      company_name: string | null;
      phone: string | null;
      document: string | null;
      customer_type: string | null;
      status: string | null;
      created_at: string | null;
      updated_at: string | null;
    }[];
  };
  b2b_update_my_profile: {
    Args: {
      p_name: string | null;
      p_company_name?: string | null;
      p_phone?: string | null;
      p_document?: string | null;
      p_customer_type?: string | null;
    };
    Returns: {
      id: string | null;
      email: string | null;
      name: string | null;
      company_name: string | null;
      phone: string | null;
      document: string | null;
      customer_type: string | null;
      status: string | null;
      created_at: string | null;
      updated_at: string | null;
    }[];
  };
  b2b_has_recent_demand: {
    Args: {
      p_company_id: string | null;
      p_product_id: string | null;
      p_contact: string | null;
      p_days?: number | null;
    };
    Returns: boolean;
  };
};

export type AppDatabase = Omit<GeneratedDatabase, "public"> & {
  public: Omit<GeneratedDatabase["public"], "Functions" | "Tables"> & {
    Functions: Omit<GeneratedDatabase["public"]["Functions"], keyof PortalFunctions> &
      PortalFunctions;
    Tables: GeneratedDatabase["public"]["Tables"] & {
      quote_status_history: {
        Row: QuoteStatusHistoryRow;
        Insert: Partial<QuoteStatusHistoryRow> &
          Pick<QuoteStatusHistoryRow, "quote_id" | "company_id" | "new_status">;
        Update: Partial<QuoteStatusHistoryRow>;
        Relationships: [];
      };
    };
  };
};
