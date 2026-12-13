import { useCallback, useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  Ban,
  CheckCircle2,
  Clock3,
  LayoutDashboard,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  UserPlus,
} from "lucide-react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * ETAPA 4 — Painel de acesso do lojista na loja virtual.
 *
 * Regras implementadas aqui (o resto é validado no banco):
 *  - visitante: opção de ENTRAR e de CRIAR CONTA, sempre voltando para a
 *    loja que originou o acesso (`?redirect=/store/<slug>`);
 *  - logado sem vínculo: "Solicitar acesso" (uma única solicitação por
 *    distribuidora — nunca duplica);
 *  - `pending`: aguardando aprovação da distribuidora;
 *  - `approved`: acesso liberado (os preços protegidos passam a aparecer);
 *  - `rejected`: solicitação rejeitada (com o motivo) — pode tentar de novo;
 *  - `blocked`: acesso bloqueado nesta distribuidora (só a distribuidora
 *    reativa).
 */
export type StoreAccessStatus = "none" | "pending" | "approved" | "rejected" | "blocked";

interface AccessState {
  status: StoreAccessStatus;
  decision_reason: string | null;
  previous_reason: string | null;
  requested_at: string | null;
  decided_at: string | null;
  attempts: number;
  can_request: boolean;
  company_accepts_requests: boolean;
}

interface Props {
  companyId: string;
  companyName: string;
  storeSlug: string;
  /** Avisa a loja quando o acesso muda (para recarregar os preços protegidos). */
  onAccessChange?: (status: StoreAccessStatus) => void;
  /**
   * Avisa a loja se o catálogo da distribuidora pode ser exibido.
   * `true` para membros da distribuidora e lojistas com vínculo aprovado;
   * `false` para visitantes e lojistas sem aprovação.
   */
  onAccessGrantedChange?: (granted: boolean) => void;
  /**
   * Loja PRIVADA (tipo "private"): o catálogo é liberado para qualquer
   * lojista cadastrado (com conta na plataforma), sem depender da
   * aprovação da distribuidora.
   */
  privateStore?: boolean;
  /**
   * Modo "apenas com autorização" (`approval`): continua exigindo o
   * vínculo aprovado, mesmo em loja privada.
   */
  restricted?: boolean;
}

