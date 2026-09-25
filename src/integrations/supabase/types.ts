// You can find type definitions for tables in the Supabase
// database here: https://www.supabase.com/docs/guides/database/overview

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          full_name: string | null;
          email: string;
          phone: string | null;
          avatar_url: string | null;
          role: "ADMIN" | "MEMBER" | "OWNER" | "VIEWER";
          company_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          full_name?: string | null;
          email: string;
          phone?: string | null;
          avatar_url?: string | null;
          role?: "ADMIN" | "MEMBER" | "OWNER" | "VIEWER";
          company_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          full_name?: string | null;
          email?: string;
          phone?: string | null;
          avatar_url?: string | null;
          role?: "ADMIN" | "MEMBER" | "OWNER" | "VIEWER";
          company_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
      };
      suppliers: {
        Row: {
          id: string;
          company_id: string;
          name: string;
          contact_name: string | null;
          email: string | null;
          phone: string | null;
          whatsapp: string | null;
          document: string | null;
          address: string | null;
          city: string | null;
          state: string | null;
          cep: string | null;
          logo_url: string | null;
          notes: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          company_id: string;
          name: string;
          contact_name?: string | null;
          email?: string | null;
          phone?: string | null;
          whatsapp?: string | null;
          document?: string | null;
          address?: string | null;
          city?: string | null;
          state?: string | null;
          cep?: string | null;
          logo_url?: string | null;
          notes?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          company_id?: string;
          name?: string;
          contact_name?: string | null;
          email?: string | null;
          phone?: string | null;
          whatsapp?: string | null;
          document?: string | null;
          address?: string | null;
          city?: string | null;
          state?: string | null;
          cep?: string | null;
          logo_url?: string | null;
          notes?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
      };
      brand_logos: {
        Row: {
          id: string;
          company_id: string;
          name: string;
          logo_url: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          company_id: string;
          name: string;
          logo_url?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          company_id?: string;
          name?: string;
          logo_url?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
      };
      // Add your Supabase tables here
    };
    Views: {
      [_ in string]: never;
    };
    Functions: {
      [_ in string]: never;
    };
    Enums: {
      [_ in string]: never;
    };
  };
};

export type Tables<T extends keyof Database["public"]["Tables"]> = Database["public"]["Tables"][T]["Row"];
export type InsertTables<T extends keyof Database["public"]["Tables"]> = Database["public"]["Tables"][T]["Insert"];
export type UpdateTables<T extends keyof Database["public"]["Tables"]> = Database["public"]["Tables"][T]["Update"];
