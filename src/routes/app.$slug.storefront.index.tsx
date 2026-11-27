import { createFileRoute } from "@tanstack/react-router";
import { StorefrontCustomizePage } from "@/components/storefront-customize-page";

export const Route = createFileRoute("/app/$slug/storefront/")({
  head: () => ({ meta: [
    { title: "Personalizar loja — uVendedor" },
    { name: "description", content: "Personalize a aparência, o catálogo e as configurações da sua loja virtual no uVendedor." },
    { property: "og:title", content: "Personalizar loja — uVendedor" },
    { property: "og:description", content: "Personalize a aparência, o catálogo e as configurações da sua loja virtual no uVendedor." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: StorefrontIndexRoute,
});

function StorefrontIndexRoute() {
  const { slug } = Route.useParams();
  return <StorefrontCustomizePage slug={slug} />;
}
