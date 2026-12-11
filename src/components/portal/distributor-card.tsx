import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Ban, Clock3, Loader2, Lock, RefreshCw, ShoppingCart, UserPlus } from "lucide-react";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  RELATIONSHIP_STATUS_META,
  formatBRL,
  formatItemsLabel,
  type B2bRelationship,
} from "@/lib/b2b-portal";

/**
 * ETAPA 7 — Cartão de uma distribuidora em "Minhas Distribuidoras".
 *
 * Regras:
 *  - APPROVED: libera a loja (preço protegido, carrinho e operações
 *    comerciais) — a porta de entrada continua sendo a LOJA VIRTUAL
 *    existente (`/store/$slug`), sem loja paralela;
 *  - PENDING / REJECTED / BLOCKED: o preço protegido NÃO é liberado. O
 *    cartão deixa isso explícito e oferece a solicitação de acesso quando
 *    a regra do banco permite (`can_request`).
 */

interface DistributorCardProps {
  relationship: B2bRelationship;
  /** Avisa a página para recarregar a lista após uma solicitação. */
  onChanged?: () => void;
}

function initialsOf(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

export function DistributorCard({ relationship, onChanged }: DistributorCardProps) {
  const [requesting, setRequesting] = useState(false);
  const meta = RELATIONSHIP_STATUS_META[relationship.status] ?? RELATIONSHIP_STATUS_META.pending;
  const approved = relationship.status === "approved";

  const requestAccess = async () => {
    setRequesting(true);
    const { error } = await supabase.rpc("b2b_request_distributor_access", {
      p_company_id: relationship.company_id,
    });
    setRequesting(false);
    if (error) {
      toast.error(error.message || "Não foi possível enviar a solicitação.");
      return;
    }
    toast.success("Solicitação enviada! A distribuidora vai analisar.");
    onChanged?.();
  };

  return (
    <li
      className={cn(
        "flex flex-col gap-4 rounded-xl border bg-card p-4 shadow-sm transition-colors sm:p-5",
        approved ? "border-primary/25" : "border-border",
      )}
    >
      <div className="flex items-start gap-3">
        {relationship.logo_url ? (
          <img
            src={relationship.logo_url}
            alt=""
            className="h-12 w-12 shrink-0 rounded-lg border bg-white object-contain p-1"
          />
        ) : (
          <span
            className="grid h-12 w-12 shrink-0 place-items-center rounded-lg border bg-muted text-sm font-semibold text-muted-foreground"
            aria-hidden="true"
          >
            {initialsOf(relationship.name)}
          </span>
        )}

        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold leading-tight">{relationship.name}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <Badge variant="outline" className={meta.cls}>
              {meta.label}
            </Badge>
            {relationship.store_enabled ? null : (
              <Badge variant="outline" className="bg-muted text-muted-foreground border-border">
                Loja indisponível
              </Badge>
            )}
          </div>
        </div>
      </div>

      <p className="text-xs leading-relaxed text-muted-foreground">
        {approved
          ? "Acesso liberado: você vê seus preços, monta o carrinho e finaliza pedidos nesta distribuidora."
          : relationship.status === "pending"
            ? "Sua solicitação foi enviada e está aguardando a aprovação da distribuidora. Enquanto isso, os preços protegidos não são exibidos."
            : relationship.status === "rejected"
              ? `A solicitação foi recusada${relationship.decision_reason ? `: ${relationship.decision_reason}` : "."} Os preços protegidos não são exibidos.`
              : `O acesso a esta distribuidora está bloqueado${relationship.decision_reason ? `: ${relationship.decision_reason}` : "."} Fale com a distribuidora para reativar.`}
      </p>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <ShoppingCart className="h-3.5 w-3.5" aria-hidden="true" />
          {relationship.cart_item_count > 0
            ? `${formatItemsLabel(relationship.cart_item_count)} no carrinho`
            : "Carrinho vazio"}
        </span>
        <span>
          {relationship.order_count} {relationship.order_count === 1 ? "pedido" : "pedidos"}
        </span>
        {approved && relationship.cart_total > 0 ? (
          <span className="font-medium text-foreground">{formatBRL(relationship.cart_total)}</span>
        ) : null}
      </div>

      <div className="mt-auto flex flex-wrap gap-2 pt-1">
        <Button asChild size="sm" variant={approved ? "default" : "outline"}>
          <Link
            to="/store/$slug"
            params={{ slug: relationship.slug }}
            search={{ q: "", brand: "__all", stock: "all" }}
          >
            Acessar loja
          </Link>
        </Button>

        {relationship.status === "rejected" && relationship.can_request ? (
          <Button
            size="sm"
            variant="outline"
            disabled={requesting}
            onClick={() => void requestAccess()}
          >
            {requesting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <UserPlus className="h-4 w-4" aria-hidden="true" />
            )}
            Solicitar novamente
          </Button>
        ) : null}

        {relationship.status === "pending" ? (
          <span className="inline-flex items-center gap-1.5 self-center text-xs text-muted-foreground">
            <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
            Aguardando aprovação
          </span>
        ) : null}

        {relationship.status === "blocked" ? (
          <span className="inline-flex items-center gap-1.5 self-center text-xs text-muted-foreground">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            Sem preços protegidos
          </span>
        ) : null}

        {relationship.status === "rejected" && !relationship.can_request ? (
          <span className="inline-flex items-center gap-1.5 self-center text-xs text-muted-foreground">
            <Ban className="h-3.5 w-3.5" aria-hidden="true" />
            Sem preços protegidos
          </span>
        ) : null}
      </div>
    </li>
  );
}

/** Cabeçalho reutilizado pelas telas do portal. */
export function PortalPageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <header className="flex flex-col gap-3 border-b bg-card px-4 py-5 sm:px-6 sm:py-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>
          {description ? (
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">
              {description}
            </p>
          ) : null}
        </div>
        {action}
      </div>
    </header>
  );
}

/** Botão de recarregar usado no topo das listas do portal. */
export function PortalRefreshButton({ onClick, busy }: { onClick: () => void; busy?: boolean }) {
  return (
    <Button variant="outline" size="sm" className="gap-2" onClick={onClick} disabled={busy}>
      <RefreshCw className={cn("h-4 w-4", busy && "animate-spin")} aria-hidden="true" />
      Atualizar
    </Button>
  );
}
