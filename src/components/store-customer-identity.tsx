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
 *
 * A identidade acompanha o estado de autenticação: ao entrar (ou sair)
 * pela própria página, o nome aparece (ou some) sem precisar recarregar.
 */
export function StoreCustomerIdentity({ companyId }: StoreCustomerIdentityProps) {
  const [nome, setNome] = useState<string | null>(null);

  useEffect(() => {
    let cancelado = false;
    const mod = supabaseModule as any;
    const supabase = mod.supabase ?? mod.default ?? null;
    if (!supabase) return;

    const carregar = async (userIdInformado?: string | null) => {
      try {
        let userId: string | undefined = userIdInformado ?? undefined;
        if (!userId) {
          const { data } = await supabase.auth.getSession();
          userId = data?.session?.user?.id ?? undefined;
        }
        if (!userId) {
          if (!cancelado) setNome(null);
          return;
        }
        const resposta = await getStoreCustomerIdentity({
          companyId,
          userId: String(userId),
        });
        if (!cancelado) setNome(resposta?.ok ? resposta.nome ?? null : null);
      } catch {
        /* Sem identidade não é possível mostrar o nome: segue sem exibir. */
      }
    };

    void carregar();

    // Reflete login/logout feitos na própria loja (modal de acesso).
    const auth = supabase.auth;
    const inscricao = auth?.onAuthStateChange?.((_evento: string, sessao: any) => {
      void carregar(sessao?.user?.id ?? null);
    });
    // Compatibilidade: o retorno pode ser { data: { subscription } } ou a
    // própria assinatura, dependendo da versão do cliente.
    const assinatura = inscricao?.data?.subscription ?? inscricao;

    return () => {
      cancelado = true;
      try {
        assinatura?.unsubscribe?.();
      } catch {
        /* Ignora falha ao cancelar a assinatura. */
      }
    };
  }, [companyId]);

  if (!nome) return null;

  return (
    <span
      className="inline-flex max-w-[160px] items-center gap-1.5 truncate text-sm font-medium text-muted-foreground sm:max-w-[220px]"
      title={nome}
      data-testid="store-customer-identity"
    >
      <Building2 className="h-4 w-4 shrink-0" aria-hidden />
      <span className="truncate">{nome}</span>
    </span>
  );
}