function fmtDateTime(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export function StoreAccessPanel({ companyId, companyName, storeSlug, onAccessChange, onAccessGrantedChange, privateStore = false, restricted = false }: Props) {
  const [session, setSession] = useState<Session | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [state, setState] = useState<AccessState | null>(null);
  const [isStaff, setIsStaff] = useState(false);
  const [loading, setLoading] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadState = useCallback(
    async (active: Session | null) => {
      if (!active) {
        setState(null);
        setIsStaff(false);
        onAccessGrantedChange?.(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        // Quem pertence à distribuidora não é lojista: nada a solicitar aqui.
        const { data: isMember } = await supabase.rpc("b2b_is_distributor_member", {
          p_company_id: companyId,
        });
        if (isMember === true) {
          setIsStaff(true);
          setState(null);
          // Membro da distribuidora: vê o catálogo da própria loja.
          onAccessGrantedChange?.(true);
          return;
        }
        setIsStaff(false);

        // Cadastro global do lojista — criado UMA ÚNICA VEZ (idempotente
        // por `customer_profiles.user_id`) e vinculado ao usuário logado.
        const { error: profileError } = await supabase.rpc("b2b_ensure_customer_profile");
        if (profileError) {
          setError("Não foi possível concluir seu cadastro agora. Tente novamente em instantes.");
          return;
        }

        const { data, error: stateError } = await supabase.rpc("b2b_customer_access_state", {
          p_company_id: companyId,
        });
        if (stateError) {
          setError("Não foi possível consultar seu acesso agora. Tente novamente em instantes.");
          return;
        }
        const row = (data ?? [])[0] as AccessState | undefined;
        if (!row) return;
        const next: AccessState = {
          status: (row.status as StoreAccessStatus) ?? "none",
          decision_reason: row.decision_reason ?? null,
          previous_reason: row.previous_reason ?? null,
          requested_at: row.requested_at ?? null,
          decided_at: row.decided_at ?? null,
          attempts: Number(row.attempts ?? 0),
          can_request: Boolean(row.can_request),
          company_accepts_requests: Boolean(row.company_accepts_requests),
        };
        setState(next);
        onAccessChange?.(next.status);
        // Loja privada: o lojista cadastrado (perfil criado acima) já tem
        // acesso ao catálogo — a aprovação da distribuidora não é exigida.
        // No modo "approval", o vínculo aprovado continua obrigatório.
        const privateGranted =
          privateStore && !restricted && next.status !== "blocked" && next.status !== "rejected";
        onAccessGrantedChange?.(next.status === "approved" || privateGranted);
      } finally {
        setLoading(false);
      }
    },
    [companyId, onAccessChange, onAccessGrantedChange, privateStore, restricted],
  );

  useEffect(() => {
    let alive = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (!alive) return;
      setSession(data.session ?? null);
      setCheckingSession(false);
      void loadState(data.session ?? null);
    });
    const { data: subscription } = supabase.auth.onAuthStateChange((event, next) => {
      if (!["SIGNED_IN", "SIGNED_OUT", "USER_UPDATED"].includes(event)) return;
      setSession(next ?? null);
      void loadState(next ?? null);
    });
    return () => {
      alive = false;
      subscription.subscription.unsubscribe();
    };
  }, [loadState]);

  const requestAccess = async () => {
    setRequesting(true);
    const { error: requestError } = await supabase.rpc("b2b_request_distributor_access", {
      p_company_id: companyId,
    });
    setRequesting(false);
    if (requestError) {
      toast.error(requestError.message);
      return;
    }
    toast.success("Solicitação enviada! Aguardando a aprovação da distribuidora.");
    await loadState(session);
  };

  if (checkingSession || isStaff) return null;

  const redirect = `/store/${storeSlug}`;

  if (!session) {
    return (
      <section
        aria-label="Acesso do lojista"
        className="mb-6 rounded-xl border bg-card p-4 shadow-sm sm:p-5"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold">
                {privateStore ? "Entre para ver os preços" : "Entre para comprar com seus preços"}
              </h2>
              <p className="text-xs text-muted-foreground">
                {privateStore
                  ? `Esta é uma loja privada: entre (ou crie sua conta) para ver os preços dos produtos de ${companyName}.`
                  : `Faça login ou crie sua conta para solicitar acesso a ${companyName} e ver as condições de compra da sua loja.`}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button asChild variant="outline" size="sm">
              <Link to="/login" search={{ redirect }}>Entrar</Link>
            </Button>
            <Button asChild size="sm">
              <Link to="/login" search={{ redirect, mode: "signup" }}>Criar conta</Link>
            </Button>
          </div>
        </div>
      </section>
    );
  }

  const status = state?.status ?? "none";
  const requestedAt = fmtDateTime(state?.requested_at ?? null);
  const decidedAt = fmtDateTime(state?.decided_at ?? null);

  return (
    <section aria-label="Acesso do lojista" className="mb-6 rounded-xl border bg-card p-4 shadow-sm sm:p-5">
      {error && <p className="mb-3 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-sm text-destructive">{error}</p>}

      {/* ETAPA 7 — atalho para o portal do lojista (não duplica a loja). */}
      <div className="mb-3 flex justify-end">
        <Button asChild size="sm" variant="outline">
          <Link to="/portal">
            <LayoutDashboard className="h-4 w-4" /> Meu portal
          </Link>
        </Button>
      </div>

      {loading && !state ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Verificando seu acesso…
        </p>
      ) : status === "approved" || (privateStore && !restricted && status !== "blocked" && status !== "rejected") ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-emerald-700/10 text-emerald-700">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold">Acesso liberado!</h2>
              <p className="text-xs text-muted-foreground">
                {status === "approved"
                  ? `Você já tem acesso a ${companyName}${decidedAt ? ` — aprovado em ${decidedAt}.` : "."} Seus preços e condições estão liberados abaixo.`
                  : `Esta é uma loja privada: seu cadastro já garante o acesso aos preços de ${companyName}.`}
              </p>
            </div>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => void loadState(session)}>
            <RefreshCw className="h-4 w-4" /> Atualizar
          </Button>
        </div>
      ) : status === "pending" ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-amber-500/10 text-amber-600">
              <Clock3 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold">Solicitação enviada — aguardando aprovação</h2>
              <p className="text-xs text-muted-foreground">
                {companyName} vai analisar o seu pedido
                {requestedAt ? ` (enviado em ${requestedAt})` : ""}. Assim que for aprovado, os
                preços e as condições aparecem aqui — sem novo cadastro.
              </p>
            </div>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => void loadState(session)}>
            <RefreshCw className="h-4 w-4" /> Verificar
          </Button>
        </div>
      ) : status === "rejected" ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-destructive/10 text-destructive">
              <Ban className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold">Solicitação rejeitada</h2>
              <p className="text-xs text-muted-foreground">
                {companyName} não aprovou o seu pedido
                {decidedAt ? ` (${decidedAt})` : ""}.
                {state?.decision_reason ? ` Motivo: ${state.decision_reason}.` : ""}
              </p>
              {state?.previous_reason && state.previous_reason !== state.decision_reason ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  Motivo da decisão anterior: {state.previous_reason}.
                </p>
              ) : null}
            </div>
          </div>
          {state?.can_request ? (
            <Button type="button" size="sm" disabled={requesting} onClick={() => void requestAccess()}>
              {requesting ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
              Solicitar novamente
            </Button>
          ) : null}
        </div>
      ) : status === "blocked" ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-destructive/10 text-destructive">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold">Acesso bloqueado</h2>
              <p className="text-xs text-muted-foreground">
                Seu acesso a {companyName} está bloqueado
                {decidedAt ? ` (${decidedAt})` : ""}.
                {state?.decision_reason ? ` Motivo: ${state.decision_reason}.` : ""} Fale com a
                distribuidora para reativar o acesso.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
              <UserPlus className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold">Solicite acesso a {companyName}</h2>
              <p className="text-xs text-muted-foreground">
                {state?.company_accepts_requests === false
                  ? "Esta loja não está disponível para novas solicitações."
                  : "Você precisa de um cadastro nesta loja para ver os preços e comprar. O pedido é analisado pela distribuidora — a liberação é sempre manual."}
              </p>
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            disabled={requesting || state?.can_request === false}
            onClick={() => void requestAccess()}
          >
            {requesting ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
            Solicitar acesso
          </Button>
        </div>
      )}
    </section>
  );
}

export const storeAccessPanelClass = cn("mb-6");
