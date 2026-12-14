import { useState, type FormEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  PASSWORD_REQUIREMENTS,
  validateStorePassword,
} from "@/lib/store-customer-activation.rules";
import { AlertCircle, CheckCircle2, Loader2, Lock, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import {
  completeStoreActivation,
  sendStoreActivationCode,
} from "@/lib/store-customer-activation.functions";
/** Máscara parcial do documento (ex.: 680.285.690/0001-07). */
function maskDocumentoParcial(documento: string): string {
  const d = String(documento ?? "").replace(/\D/g, "");
  if (d.length === 14) return `***.${d.slice(2, 6)}.${d.slice(6, 10)}/****-${d.slice(12)}`;
  if (d.length === 11) return `***.${d.slice(3, 7)}.${d.slice(7, 10)}-**`;
  return "••••••";
}

/**
 * TELA DE ATIVAÇÃO DE CONTA (cliente já cadastrado na distribuidora).
 *
 * Fluxo:
 *  1. o visitante clica em "Continuar" depois da verificação de CPF/CNPJ;
 *  2. esta tela explica que o cadastro já existe e que basta criar a senha;
 *  3. um código de confirmação é enviado ao contato (e-mail) já cadastrado
 *     e verificado do cliente — é a prova de identidade, para que ninguém
 *     crie senha apenas por conhecer o documento de outra pessoa;
 *  4. com o código confirmado, a senha é criada e o acesso à loja virtual
 *     é liberado.
 *
 * Nada aqui altera os dados comerciais do cliente: apenas a senha da conta
 * e o vínculo de acesso à loja.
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
  /** E-mail de contato cadastrado (usado na etapa do código). */
  email?: string | null;
  /** Chamado quando a senha é criada com sucesso. */
  onSuccess: (acesso?: { accessToken: string | null; refreshToken: string | null }) => void | Promise<void>;
  /** Volta para a etapa anterior (verificação de CNPJ). */
  onBack: () => void;
};

/** Mascara o e-mail exibido na tela (ex.: a***@empresa.com.br). */
function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return email;
  const head = local.slice(0, 1);
  return `${head}${"*".repeat(Math.max(local.length - 1, 2))}@${domain}`;
}

