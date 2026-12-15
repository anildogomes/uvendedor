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

function texto(valor: unknown): string | null {
  return typeof valor === "string" && valor.trim() ? valor.trim() : null;
}

/**
 * Nome exibido quando o servidor ainda não conseguiu resolver a razão social:
 * dados do próprio usuário autenticado (metadados do cadastro ou e-mail).
 * Garante que o cabeçalho sempre mostre a conta logada e permita sair.
 */
function nomeDoUsuario(user: any): string | null {
  const meta = user?.user_metadata ?? {};
  return (
    texto(meta.razao_social) ??
    texto(meta.razaoSocial) ??
    texto(meta.nome_fantasia) ??
    texto(meta.full_name) ??
    texto(meta.name) ??
    texto(meta.nome) ??
    texto(user?.email) ??
    null
  );
}

/**
 * Cabeçalho da loja virtual privada: mostra o NOME/RAZÃO SOCIAL do
 * cliente logado ao lado do botão do carrinho.
 *
 * Clicando no nome abre o menu com a opção de DESLOGAR (sair da conta) e
 * espaço para novos acessos da conta.
 *
 * O nome vem do servidor, dentro do escopo da distribuidora da loja (nunca
 * de outra empresa). Sem vínculo aprovado, usa o nome/e-mail da própria
 * conta autenticada, para que a sessão logada sempre apareça e possa sair.
 *
 * A identidade acompanha o estado de autenticação: ao entrar (ou sair)
 * pela própria página, o nome aparece (ou some) sem precisar recarregar.
 */
export function StoreCustomerIdentity({ companyId }: StoreCustomerIdentityProps) {
  const [nome, setNome] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [saindo, setSaindo] = useState(false);

  useEffect(() => {
    let cancelado = false;
    const supabase = getSupabase();
    if (!supabase) return;

    const carregar = async (userInformado?: any) => {
      try {
        let user = userInformado;
        if (user === undefined) {
          const { data } = await supabase.auth.getSession();
          user = data?.session?.user ?? null;
        }
        const userId: string | undefined = user?.id ? String(user.id) : undefined;
        if (!userId) {
          if (!cancelado) {
            setNome(null);
            setEmail(null);
          }
          return;
        }

        const fallback = nomeDoUsuario(user);
        if (!cancelado) {
          setNome(fallback);
          setEmail(texto(user?.email));
        }

        const resposta = await getStoreCustomerIdentity({ data: { companyId, userId } });
        if (cancelado) return;
        if (resposta?.ok && resposta.nome) {
          setNome(resposta.nome);
        }
        if (resposta?.email) setEmail(resposta.email);
      } catch {
        /* Sem resposta do servidor fica o nome/e-mail da própria conta. */
      }
    };

    void carregar();

    // Reflete login/logout feitos na própria loja (modal de acesso).
    // O callback é adiado para não consultar o Auth dentro do evento.
    const auth = supabase.auth;
    const inscricao = auth?.onAuthStateChange?.((_evento: string, sessao: any) => {
      const user = sessao?.user ?? null;
      setTimeout(() => {
        if (!cancelado) void carregar(user);
      }, 0);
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
      setEmail(null);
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
          className="inline-flex h-9 max-w-[150px] shrink-0 items-center gap-1.5 rounded-full border border-current/30 bg-transparent px-3 text-sm font-medium transition hover:bg-black/5 sm:max-w-[220px]"
          title={`${nome} — clique para abrir as opções da conta`}
          aria-label={`Conta de ${nome}`}
          data-testid="store-customer-identity"
        >
          <Building2 className="h-4 w-4 shrink-0" aria-hidden />
          <span className="truncate">{nome}</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="space-y-0.5">
          <span className="block truncate text-sm font-medium">{nome}</span>
          {email && (
            <span className="block truncate text-xs font-normal text-muted-foreground">
              {email}
            </span>
          )}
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
