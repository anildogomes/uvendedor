import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Image, ImageOff, RefreshCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

import { mergeImageCoverageCounts, type ImageCoverageCount } from "@/lib/product-image-coverage";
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
    refetchInterval: 10_000,
    refetchIntervalInBackground: false,
    queryFn: async (): Promise<ImageCoverageCount[]> => {
      if (!companyId) return [];
      const { data, error } = await supabase.rpc("company_image_coverage", { _company: companyId });
      if (error) throw error;
      return (data ?? []) as unknown as ImageCoverageCount[];
    },
  });

  useEffect(() => {
    if (revision <= 0) return;
    const timer = setTimeout(() => void queryClient.invalidateQueries({ queryKey: ["product-image-coverage", companyId] }), 1000);
    return () => clearTimeout(timer);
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

  const counts = data ?? [];
  const summary = mergeImageCoverageCounts(selectedBrand ? counts.filter((row) => row.brand === selectedBrand) : counts, selectedBrand ?? "Todas as marcas");
  const groups = new Map<string, ImageCoverageCount[]>();
  for (const row of counts) {
    const brand = row.brand?.trim() || "Sem marca";
    groups.set(brand, [...(groups.get(brand) ?? []), row]);
  }
  const brands = Array.from(groups, ([brand, rows]) => mergeImageCoverageCounts(rows, brand))
    .sort((a, b) => a.brand.localeCompare(b.brand, "pt-BR"));

  return (
    <section aria-label="Imagens dos produtos" className="h-full min-w-0 rounded-2xl border border-border/60 bg-card/70 p-3 text-foreground shadow-sm backdrop-blur">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">Imagens dos produtos</h2>
        <span className="text-xs text-muted-foreground">{summary.brand} · {count.format(summary.total)} itens</span>
      </div>

      <div className="grid grid-cols-2 gap-1.5 sm:gap-2">
        <div className="min-w-0">
          <p className="flex min-w-0 items-center gap-1 whitespace-nowrap text-[9px] text-muted-foreground sm:text-xs">
            <Image className="h-3 w-3 shrink-0 text-primary sm:h-3.5 sm:w-3.5" />
            <span className="truncate">Com imagem</span>
          </p>
          <p className="mt-1 flex min-w-0 items-baseline whitespace-nowrap text-sm font-semibold tabular-nums sm:text-xl">
            <span className="truncate">{count.format(summary.withImage)}</span>
            <span className="ml-0.5 truncate text-[9px] font-normal text-muted-foreground sm:ml-1 sm:text-sm">({percent.format(summary.withImagePercent)}%)</span>
          </p>
        </div>

        <div className="min-w-0">
          <p className="flex min-w-0 items-center gap-1 whitespace-nowrap text-[9px] text-muted-foreground sm:text-xs">
            <ImageOff className="h-3 w-3 shrink-0 text-primary sm:h-3.5 sm:w-3.5" />
            <span className="truncate">Sem imagem</span>
          </p>
          <p className="mt-1 flex min-w-0 items-baseline whitespace-nowrap text-sm font-semibold tabular-nums sm:text-xl">
            <span className="truncate">{count.format(summary.missingImage)}</span>
            <span className="ml-0.5 truncate text-[9px] font-normal text-muted-foreground sm:ml-1 sm:text-sm">({percent.format(summary.missingImagePercent)}%)</span>
          </p>
        </div>
      </div>

      <details className="mt-3">
        <summary className="cursor-pointer text-xs font-medium text-primary focus-visible:outline focus-visible:outline-ring">Por marca ({brands.length})</summary>
        <div className="mt-3 max-h-60 overflow-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="sticky top-0 bg-background text-muted-foreground"><tr>
              <th className="py-2 pr-2 font-medium">Marca</th><th className="px-2 py-2 text-right font-medium">Total</th><th className="px-2 py-2 text-right font-medium">Com imagem</th><th className="py-2 pl-2 text-right font-medium">Sem imagem</th>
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
