import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { KeyRound, Loader2, CheckCircle2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Página aberta pelo LINK DE NOVA SENHA enviado ao lojista via WhatsApp
 * (CRM → Meu site → Personalizar loja → Lojistas → "Nova senha").
 *
 * O link do Supabase Auth (recovery) entra em `/store/<slug>/nova-senha`
 * com a sessão de recuperação; aqui o lojista somente define a nova senha.
 */
export const Route = createFileRoute("/store/$slug/nova-senha")({
  head: () => ({
    meta: [
      { title: "Definir nova senha" },
      { name: "description", content: "Defina uma nova senha de acesso à loja virtual." },
    ],
  }),
  component: NovaSenhaPage,
});

function NovaSenhaPage() {
  const { slug } = Route.useParams();
  const [senha, setSenha] = useState("");
  const [confirmar, setConfirmar] = useState("");
  const [busy, setBusy] = useState(false);
  const [ok, setOk] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [temSessao, setTemSessao] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelado = false;
    void supabase.auth.getSession().then(({ data }) => {
      if (cancelado) return;
      setTemSessao(Boolean(data.session));
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_evento, sessao) => {
      if (!cancelado) setTemSessao(Boolean(sessao));
    });
    return () => {
      cancelado = true;
      sub.subscription.unsubscribe();
    };
  }, []);

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);
    if (senha.length < 6) {
      setErro("A nova senha precisa ter pelo menos 6 caracteres.");
      return;
    }
    if (senha !== confirmar) {
      setErro("As duas senhas não são iguais.");
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: senha });
      if (error) {
        setErro("O link pode ter expirado. Peça uma nova senha à distribuidora pelo WhatsApp.");
        return;
      }
      setOk(true);
    } catch {
      setErro("Não foi possível salvar a nova senha agora. Tente novamente.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex max-w-md flex-col gap-4 px-4 py-12">
      <div className="rounded-2xl border bg-card p-6 shadow-sm">
        <div className="mb-4 flex items-center gap-2">
          <span className="grid h-9 w-9 place-items-center rounded-full bg-primary/10 text-primary">
            <KeyRound className="h-4 w-4" />
          </span>
          <h1 className="text-lg font-semibold">Definir nova senha</h1>
        </div>

        {ok ? (
          <div className="space-y-4">
            <p className="flex items-start gap-2 text-sm text-emerald-700">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              Sua senha foi atualizada com sucesso! Volte à loja e entre com a nova senha.
            </p>
            <Button asChild className="w-full">
              <Link to="/store/$slug" params={{ slug }}>
                Voltar para a loja
              </Link>
            </Button>
          </div>
        ) : (
          <form onSubmit={salvar} className="space-y-4">
            {temSessao === false && (
              <p className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800">
                O link de redefinição não foi reconhecido ou expirou. Abra exatamente o link
                recebido no WhatsApp da distribuidora ou peça um novo.
              </p>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="nova-senha">Nova senha</Label>
              <Input
                id="nova-senha"
                type="password"
                autoComplete="new-password"
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
                placeholder="Mínimo de 6 caracteres"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="confirmar-senha">Confirme a nova senha</Label>
              <Input
                id="confirmar-senha"
                type="password"
                autoComplete="new-password"
                value={confirmar}
                onChange={(e) => setConfirmar(e.target.value)}
                required
              />
            </div>
            {erro && <p className="text-sm text-destructive">{erro}</p>}
            <Button type="submit" className="w-full" disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Salvar nova senha
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
