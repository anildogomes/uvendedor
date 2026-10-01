import { createFileRoute, useMatchRoute } from "@tanstack/react-router";
import { StorefrontHub } from "./app.$slug.storefront.index";
import { StorefrontCustomizePage } from "@/components/storefront-customize-page";

export const Route = createFileRoute("/app/$slug/storefront")({
  head: () => ({ meta: [{ title: "Loja Virtual — Uvendedor" }] }),
  component: StorefrontLayout,
});

function StorefrontLayout() {
  const { slug } = Route.useParams();
  const matchCustomize = useMatchRoute({ to: "/app/$slug/storefront/customize" });
  const isCustomize = matchCustomize({ slug });

  if (isCustomize) {
    return <StorefrontCustomizePage slug={slug} />;
  }

  return <StorefrontHub />;
}

// Also export StorefrontHub for the /app/$slug/storefront/ index route
export { StorefrontHub };
