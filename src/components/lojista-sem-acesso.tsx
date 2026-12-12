import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ShieldAlert, Store } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  fetchMyLojistaVinculoDetalhes,
  possuiVinculoLojista,
} from "@/lib/distribuidor-lojistas";

/**
 * Página de ACESSO NEGADO para o lojista (usuário da loja virtual) que
 * tentou entrar no painel do CRM.
 *
 * O lojista não é distribuidor nem colaborador: ele não pode acessar
 * `/dashboard` nem as rotas do CRM. Em vez de ser jogado para o onboarding
 * (onde ele criaria uma empresa por engano), mostramos o caminho correto —
 * voltar para a loja onde ele tem vínculo.
 */
export function LojistaSemAcesso() {
  const [slug, setSlug] = useState<string | null>(null);
  const [nome, setNome] = useState<string | null>(null);
  const [isLojista, setIsLojista] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const detalhes = await fetchMyLojistaVinculoDetalhes(supabase);
      if (cancelled) return;
      setSlug(detalhes?.distribuidor_slug ?? null);
      setNome(detalhes?.distribuidor_nome ?? null);
      const lojista = await possuiVinculoLojista(supabase);
      if (!cancelled) setIsLojista(lojista);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-lg rounded-xl border bg-card p-6 text-center shadow-sm">
        <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-full bg-muted text-muted-foreground">
          <ShieldAlert className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="text-lg font-semibold">Acesso restrito ao painel da distribuidora</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {isLojista === false
            ? "Esta conta não está vinculada a nenhuma distribuidora. Se você é distribuidor ou colaborador, entre com a conta da equipe."
            : `Esta conta é de lojista${
                nome ? ` da loja ${nome}` : ""
              }. O painel administrativo é exclusivo de distribuidores e colaboradores — na loja virtual você acompanha seus pedidos de acesso e os preços liberados.`}
        </p>

        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {slug ? (
            <Button asChild>
              <Link to="/store/$slug" params={{ slug }} search={{ q: "", brand: "__all", stock: "all" }}>
                <Store className="h-4 w-4" aria-hidden="true" /> Voltar para a minha loja
              </Link>
            </Button>
          ) : null}
          <Button asChild variant="outline">
            <Link to="/">Ir para a página inicial</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
