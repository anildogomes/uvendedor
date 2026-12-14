import { useEffect, useState } from "react";
import * as supabaseModule from "@/integrations/supabase/client";
import { getStoreCustomerIdentity } from "@/lib/store-customer-identity.functions";
import { Building2, ChevronDown, LogOut } from "lucide-react";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type StoreCustomerIdentityProps = {
  /** Distribuidora dona da loja virtual privada. */
  companyId: string;
};

function getSupabase() {
  const mod = supabaseModule as any;
  return mod.supabase ?? mod.default ?? null;
}

/**
 * Cabeçalho da loja virtual privada: mostra o NOME/RAZÃO SOCIAL do
 * cliente logado ao lado do botão do carrinho.
 *
 * Clicando no nome abre o menu com a opção de DESLOGAR (sair da conta).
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
  const [saindo, setSaindo] = useState(false);

  useEffect(() => {
    let cancelado = false;
    const supabase = getSupabase();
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

  const sair = async () => {
    if (saindo) return;
    setSaindo(true);
    try {
      const supabase = getSupabase();
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      setNome(null);
      toast.success("Você saiu da sua conta.");
    } catch (e: any) {
      console.error("[store] erro ao sair:", e);
      toast.error("Não foi possível sair agora. Tente novamente.");
    } finally {
      setSaindo(false);
    }
  };

  if (!nome) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="inline-flex h-9 max-w-[160px] shrink-0 items-center gap-1.5 rounded-full border border-current/30 bg-transparent px-3 text-sm font-medium transition hover:bg-black/5 sm:max-w-[220px]"
          title={`${nome} — clique para sair da conta`}
          aria-label={`Conta de ${nome}`}
          data-testid="store-customer-identity"
        >
          <Building2 className="h-4 w-4 shrink-0" aria-hidden />
          <span className="truncate">{nome}</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="truncate text-xs font-medium text-muted-foreground">
          {nome}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="gap-2 text-destructive focus:text-destructive"
          disabled={saindo}
          onSelect={(event) => {
            event.preventDefault();
            void sair();
          }}
          data-testid="store-customer-signout"
        >
          <LogOut className="h-4 w-4" aria-hidden />
          {saindo ? "Saindo..." : "Sair da conta"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
