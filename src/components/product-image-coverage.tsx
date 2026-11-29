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
  if (isPending) return <Skeleton className="h-28 w-full rounded-2xl" />;
  if (isError) return (
    <div role="alert" className="flex items-center justify-between gap-3 border-b border-border py-3 text-sm text-muted-foreground">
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
    <section aria-label="Imagens dos produtos" className="h-full min-w-0 rounded-2xl border border-border/60 bg-card/70 p-3 text-foreground shadow-sm backdrop-blur">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">Imagens dos produtos</h2>
        <span className="text-xs text-muted-foreground">{summary.brand} · {count.format(summary.total)} itens</span>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Image className="h-4 w-4 text-primary" /> Com imagem</p>
          <p className="mt-1 text-xl font-semibold tabular-nums">{count.format(summary.withImage)} <span className="text-sm font-normal text-muted-foreground">({percent.format(summary.withImagePercent)}%)</span></p>
        </div>
        <div>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><ImageOff className="h-4 w-4" /> Sem imagem</p>
          <p className="mt-1 text-xl font-semibold tabular-nums">{count.format(summary.missingImage)} <span className="text-sm font-normal text-muted-foreground">({percent.format(summary.missingImagePercent)}%)</span></p>
        </div>
      </div>
      <details className="mt-3">
        <summary className="cursor-pointer text-xs font-medium text-primary focus-visible:outline focus-visible:outline-ring">Por marca ({brands.length})</summary>
        <div className="mt-3 max-h-60 overflow-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="sticky top-0 bg-background text-muted-foreground"><tr>
              <th className="py-2 pr-2 font-medium">Marca</th><th className="px-2 py-2 text-right font-medium">Total</th>
              <th className="px-2 py-2 text-right font-medium">Com imagem</th><th className="py-2 pl-2 text-right font-medium">Sem imagem</th>
            </tr></thead>
            <tbody>{brands.map((row) => <tr key={row.brand} className="border-t border-border">
              <th scope="row" className="max-w-32 break-words py-2 pr-2 font-medium">{row.brand}</th>
              <td className="px-2 py-2 text-right">{count.format(row.total)}</td>
              <td className="px-2 py-2 text-right">{count.format(row.withImage)}<span className="block text-muted-foreground">{percent.format(row.withImagePercent)}%</span></td>
              <td className="py-2 pl-2 text-right">{count.format(row.missingImage)}<span className="block text-muted-foreground">{percent.format(row.missingImagePercent)}%</span></td>
            </tr>)}</tbody>
          </table>
          {!brands.length && <p className="py-3 text-sm text-muted-foreground">Nenhum produto visível.</p>}
        </div>
      </details>
    </section>
  );
}