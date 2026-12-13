/**
 * Badge com o número de solicitações de acesso pendentes.
 *
 * A contagem vem do BANCO, sobre a FILA UNIFICADA de pedidos (vínculos por
 * usuário + pedidos por CNPJ, sem repetir o mesmo pedido): a RPC
 * `loja_contar_solicitacoes_pendentes` só devolve números da PRÓPRIA
 * distribuidora do gestor. O componente atualiza a contagem periodicamente
 * (sem realtime pesado) para que o gestor perceba a chegada de um novo
 * pedido.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { countPendingSolicitacoesUnificadas } from "@/lib/store-access-unified";

/** Intervalo de atualização da contagem de pendentes (ms). */
const REFRESH_INTERVAL = 60_000;

export function StoreAccessPendingBadge({ companyId }: { companyId?: string | null }) {
  const { currentCompanyId } = useAuth();
  const target = companyId ?? currentCompanyId;
  const [count, setCount] = useState(0);
  const [ready, setReady] = useState(false);
  const firstLoadRef = useRef(true);
  const countRef = useRef(0);

  const load = useCallback(async () => {
    if (!target) {
      setCount(0);
      setReady(true);
      return;
    }
    const total = await countPendingSolicitacoesUnificadas(supabase, target);
    // Notificação simples (sem realtime): avisa quando chega uma nova
    // solicitação enquanto o gestor está no painel.
    if (!firstLoadRef.current && total > countRef.current) {
      toast.info("Nova solicitação de acesso recebida", {
        description: "Há um novo pedido aguardando análise na sua loja virtual.",
      });
    }
    countRef.current = total;
    setCount(total);
    setReady(true);
    firstLoadRef.current = false;
  }, [target]);

  useEffect(() => {
    void load();
    if (!target) return;
    const timer = window.setInterval(() => void load(), REFRESH_INTERVAL);
    return () => window.clearInterval(timer);
  }, [load, target]);

  if (!ready || count <= 0) return null;

  return (
    <Badge variant="destructive" className="ml-auto shrink-0 rounded-full px-2 py-0.5 text-[11px]">
      {count}
      <span className="sr-only"> solicitações pendentes</span>
    </Badge>
  );
}
