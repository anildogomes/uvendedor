import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import type { SuggestedProduct } from "@/lib/product-suggestions";
import { DashboardProductSearch } from "@/components/dashboard-product-search";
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
  const { currentCompanyId, profile } = useAuth();
  const [query, setQuery] = useState("");

  const { data, isPending } = useQuery({
    queryKey: ["dashboard-search-products", currentCompanyId],
    enabled: Boolean(currentCompanyId),
    staleTime: 60_000,
    queryFn: () =>
      fetchAllRows<Record<string, unknown>>(() =>
        supabase.from("visible_products").select("*").eq("company_id", currentCompanyId ?? ""),
      ),
  });

  const firstName = (profile?.name ?? "").split(" ")[0];

  const go = (search: string) => {
    navigate({ to: "/app/$slug/produtos", params: { slug }, search: { q: search } as never });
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
      />
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <ProductImageCoverage companyId={currentCompanyId ?? null} selectedBrand={null} revision={0} />
        <ImageUploadersPanel companyId={currentCompanyId ?? null} />
      </div>
    </div>
  );
}
