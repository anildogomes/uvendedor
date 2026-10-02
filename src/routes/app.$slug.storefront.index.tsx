import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { FileDown, ExternalLink, Settings, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { usePermission, PERMISSIONS } from "@/hooks/use-permission";
import { generateCatalogPdf, type CatalogProduct } from "@/lib/catalog-pdf";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/app/$slug/storefront/")({
  loader: async ({ params }) => {
    const { data: companyRow } = await supabase
      .from("companies")
      .select("name, logo_url")
      .eq("slug", params.slug)
      .maybeSingle();
    return {
      companyName: companyRow?.name ?? null,
      logoUrl: companyRow?.logo_url ?? null,
    };
  },
  head: ({ loaderData }) => {
    const storeUrl = typeof window !== "undefined"
      ? `${window.location.origin}/store/${Route.useParams().slug}`
      : "";
    return {
      meta: [
        { title: "Loja Virtual — Uvendedor" },
        ...(loaderData?.logoUrl
          ? [
              { property: "og:title", content: loaderData.companyName ? `${loaderData.companyName} — Loja Virtual` : "Loja Virtual" },
              { property: "og:description", content: "Veja nosso catálogo de produtos e faça seu pedido online." },
              { property: "og:url", content: storeUrl },
              { property: "og:image", content: loaderData.logoUrl },
              { property: "og:type", content: "website" },
              { name: "twitter:card", content: "summary_large_image" },
              { name: "twitter:title", content: loaderData.companyName ? `${loaderData.companyName} — Loja Virtual` : "Loja Virtual" },
              { name: "twitter:description", content: "Veja nosso catálogo de produtos e faça seu pedido online." },
              { name: "twitter:image", content: loaderData.logoUrl },
            ]
          : []),
      ],
    };
  },
  component: StorefrontHub,
});

export function StorefrontHub() {
  const { slug } = Route.useParams();
  const loaderData = Route.useLoaderData<typeof Route>();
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
      const { data: companyRow } = await supabase
        .from("companies")
        .select("id, name, logo_url, primary_color")
        .eq("slug", slug)
        .maybeSingle();

      if (!companyRow) {
        toast.error("Empresa não encontrada");
        setExportingPdf(false);
        return;
      }

      const { data: products, error } = await supabase
        .from("products")
        .select("id, name, sku, brand, price, stock, image_url")
        .eq("company_id", companyRow.id)
        .eq("hidden", false)
        .order("name", { ascending: true });

      if (error) {
        toast.error("Erro ao buscar produtos: " + error.message);
        setExportingPdf(false);
        return;
      }

      if (!products || products.length === 0) {
        toast.error("Nenhum produto para exportar");
        setExportingPdf(false);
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
    } catch (e: unknown) {
      console.error("[StorefrontHub] Erro ao exportar PDF:", e);
      toast.error(e instanceof Error ? e.message : "Falha ao exportar catálogo");
    } finally {
      setExportingPdf(false);
    }
  };

  const copyStoreLink = async () => {
    if (!storeUrl) return;
    try {
      await navigator.clipboard.writeText(storeUrl);
      toast.success("Link copiado!");
    } catch {
      toast.error("Não foi possível copiar o link.");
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

      {/* Link para compartilhar */}
      {storeUrl && (
        <div className="rounded-2xl border border-border/60 bg-background p-5">
          <p className="mb-2 text-sm font-medium">Link da sua loja</p>
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={storeUrl}
              className="flex-1 truncate rounded-lg border border-input bg-background px-3 py-2 text-sm text-muted-foreground"
            />
            <Button size="sm" variant="outline" onClick={copyStoreLink}>
              Copiar
            </Button>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Quando alguém abre este link, a prévia mostra a logo da sua empresa.
          </p>
        </div>
      )}
    </div>
  );
}
