import { createFileRoute } from "@tanstack/react-router";
import { StorefrontCustomizePage } from "@/components/storefront-customize-page";

export const Route = createFileRoute("/app/$slug/storefront/")({
  head: () => ({ meta: [{ title: "Loja Virtual — Uvendedor" }] }),
  component: StorefrontIndexRoute,
});

function StorefrontIndexRoute() {
  const { slug } = Route.useParams();
  return <StorefrontCustomizePage slug={slug} />;
}
