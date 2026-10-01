import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { FileDown, ExternalLink, Settings, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { usePermission, PERMISSIONS } from "@/hooks/use-permission";
import { generateCatalogPdf, type CatalogProduct } from "@/lib/catalog-pdf";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/app/$slug/storefront/")({
  head: () => ({ meta: [{ title: "Loja Virtual — Uvendedor" }] }),
  component: StorefrontHub,
});

export function StorefrontHub() {
  const { slug } = Route.useParams();
  const { isOwner } = useAuth();
  const { allowed: canCustomize } = usePermission(PERMISSIONS.CUSTOMIZE_STOREFRONT);
  const showCustomize = isOwner || canCustomize;
  const [storeUrl, setStoreUrl] = useState("");
  const [exportingPdf, setExportingPdf] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = `${window.location.origin}/store/${slug}`;
    setStoreUrl(url);
  }, [slug]);

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      // Busca empresa para saber nome e logo
      const { data: companyRow } = await supabase
        .from("companies")
        .select("id, name, logo_url, primary_color")
        .eq("slug", slug)
        .maybeSingle();

      if (!companyRow) {
        toast.error("Empresa não encontrada");
        return;
      }

      // Busca todos os produtos visíveis na loja
      const { data: products, error } = await supabase
        .from("products")
        .select("id, name, sku, brand, price, stock, image_url")
        .eq("company_id", companyRow.id)
        .eq("hidden", false)
        .order("name", { ascending: true });

      if (error) {
        toast.error("Erro ao buscar produtos: " + error.message);
        return;
      }

      if (!products || products.length === 0) {
        toast.error("Nenhum produto para exportar");
        return;
      }

      const catalogProducts: CatalogProduct[] = products.map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        brand: p.brand,
        price: Number(p.price),
        stock: p.stock,
        image_url: p.image_url,
      }));

      await generateCatalogPdf(catalogProducts, "grid", {
        title: "Catálogo de Produtos",
        company: {
          name: companyRow.name,
          logoUrl: companyRow.logo_url,
        },
        hidePrices: false,
      });

      toast.success(`Catálogo exportado com ${catalogProducts.length} produtos`);
    } catch (e: any) {
      console.error("[StorefrontHub] Erro ao exportar PDF:", e);
      toast.error(e?.message ?? "Falha ao exportar catálogo");
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6 sm:py-14">
      {/* Header */}
      <div className="mb-10">
        <p className="mb-1.5 text-xs font-medium uppercase tracking-widest text-muted-foreground">
          Loja Virtual
        </p>
        <h1 className="text-2.5xl font-semibold tracking-tight text-foreground">
          Sua loja, seu controle
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Acesse, exporte e personalize sua loja pública.
        </p>
      </div>

      {/* Action Cards */}
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        {/* Abrir */}
        <Link
          to="/store/$slug"
          params={{ slug }}
          target="_blank"
          className="group flex flex-col gap-4 rounded-2xl border border-border/60 bg-background p-5 transition-all hover:border-primary/30 hover:shadow-[0_4px_20px_rgba(0,0,0,0.06)] hover:-translate-y-px"
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary transition-colors group-hover:bg-primary/15">
            <ExternalLink className="h-4 w-4" />
          </div>
          <div>
            <p className="text-[15px] font-semibold text-foreground">Ver loja</p>
            <p className="mt-0.5 text-xs text-muted-foreground">Abrir em nova aba</p>
          </div>
        </Link>

        {/* PDF */}
        <button
          onClick={handleExportPdf}
          disabled={exportingPdf}
          className="group flex flex-col items-start gap-4 rounded-2xl border border-border/60 bg-background p-5 text-left transition-all hover:border-primary/30 hover:shadow-[0_4px_20px_rgba(0,0,0,0.06)] hover:-translate-y-px disabled:opacity-60"
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-secondary text-muted-foreground transition-colors group-hover:bg-secondary/80">
            {exportingPdf ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileDown className="h-4 w-4" />
            )}
          </div>
          <div>
            <p className="text-[15px] font-semibold text-foreground">PDF</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {exportingPdf ? "Gerando..." : "Exportar catálogo"}
            </p>
          </div>
        </button>

        {/* Personalizar */}
        {showCustomize && (
          <Link
            to="/app/$slug/storefront/customize"
            params={{ slug }}
            className="group flex flex-col gap-4 rounded-2xl border border-border/60 bg-background p-5 transition-all hover:border-primary/30 hover:shadow-[0_4px_20px_rgba(0,0,0,0.06)] hover:-translate-y-px"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-secondary text-muted-foreground transition-colors group-hover:bg-secondary/80">
              <Settings className="h-4 w-4" />
            </div>
            <div>
              <p className="text-[15px] font-semibold text-foreground">Personalizar</p>
              <p className="mt-0.5 text-xs text-muted-foreground">Cores, logo e layout</p>
            </div>
          </Link>
        )}
      </div>
    </div>
  );
}
