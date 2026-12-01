import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

function createAppQueryClient(): QueryClient {
  return new QueryClient();
}

function createAppRouter() {
  return createRouter({
    routeTree,
    context: {
      queryClient: createAppQueryClient(),
    },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
  });
}

export const getRouter = createAppRouter;
