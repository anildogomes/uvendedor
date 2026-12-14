import { useEffect, useState } from "react";
import * as supabaseModule from "@/integrations/supabase/client";
import { getStoreCustomerIdentity } from "@/lib/store-customer-identity.functions";
import { Building2 } from "lucide-react";

type StoreCustomerIdentityProps = {
  /** Distribuidora dona da loja virtual privada. */
  companyId: string;
};

/**
 * Cabeçalho da loja virtual privada: mostra o NOME/RAZÃO SOCIAL do
 * cliente logado ao lado do botão do carrinho.
 *
 * O nome é buscado no servidor, dentro do escopo da distribuidora da
 * loja (nunca de outra empresa). Quando não há sessão ou não há
 * vínculo, nada é exibido — o cabeçalho permanece como antes.
 */
export function StoreCustomerIdentity({ companyId }: StoreCustomerIdentityProps) {
  const [nome, setNome] = useState<string | null>(null);

  useEffect(() => {
    let cancelado = false;
    const mod = supabaseModule as any;
    const supabase = mod.supabase ?? mod.default ?? null;
    if (!supabase) return;

    const carregar = async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const userId = data?.session?.user?.id;
        if (!userId || cancelado) return;
        const resposta = await getStoreCustomerIdentity({
          companyId,
          userId: String(userId),
        });
        if (!cancelado && resposta?.ok) setNome(resposta.nome ?? null);
      } catch {
        /* Sem identidade não é possível mostrar o nome: segue sem exibir. */
      }
    };

    void carregar();
    return () => {
      cancelado = true;
    };
  }, [companyId]);

  if (!nome) return null;

  return (
    <span
      className="hidden max-w-[220px] items-center gap-1.5 truncate text-sm font-medium text-muted-foreground md:inline-flex"
      title={nome}
      data-testid="store-customer-identity"
    >
      <Building2 className="h-4 w-4 shrink-0" aria-hidden />
      <span className="truncate">{nome}</span>
    </span>
  );
}
