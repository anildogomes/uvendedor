import { createFileRoute, Navigate, useParams } from "@tanstack/react-router";

export const Route = createFileRoute("/app/$slug/products")({
  component: RedirectToEstoque,
});

function RedirectToEstoque() {
  const { slug } = useParams({ from: "/app/$slug/products" });
  return <Navigate to="/app/$slug/estoque" params={{ slug }} replace />;
}
