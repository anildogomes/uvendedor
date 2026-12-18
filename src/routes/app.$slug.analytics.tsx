import { createFileRoute, useParams } from "@tanstack/react-router";
import { BarChart3 } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useProductsRealtime } from "@/hooks/use-products-realtime";
import { ImageUploadersPanel } from "@/components/image-uploaders-panel";
import { ProductImageCoverage } from "@/components/product-image-coverage";

export const Route = createFileRoute("/app/$slug/analytics")({
  head: () => ({
    meta: [
      { title: "Analytics — Uvendedor" },
      { name: "description", content: "Indicadores e análises do CRM." },
    ],
  }),
  component: AnalyticsPage,
});

function AnalyticsPage() {
  useParams({ from: "/app/$slug/analytics" });
  const { currentCompanyId } = useAuth();
  const productsRevision = useProductsRealtime(currentCompanyId, () => {});

  return (
    <div className="relative min-h-full overflow-hidden px-4 pb-28 pt-6 sm:px-6 sm:pt-8 md:px-8 md:pt-10">
      <div className="mx-auto w-full max-w-5xl">
        <header className="mb-7 px-1 sm:mb-9">
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">CRM</p>
          <h1 className="text-[2rem] font-bold tracking-[-0.04em] sm:text-[2.5rem]">Analytics</h1>
        </header>

        <section aria-label="Análises" className="grid grid-cols-1 gap-2 md:grid-cols-2 md:gap-3">
          <div id="quem-esta-inserindo-imagens" className="scroll-mt-24">
            <ImageUploadersPanel companyId={currentCompanyId ?? null} />
          </div>
          <div id="imagens-dos-produtos" className="scroll-mt-24">
            <ProductImageCoverage companyId={currentCompanyId ?? null} selectedBrand={null} revision={productsRevision} />
          </div>
        </section>

        <section className="mt-6 flex flex-col items-center justify-center gap-3 rounded-[2rem] border border-border bg-card/60 px-6 py-10 text-center shadow-sm">
          <span className="grid h-14 w-14 place-items-center rounded-[1.15rem] bg-primary/10 text-primary">
            <BarChart3 className="h-6 w-6" />
          </span>
          <h2 className="text-lg font-semibold tracking-tight">Em breve</h2>
          <p className="max-w-md text-sm text-muted-foreground">
            Mais indicadores e análises do seu negócio chegam aqui.
          </p>
        </section>
      </div>
    </div>
  );
}
