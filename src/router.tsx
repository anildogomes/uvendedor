import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

function createAppQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // Dados de negócio mudam pouco entre navegações: evita refetch
        // imediato ao voltar para uma tela já visitada.
        // Listas de produtos e categorias mudam pouco: 5 minutos de cache
        // evitam refazer a mesma consulta ao trocar de aba ou de tela.
        staleTime: 5 * 60_000,
        gcTime: 15 * 60_000,
        retry: 1,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        structuralSharing: true,
      },
      mutations: {
        retry: 0,
      },
    },
  });
}

function createAppRouter() {
  return createRouter({
    routeTree,
    context: {
      queryClient: createAppQueryClient(),
    },
    scrollRestoration: true,
    // Pré-carrega a rota e o chunk JS quando o usuário demonstra intenção
    // (hover/foco no link), deixando a navegação quase instantânea.
    defaultPreload: "intent",
    defaultPreloadDelay: 80,
    defaultPreloadStaleTime: 5 * 60_000,
  });
}

export const getRouter = createAppRouter;
