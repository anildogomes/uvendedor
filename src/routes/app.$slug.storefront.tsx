import { createFileRoute, Navigate } from "@tanstack/react-router";
import { StorefrontHub } from "./app.$slug.storefront.index";
import { StorefrontCustomizePage } from "@/components/storefront-customize-page";

export const Route = createFileRoute("/app/$slug/storefront")({
  head: () => ({ meta: [{ title: "Loja Virtual — Uvendedor" }] }),
  component: StorefrontLayout,
});

function StorefrontLayout() {
  const { slug } = Route.useParams();
  return <StorefrontHub />;
}

export { StorefrontHub };
