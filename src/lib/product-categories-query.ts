import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import type { ProductCategory, CategoryAssignment } from "@/lib/product-categories";

export function categoriesQuery(companyId: string) {
  return queryOptions({
    queryKey: ["product-categories", companyId],
    staleTime: 10_000,
    queryFn: () => fetchAllRows<ProductCategory>(() => supabase.from("product_categories").select("*").eq("company_id", companyId)),
  });
}

export function assignmentsQuery(companyId: string, productIds: string[]) {
  return queryOptions({
    queryKey: ["category-assignments", companyId, [...productIds].sort()],
    staleTime: 0,
    queryFn: async () => {
      const rows: CategoryAssignment[] = [];
      for (let start = 0; start < productIds.length; start += 100) {
        const batch = productIds.slice(start, start + 100);
        rows.push(...await fetchAllRows<CategoryAssignment>(() => supabase.from("product_category_assignments").select("id, product_id, category_id").eq("company_id", companyId).in("product_id", batch)));
      }
      return rows;
    },
  });
}

/**
 * Marcas distintas da loja.
 * Usa a função SQL store_distinct_brands (SELECT DISTINCT + SECURITY INVOKER),
 * evitando baixar uma linha por produto. O cache do React Query mantém a lista
 * por 5 minutos, reduzindo o tráfego repetido para o Supabase.
 */
export function distinctBrandsQuery(companyId: string) {
  return queryOptions({
    queryKey: ["store-distinct-brands", companyId],
    staleTime: 5 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("store_distinct_brands", { p_company_id: companyId });
      if (error) throw error;
      return ((data as string[] | null) ?? []).filter((b) => !!b && b.trim() !== "");
    },
  });
}

/**
 * Categorias distintas da loja (mesma estratégia das marcas).
 */
export function distinctStoreCategoriesQuery(companyId: string) {
  return queryOptions({
    queryKey: ["store-distinct-categories", companyId],
    staleTime: 5 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("store_distinct_categories", { p_company_id: companyId });
      if (error) throw error;
      return ((data as string[] | null) ?? []).filter((c) => !!c && c.trim() !== "");
    },
  });
}
