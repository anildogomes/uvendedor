import { createFileRoute } from "@tanstack/react-router";
import { StorefrontCustomizePage } from "@/components/storefront-customize-section";

export const Route = createFileRoute("/app/$slug/storefront/customize")({
  head: () => ({ meta: [{ title: "Personalização da loja" }] }),
  component: CustomizeRoute,
});

function CustomizeRoute() {
  const { slug } = Route.useParams();
  return <StorefrontCustomizePage slug={slug} />;
}