export function StoreCustomerActivation({
  companyId,
  companyName,
  cnpj,
  nome,
  email,
  onSuccess,
  onBack,
}: StoreCustomerActivationProps) {
  const enviarCodigo = useServerFn(sendStoreActivationCode);
  const completarAtivacao = useServerFn(completeStoreActivation);

  /** "inicial" (pede o código) ou "senha" (aguarda o código + senha nova). */
  const [etapa, setEtapa] = useState<"inicial" | "senha">("inicial");
  /** E-mail para onde o código foi enviado (preenchido após o envio). */
  const [emailEnviado, setEmailEnviado] = useState<string | null>(null);
  const [codigo, setCodigo] = useState("");
  const [senha, setSenha] = useState("");
  const [confirmaSenha, setConfirmaSenha] = useState("");
  const [busy, setBusy] = useState(false);
  const [mensagem, setMensagem] = useState<{ tipo: "erro" | "ok"; texto: string } | null>(null);
  /** Conta já ativada nesta tela: impede criar uma segunda conta/senha. */
  const [concluido, setConcluido] = useState(false);
  /** E-mail de contato já cadastrado do cliente (usado na prova de identidade). */
  const emailCadastrado = (email ?? "").trim().toLowerCase();

  const documentoMascarado = maskDocumentoParcial(cnpj);

  /** Envia o código de confirmação para o contato cadastrado do cliente. */
  const handleEnviarCodigo = async () => {
    if (concluido) return;
    setBusy(true);
    setMensagem(null);
    try {
      const resultado = await enviarCodigo({ data: { companyId, cnpj } });
      if (!resultado?.ok) {
        setMensagem({
          tipo: "erro",
          texto: resultado?.mensagem ?? "Não foi possível enviar o código agora.",
        });
        return;
      }
      setEmailEnviado(resultado.email);
      setEtapa("senha");
      setMensagem({
        tipo: "ok",
        texto: `Enviamos um código de confirmação para ${maskEmail(resultado.email)}. Digite o código abaixo para criar a sua senha.`,
      });
    } catch (e) {
      console.error("[store] ativação: envio do código:", e);
      setMensagem({
        tipo: "erro",
        texto: "Não foi possível enviar o código agora. Tente novamente em instantes.",
      });
    } finally {
      setBusy(false);
    }
  };

  /** Valida o código, grava a senha e libera o acesso à loja. */
  const handleCadastrarSenha = async (event: FormEvent) => {
    event.preventDefault();
    if (concluido) return;
    if (!codigo.trim()) {
      setMensagem({ tipo: "erro", texto: "Digite o código de confirmação que enviamos." });
      return;
    }
    if (senha.length < 8) {
      setMensagem({ tipo: "erro", texto: "A senha deve ter pelo menos 8 caracteres." });
      return;
    }
    if (!/[A-Za-zÀ-ÿ]/.test(senha) || !/\d/.test(senha)) {
      setMensagem({
        tipo: "erro",
        texto: "A senha deve conter pelo menos uma letra e um número.",
      });
      return;
    }
    if (senha !== confirmaSenha) {
      setMensagem({ tipo: "erro", texto: "A confirmação não é igual à senha informada." });
      return;
    }

    setBusy(true);
    setMensagem(null);
    try {
      const resultado = await completarAtivacao({
        data: {
          companyId,
          cnpj,
          email: emailEnviado ?? emailCadastrado,
          codigo: codigo.trim(),
          password: senha,
        },
      });
      if (!resultado?.ok) {
        setMensagem({
          tipo: "erro",
          texto: resultado?.mensagem ?? "Não foi possível cadastrar a sua senha agora.",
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
      await onSuccess({
        accessToken: resultado.accessToken ?? null,
        refreshToken: resultado.refreshToken ?? null,
      });
    } catch (e) {
      console.error("[store] ativação: cadastro da senha:", e);
      setMensagem({
        tipo: "erro",
        texto: "Não foi possível cadastrar a sua senha agora. Tente novamente em instantes.",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 rounded-xl border border-border bg-muted/30 p-4">
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-primary" aria-hidden />
          <p className="text-sm font-semibold text-foreground">Ative seu acesso</p>
        </div>
        <p className="text-sm text-muted-foreground">
          Seu cadastro já existe em nossa distribuidora. Agora você precisa criar uma senha para
          acessar nossa loja virtual.
        </p>
      </div>

      <div className="space-y-1 rounded-lg border border-border bg-background px-3 py-2 text-sm">
        {nome ? (
          <p className="text-foreground">
            <span className="text-muted-foreground">Cliente: </span>
            {nome}
          </p>
        ) : null}
        <p className="text-foreground">
          <span className="text-muted-foreground">Documento: </span>
          {documentoMascarado}
        </p>
        {emailEnviado ? (
          <p className="text-foreground">
            <span className="text-muted-foreground">Contato: </span>
            {maskEmail(emailEnviado)}
          </p>
        ) : null}
      </div>

      {etapa === "inicial" ? (
        <>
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
          <p className="text-xs text-muted-foreground">
            Para proteger o seu cadastro, enviaremos um código de confirmação para o e-mail já
            cadastrado na {companyName}. Só com esse código a senha é criada.
          </p>
          <Button type="button" className="w-full" onClick={() => void handleEnviarCodigo()} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            {busy ? "Enviando…" : "Enviar código de confirmação"}
          </Button>
        </>
      ) : (
        <form onSubmit={handleCadastrarSenha} className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="store-activation-codigo">Código de confirmação</Label>
            <Input
              id="store-activation-codigo"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="Digite o código enviado"
              value={codigo}
              onChange={(e) => setCodigo(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="store-activation-senha">Nova senha</Label>
            <Input
              id="store-activation-senha"
              type="password"
              autoComplete="new-password"
              placeholder="Mínimo de 8 caracteres, com letra e número"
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
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Lock className="h-4 w-4" aria-hidden />}
            {busy ? "Cadastrando…" : "Cadastrar senha"}
          </Button>
          <button
            type="button"
            onClick={() => {
              setEtapa("inicial");
              setCodigo("");
              setMensagem(null);
            }}
            className="w-full text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            Reenviar o código
          </button>
        </form>
      )}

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
