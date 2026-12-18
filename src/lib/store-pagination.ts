export type StoreProduct = {
  id: string; name: string; brand: string | null; category: string | null;
  /** `null` = preço não publicado pela distribuidora (exibido como "Sob consulta"). */
  description: string | null; price: number | null; stock: number | null;
  image_url: string | null; image_thumbnail_url?: string | null; sku: string | null;
  /** Código interno da distribuidora ("COD"). */
  internal_code?: string | null;
};

export type StoreCompany = {
  id: string; name: string; slug: string;
  logo_url: string | null; whatsapp_number: string | null;
  primary_color: string | null; accent_color: string | null; store_display_name: string | null;
  show_prices: boolean | null;
  store_default_stock_filter: "all" | "available" | null;
};

export type StoreSection = {
  id: string; title: string; product_ids: string[]; position: number;
};

export type StoreLoaderData = {
  company: StoreCompany;
  featured: StoreProduct[];
  sections: StoreSection[];
  allBrands: string[];
  brandNames: string[];
  brandLogos: Record<string, string>;
  hiddenBrandKeys: string[];
  shareQuery: string;
  shareBrand: string;
  shareStock: string;
  shareResults: StoreProduct[] | null;
};
