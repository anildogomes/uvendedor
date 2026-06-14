import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/app/$slug/quotes/new")({
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/app/$slug/orders/new", params: { slug: params.slug } });
  },
});
