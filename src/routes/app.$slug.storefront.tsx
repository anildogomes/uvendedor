import { createFileRoute, Outlet } from "@tanstack/react-router";

export const Route = createFileRoute("/app/$slug/storefront")({
  head: () => ({ meta: [{ title: "Loja Virtual — Uvendedor" }] }),
  component: StorefrontLayout,
});

function StorefrontLayout() {
  return <Outlet />;
}

function Outlet() {
  return <ChildOutlet />;
}

function ChildOutlet() {
  const { default: DefaultChild } = require("./app.$slug.storefront.index");
  return <DefaultChild />;
}
