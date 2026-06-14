import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/app/$slug/quotes")({
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/app/$slug/orders", params: { slug: params.slug } });
  },
});
