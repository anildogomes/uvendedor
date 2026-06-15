import { createFileRoute, Outlet } from "@tanstack/react-router";

export const Route = createFileRoute("/app/$slug/storefront")({
  component: () => <Outlet />,
});
