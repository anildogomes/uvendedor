import { createFileRoute, notFound } from "@tanstack/react-router";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { ProductCard } from "@/components/product-card";
import { storeCart } from "@/lib/cart-storage";

export const Route = createFileRoute("/store/$slug")({
  loader: async ({ params }) => {
    const { data: company } = await supabase
      .from("companies")
      .select("id, name, slug, logo_url, whatsapp_number")
      .eq("slug", params.slug)
      .maybeSingle();
    if (!company) throw notFound();
    const { data: products } = await supabase
      .from("products")
      .select("id, name, brand, category, description, price, stock, image_url, sku")
      .eq("company_id", company.id)
      .order("name");
    return { company, products: products ?? [] };
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: loaderData ? `${loaderData.company.name} — Loja` : "Loja" },
      { name: "description", content: loaderData ? `Catálogo público de ${loaderData.company.name}.` : "" },
      { property: "og:title", content: loaderData?.company.name ?? "Loja" },
      ...(loaderData?.company.logo_url ? [{ property: "og:image", content: loaderData.company.logo_url }] : []),
    ],
  }),
  errorComponent: ({ error }) => (
    <div className="flex min-h-screen items-center justify-center text-muted-foreground">{error.message}</div>
  ),
  notFoundComponent: () => (
    <div className="flex min-h-screen items-center justify-center text-muted-foreground">Loja não encontrada.</div>
  ),
  component: StorePage,
});

function StorePage() {
  const { company, products } = Route.useLoaderData();

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
          <div className="flex items-center gap-3">
            {company.logo_url && <img src={company.logo_url} alt={company.name} className="h-10 w-10 rounded object-cover" />}
            <h1 className="text-2xl font-bold">{company.name}</h1>
          </div>
          {company.whatsapp_number && (
            <a
              href={`https://wa.me/${company.whatsapp_number.replace(/\D/g, "")}`}
              target="_blank"
              rel="noreferrer"
              className="text-sm text-primary hover:underline"
            >
              Falar no WhatsApp
            </a>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-10">
        <h2 className="text-xl font-semibold">Catálogo</h2>
        <div className="mt-6 grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2 sm:gap-3">
          {products.map((p: any) => (
            <ProductCard
              key={p.id}
              product={p}
              mode="cart"
              showStock={false}
              onAdd={(qty) => {
                storeCart.add(company.slug, {
                  product_id: p.id, name: p.name, sku: p.sku, price: Number(p.price), image_url: p.image_url, qty,
                });
                toast.success(`${qty}x ${p.name} adicionado ao carrinho`);
              }}
              onNotify={async (qty, contact) => {
                const { error } = await supabase.from("product_demands").insert({
                  company_id: company.id,
                  product_id: p.id,
                  product_name: p.name,
                  requested_qty: qty,
                  source: "store",
                  requester_contact: contact ?? null,
                });
                if (error) toast.error(error.message);
                else toast.success("Avisaremos quando chegar!");
              }}
            />
          ))}
          {products.length === 0 && (
            <p className="col-span-full py-12 text-center text-muted-foreground">
              Esta loja ainda não tem produtos publicados.
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
