import { useState, type FormEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import { validateStorePassword } from "@/lib/store-customer-activation.rules";
import { AlertCircle, CheckCircle2, Loader2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import {
  completeStoreActivation,
  sendStoreActivationCode,
} from "@/lib/store-customer-activation.functions";

/**
 * TELA DE ATIVAÇÃO DE CONTA (cliente JÁ cadastrado na distribuidora).
 *
 * Fluxo único, na mesma tela:
 *  1. o visitante vê os dados que já temos no cadastro (nome, e-mail,
 *     telefone) em campos EDITÁVEIS, para confirmar ou corrigir;
 *  2. informa a senha que quer usar na loja virtual privada;
 *  3. ao enviar, os dados de contato são ATUALIZADOS no cadastro existente
 *     (nunca duplicados, sem criar um segundo cliente), a senha é criada na
 *     conta de acesso e o pedido de acesso à loja é registrado para
 *     aprovação da distribuidora.
 */
export type StoreCustomerActivationProps = {
  /** Distribuidora dona da loja virtual. */
  companyId: string;
  /** Nome exibido da loja/distribuidora. */
  companyName: string;
  /** CPF/CNPJ informado pelo visitante. */
  cnpj: string;
  /** Nome do cliente, quando disponível no cadastro. */
  nome?: string | null;
  /** E-mail de contato cadastrado. */
  email?: string | null;
  /** Telefone de contato cadastrado. */
  telefone?: string | null;
  /** Chamado quando o pedido é concluído (mensagem final para o visitante). */
  onSuccess: (acesso?: {
    accessToken: string | null;
    refreshToken: string | null;
    mensagem?: string;
  }) => void | Promise<void>;
  /** Volta para a etapa anterior (verificação de CNPJ). */
  onBack: () => void;
};

export function StoreCustomerActivation({
  companyId,
  companyName,
  cnpj,
  nome,
  email,
  telefone,
  onSuccess,
  onBack,
}: StoreCustomerActivationProps) {
  const completarAtivacao = useServerFn(completeStoreActivation);
  const enviarCodigo = useServerFn(sendStoreActivationCode);

  const [nomeForm, setNomeForm] = useState(nome ?? "");
  const [emailForm, setEmailForm] = useState((email ?? "").trim().toLowerCase());
  const [telefoneForm, setTelefoneForm] = useState(telefone ?? "");
  const [senha, setSenha] = useState("");
  const [confirmaSenha, setConfirmaSenha] = useState("");
  const [codigo, setCodigo] = useState("");
  const [codigoEnviado, setCodigoEnviado] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mensagem, setMensagem] = useState<{ tipo: "erro" | "ok"; texto: string } | null>(null);
  /** Conta já ativada nesta tela: impede criar uma segunda conta/senha. */
  const [concluido, setConcluido] = useState(false);

  /** Mensagem de retorno: pedido recebido, aguardar aprovação e WhatsApp. */
  const mensagemAguardandoAprovacao = (whatsapp?: string | null) =>
    `Seu cadastro foi recebido pela ${companyName}. Aguarde a aprovação da distribuidora e o retorno ${
      whatsapp ? `pelo WhatsApp ${whatsapp} informado` : "pelo WhatsApp informado"
    }.`;

  const handleEnviarCodigo = async () => {
    const emailLimpo = emailForm.trim().toLowerCase();
    if (!emailLimpo || !emailLimpo.includes("@")) {
      setMensagem({ tipo: "erro", texto: "Informe um e-mail válido para receber o código." });
      return;
    }
    setSendingCode(true);
    setMensagem(null);
    try {
      const resultado = await enviarCodigo({
        data: { companyId, cnpj, email: emailLimpo },
      });
      if (!resultado.ok) {
        setMensagem({ tipo: "erro", texto: resultado.mensagem });
        return;
      }
      setCodigoEnviado(true);
      setMensagem({
        tipo: "ok",
        texto: `Enviamos um código para ${emailLimpo}. Confira sua caixa de entrada e o spam.`,
      });
    } catch {
      setMensagem({
        tipo: "erro",
        texto: "Não foi possível enviar o código agora. Tente novamente em instantes.",
      });
    } finally {
      setSendingCode(false);
    }
  };

  /** Valida a posse do e-mail, a senha e conclui a ativação. */
  const handleCriarSenha = async (event: FormEvent) => {
    event.preventDefault();
    if (concluido) return;

    const emailLimpo = emailForm.trim().toLowerCase();
    if (!emailLimpo || !emailLimpo.includes("@")) {
      setMensagem({ tipo: "erro", texto: "Informe um e-mail de contato válido." });
      return;
    }
    const erroSenha = validateStorePassword(senha);
    if (erroSenha) {
      setMensagem({ tipo: "erro", texto: erroSenha });
      return;
    }
    if (senha !== confirmaSenha) {
      setMensagem({ tipo: "erro", texto: "A confirmação não é igual à senha informada." });
      return;
    }
    if (!codigoEnviado || !/^\d{6,8}$/.test(codigo.trim())) {
      setMensagem({ tipo: "erro", texto: "Solicite e informe o código recebido por e-mail." });
      return;
    }

    setBusy(true);
    setMensagem(null);
    try {
      const resultado = await completarAtivacao({
        data: {
          companyId,
          cnpj,
          nome: nomeForm.trim(),
          email: emailLimpo,
          telefone: telefoneForm.trim(),
          password: senha,
          confirmacaoSenha: confirmaSenha,
          codigo: codigo.trim(),
        },
      });
      if (!resultado?.ok) {
        setMensagem({
          tipo: "erro",
          texto: resultado?.mensagem ?? "Não foi possível concluir a ativação agora.",
        });
        return;
      }
      if (resultado.accessToken && resultado.refreshToken) {
        try {
          await supabase.auth.setSession({
            access_token: resultado.accessToken,
            refresh_token: resultado.refreshToken,
          });
        } catch (e) {
          console.error("[store] ativação: sessão no navegador:", e);
        }
      }
      setConcluido(true);
      setMensagem({
        tipo: "ok",
        texto:
          resultado.mensagem ?? mensagemAguardandoAprovacao(telefoneForm.trim() || telefone),
      });
      await onSuccess({
        accessToken: resultado.accessToken ?? null,
        refreshToken: resultado.refreshToken ?? null,
        mensagem: resultado.mensagem ?? undefined,
      });
    } catch (e) {
      console.error("[store] ativação: criar senha:", e);
      setMensagem({
        tipo: "erro",
        texto: "Não foi possível concluir a ativação. Seus dados não foram confirmados; tente novamente.",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 rounded-xl border border-border bg-muted/30 p-4">
      <form onSubmit={handleCriarSenha} className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="store-activation-nome">Nome / Razão social</Label>
          <Input
            id="store-activation-nome"
            autoComplete="organization"
            placeholder="Nome ou razão social da empresa"
            value={nomeForm}
            onChange={(e) => setNomeForm(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="store-activation-email">E-mail</Label>
          <Input
            id="store-activation-email"
            type="email"
            autoComplete="email"
            placeholder="voce@empresa.com.br"
            value={emailForm}
            onChange={(e) => setEmailForm(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="store-activation-telefone">Telefone / WhatsApp</Label>
          <Input
            id="store-activation-telefone"
            type="tel"
            autoComplete="tel"
            placeholder="(11) 99999-9999"
            value={telefoneForm}
            onChange={(e) => setTelefoneForm(e.target.value)}
          />
        </div>

        <div className="space-y-2 rounded-lg border border-border bg-background p-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <Label htmlFor="store-activation-codigo">Confirmação do e-mail</Label>
              <p className="mt-1 text-xs text-muted-foreground">
                Enviaremos um código para comprovar que este e-mail é seu.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleEnviarCodigo}
              disabled={sendingCode || busy || concluido}
            >
              {sendingCode ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
              {codigoEnviado ? "Reenviar" : "Enviar código"}
            </Button>
          </div>
          {codigoEnviado ? (
            <Input
              id="store-activation-codigo"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="Código de 6 dígitos"
              maxLength={8}
              value={codigo}
              onChange={(event) => setCodigo(event.target.value.replace(/\D/g, ""))}
            />
          ) : null}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="store-activation-senha">Crie sua senha de acesso</Label>
          <Input
            id="store-activation-senha"
            type="password"
            autoComplete="new-password"
            placeholder="Mínimo de 6 caracteres"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="store-activation-confirma">Confirme sua senha</Label>
          <Input
            id="store-activation-confirma"
            type="password"
            autoComplete="new-password"
            placeholder="Repita a senha"
            value={confirmaSenha}
            onChange={(e) => setConfirmaSenha(e.target.value)}
          />
        </div>

        {mensagem ? (
          <p
            className={
              mensagem.tipo === "erro"
                ? "flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
                : "flex items-start gap-2 rounded-lg border border-emerald-700/30 bg-emerald-50 px-3 py-2 text-sm text-emerald-700"
            }
          >
            {mensagem.tipo === "erro" ? (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            )}
            <span>{mensagem.texto}</span>
          </p>
        ) : null}

        <Button type="submit" className="w-full" disabled={busy || concluido}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Lock className="h-4 w-4" aria-hidden />}
          {busy ? "Salvando…" : "Criar senha e acessar"}
        </Button>
      </form>

      <button
        type="button"
        onClick={onBack}
        className="w-full text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        Voltar
      </button>
    </div>
  );
}
