import { createFileRoute, Navigate, useParams } from "@tanstack/react-router";

export const Route = createFileRoute("/app/$slug/demands")({
  component: RedirectToDemandas,
});

function RedirectToDemandas() {
  const { slug } = useParams({ from: "/app/$slug/demands" });
  return <Navigate to="/app/$slug/estoque/demandas" params={{ slug }} replace />;
}
