import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { useProductsRealtime } from "@/hooks/use-products-realtime";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import { loadCompanyBrands } from "@/lib/product-search.functions";
import { restoreDashboardSearchFilter, type DashboardSearchFilter as SearchFilter } from "@/lib/dashboard-search-filter";
import type { SuggestedProduct } from "@/lib/product-suggestions";
import { DashboardProductSearch } from "@/components/dashboard-product-search";
import { DashboardSearchFilter } from "@/components/dashboard-search-filter";
import { ProductImageCoverage } from "@/components/product-image-coverage";
import { ImageUploadersPanel } from "@/components/image-uploaders-panel";

export const Route = createFileRoute("/app/$slug/dashboard")({
  head: () => ({ meta: [{ title: "Dashboard — Uvendedor" }] }),
  component: DashboardPage,
});

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return "Bom dia";
  if (h < 18) return "Boa tarde";
  return "Boa noite";
}

function DashboardPage() {
  const { slug } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { currentCompanyId, profile } = useAuth();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<SearchFilter>({ mode: "brands", value: null });
  const storageKey = `dashboard-search-filter:${currentCompanyId ?? ""}`;

  useEffect(() => {
    if (!currentCompanyId || typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(storageKey);
      setFilter(restoreDashboardSearchFilter(raw ? JSON.parse(raw) : null));
    } catch {
      setFilter({ mode: "brands", value: null });
    }
  }, [currentCompanyId, storageKey]);

  const changeFilter = (next: SearchFilter) => {
    setFilter(next);
    try {
      window.localStorage.setItem(storageKey, JSON.stringify({ searchMode: "brands", brand: next.value }));
    } catch {
      /* ignore */
    }
  };

  useProductsRealtime(currentCompanyId, () => {
    void queryClient.invalidateQueries({ queryKey: ["dashboard-search-products", currentCompanyId] });
    void queryClient.invalidateQueries({ queryKey: ["dashboard-search-brands", currentCompanyId] });
  });

  const { data, isPending } = useQuery({
    queryKey: ["dashboard-search-products", currentCompanyId, filter.value],
    enabled: Boolean(currentCompanyId),
    staleTime: 60_000,
    queryFn: () =>
      fetchAllRows<Record<string, unknown>>(() => {
        let req = supabase.from("visible_products").select("*").eq("company_id", currentCompanyId ?? "").eq("hidden", false);
        if (filter.value) req = req.eq("brand", filter.value);
        return req;
      }),
  });

  const { data: brands } = useQuery({
    queryKey: ["dashboard-search-brands", currentCompanyId],
    enabled: Boolean(currentCompanyId),
    staleTime: 60_000,
    queryFn: () => loadCompanyBrands(currentCompanyId ?? ""),
  });

  const firstName = (profile?.name ?? "").split(" ")[0];

  const go = (search: string) => {
    const params: Record<string, string> = { q: search };
    if (filter.value) params.brand = filter.value;
    navigate({ to: "/app/$slug/produtos", params: { slug }, search: params as never });
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-28 pt-6 sm:px-6 xl:pb-10 xl:pt-10">
      <h1 className="mb-3 text-2xl font-bold tracking-[-0.03em] sm:text-3xl">
        {greeting()}{firstName ? `, ${firstName}` : ""}
      </h1>
      <DashboardProductSearch
        query={query}
        products={(data ?? []) as unknown as SuggestedProduct[]}
        loading={isPending}
        onChange={setQuery}
        onClear={() => setQuery("")}
        onSelect={(s) => { setQuery(s); go(s); }}
        filter={<DashboardSearchFilter filter={filter} brands={brands ?? []} onChange={changeFilter} />}
      />
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <ProductImageCoverage companyId={currentCompanyId ?? null} selectedBrand={filter.value} revision={0} />
        <ImageUploadersPanel companyId={currentCompanyId ?? null} />
      </div>
    </div>
  );
}
