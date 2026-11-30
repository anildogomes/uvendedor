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
