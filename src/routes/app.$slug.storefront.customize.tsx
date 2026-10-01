import { createFileRoute } from "@tanstack/react-router";
import { StorefrontCustomizePage } from "@/components/storefront-customize-page";

export const Route = createFileRoute("/app/$slug/storefront/customize")({
  head: () => ({ meta: [{ title: "Personalizar Loja — Uvendedor" }] }),
  component: StorefrontCustomizeRoute,
});

function StorefrontCustomizeRoute() {
  const { slug } = Route.useParams();
  return <StorefrontCustomizePage slug={slug} />;
}
