import { useCallback, useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AlertTriangle, Store } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DistributorCard,
  PortalPageHeader,
  PortalRefreshButton,
} from "@/components/portal/distributor-card";
import { groupByStatus, type B2bRelationship, type B2bRelationshipStatus } from "@/lib/b2b-portal";

/**
 * ETAPA 7 — MINHAS DISTRIBUIDORAS
 *
 * Um cartão por distribuidora, separados visualmente por situação do
 * relacionamento: aprovadas, pendentes, rejeitadas e bloqueadas.
 *
 * Distribuidoras pendentes ou bloqueadas NÃO liberam preço protegido —
 * o acesso à loja continua pela loja virtual existente, que aplica essa
 * regra no banco (`b2b_can_view_protected_price`).
 */

export const Route = createFileRoute("/portal/distribuidoras")({
  head: () => ({
    meta: [
      { title: "Minhas Distribuidoras — Portal do Lojista" },
      {
        name: "description",
        content: "Todas as distribuidoras às quais você tem acesso, por situação.",
      },
    ],
  }),
  component: MyDistributorsPage,
});

const SECTIONS: Array<{ status: B2bRelationshipStatus; title: string; description: string }> = [
  {
    status: "approved",
    title: "Aprovadas",
    description: "Acesso liberado: preços, carrinho e operações comerciais disponíveis.",
  },
  {
    status: "pending",
    title: "Pendentes",
    description: "Solicitação enviada, aguardando a decisão da distribuidora.",
  },
  {
    status: "rejected",
    title: "Rejeitadas",
    description: "Solicitação recusada. É possível solicitar novamente quando liberado.",
  },
  {
    status: "blocked",
    title: "Bloqueadas",
    description: "Acesso bloqueado nesta distribuidora.",
  },
];

function MyDistributorsPage() {
  const [relationships, setRelationships] = useState<B2bRelationship[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: err } = await supabase.rpc("b2b_my_relationships");
    setLoading(false);
    if (err) {
      setError(err.message || "Não foi possível carregar suas distribuidoras.");
      setRelationships([]);
      return;
    }
    setRelationships((data ?? []) as unknown as B2bRelationship[]);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const groups = useMemo(() => groupByStatus(relationships), [relationships]);

  return (
    <div>
      <PortalPageHeader
        title="Minhas Distribuidoras"
        description="Acompanhe o status de cada relacionamento comercial. Só as distribuidoras aprovadas liberam preços protegidos e carrinho."
        action={<PortalRefreshButton onClick={() => void load()} busy={loading} />}
      />

      <div className="mx-auto w-full max-w-6xl space-y-8 px-4 py-5 sm:px-6 sm:py-8">
        {error && (
          <div className="flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="flex-1">
              <p className="font-medium">Não foi possível carregar suas distribuidoras.</p>
              <p className="mt-1 text-destructive/90">{error}</p>
            </div>
            <Button variant="outline" size="sm" onClick={() => void load()}>
              Tentar novamente
            </Button>
          </div>
        )}

        {loading ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-56 w-full" />
            ))}
          </div>
        ) : relationships.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-16 text-center">
            <Store className="mb-3 h-10 w-10 text-muted-foreground" aria-hidden="true" />
            <p className="font-medium">Você ainda não tem distribuidoras</p>
            <p className="mt-1 max-w-md text-sm text-muted-foreground">
              Solicite acesso em uma loja virtual. A solicitação é analisada pela distribuidora e,
              uma vez aprovada, os preços protegidos aparecem automaticamente.
            </p>
          </div>
        ) : (
          SECTIONS.map((section) => {
            const items = groups[section.status];
            if (items.length === 0) return null;
            return (
              <section key={section.status} aria-label={section.title} className="space-y-3">
                <div>
                  <h2 className="text-base font-semibold">
                    {section.title}{" "}
                    <span className="text-sm font-normal text-muted-foreground">
                      ({items.length})
                    </span>
                  </h2>
                  <p className="text-xs text-muted-foreground">{section.description}</p>
                </div>
                <ul className="grid gap-3 sm:grid-cols-2">
                  {items.map((relationship) => (
                    <DistributorCard
                      key={relationship.company_id}
                      relationship={relationship}
                      onChanged={() => void load()}
                    />
                  ))}
                </ul>
              </section>
            );
          })
        )}
      </div>
    </div>
  );
}
