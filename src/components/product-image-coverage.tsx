import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Image, ImageOff, RefreshCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import { imageCoverageByBrand, summarizeImageCoverage, type ImageCoverageProduct } from "@/lib/product-image-coverage";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export interface ProductImageCoverageProps {
  companyId: string | null;
  selectedBrand: string | null;
  revision: number;
}

const count = new Intl.NumberFormat("pt-BR");
const percent = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const CARD = "rounded-[24px] border border-white/80 bg-white/66 p-4 shadow-[0_18px_50px_rgba(0,0,0,0.08)] backdrop-blur-2xl backdrop-saturate-150";

export function ProductImageCoverage({ companyId, selectedBrand, revision }: ProductImageCoverageProps) {
  const queryClient = useQueryClient();
  const queryKey = ["product-image-coverage", companyId];
  const { data, isPending, isError, refetch, isFetching } = useQuery({
    queryKey,
    enabled: Boolean(companyId),
    staleTime: 30_000,
    queryFn: () => fetchAllRows<ImageCoverageProduct>(() => supabase
      .from("visible_products")
      .select("id, brand, image_url")
      .eq("company_id", companyId ?? "")),
  });
  useEffect(() => {
    if (revision > 0) void queryClient.invalidateQueries({ queryKey: ["product-image-coverage", companyId] });
  }, [revision, companyId, queryClient]);

  if (!companyId) return null;
  if (isPending) return <Skeleton className="h-40 w-full rounded-[24px]" />;
  if (isError) return (
    <div role="alert" className={`${CARD} flex items-center justify-between gap-3 text-sm text-muted-foreground`}>
      Não foi possível carregar os totais de imagens.
      <Button variant="ghost" size="sm" onClick={() => void refetch()} disabled={isFetching}>
        <RefreshCw className="mr-2 h-4 w-4" /> Tentar novamente
      </Button>
    </div>
  );
  const products = data ?? [];
  const summary = summarizeImageCoverage(selectedBrand ? products.filter((p) => p.brand === selectedBrand) : products, selectedBrand ?? undefined);
  const brands = imageCoverageByBrand(products);

  return (
    <section aria-label="Imagens dos produtos" className={`w-full text-foreground ${CARD}`}>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[17px] font-semibold tracking-[-0.025em]">Imagens dos produtos</h2>
        <span className="rounded-full bg-black/[0.06] px-2.5 py-1 text-xs font-medium text-muted-foreground">
          {summary.brand} · {count.format(summary.total)} itens
        </span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-[18px] bg-[#30d158]/12 p-3.5">
          <p className="flex items-center gap-1.5 text-xs font-medium text-[#16803b]"><Image className="h-4 w-4" /> Com imagem</p>
          <p className="mt-1.5 text-2xl font-bold tabular-nums tracking-[-0.03em]">{count.format(summary.withImage)}</p>
          <p className="text-xs text-[#16803b]">{percent.format(summary.withImagePercent)}%</p>
        </div>
        <div className="rounded-[18px] bg-[#ff9f0a]/12 p-3.5">
          <p className="flex items-center gap-1.5 text-xs font-medium text-[#b25f00]"><ImageOff className="h-4 w-4" /> Sem imagem</p>
          <p className="mt-1.5 text-2xl font-bold tabular-nums tracking-[-0.03em]">{count.format(summary.missingImage)}</p>
          <p className="text-xs text-[#b25f00]">{percent.format(summary.missingImagePercent)}%</p>
        </div>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-black/[0.06]" role="progressbar" aria-valuenow={Math.round(summary.withImagePercent)} aria-valuemin={0} aria-valuemax={100} aria-label="Cobertura de imagens">
        <div className="h-full rounded-full bg-[#30d158] transition-all" style={{ width: `${summary.withImagePercent}%` }} />
      </div>
      <details className="group mt-4">
        <summary className="cursor-pointer text-sm font-semibold text-[#0a84ff] focus-visible:outline focus-visible:outline-ring">Por marca ({brands.length})</summary>
        <ul className="mt-3 max-h-64 overflow-auto rounded-[18px] bg-white/60">
          {brands.map((row, i) => (
            <li key={row.brand} className={`px-3 py-2.5 ${i > 0 ? "border-t border-black/[0.055]" : ""}`}>
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 break-words text-sm font-semibold">{row.brand}</span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                  {count.format(row.withImage)} / {count.format(row.total)} · {percent.format(row.withImagePercent)}%
                </span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-black/[0.06]">
                <div className="h-full rounded-full bg-[#30d158]" style={{ width: `${row.withImagePercent}%` }} />
              </div>
            </li>
          ))}
        </ul>
        {!brands.length && <p className="py-3 text-sm text-muted-foreground">Nenhum produto visível.</p>}
      </details>
    </section>
  );
}
