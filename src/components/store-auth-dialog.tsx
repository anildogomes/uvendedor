import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Clock, Loader2, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  cnpjDigits,
  fetchMyLojistaVinculo,
  formatCnpj,
  formatPhone,
  isValidCnpj,
  solicitarLojistaVinculo,
  type LojistaVinculoStatus,
} from "@/lib/distribuidor-lojistas";
import { submitStoreAccessRequest } from "@/lib/store-access-request";
import { translateAuthError, useStoreSignup } from "@/hooks/use-store-signup";

export type StoreAuthDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Distribuidora dona da loja virtual. */
  companyId: string;
  /** Nome exibido da loja/distribuidora. */
  companyName: string;
  /** Slug da loja (usado no retorno após o cadastro). */
  slug: string;
  /** Logotipo da distribuidora (white-label). */
  logoUrl?: string | null;
  /** Cor primária da distribuidora (white-label). */
  primaryColor?: string | null;
  /** Aba inicial ("signin" = Já sou cliente, "signup" = Solicitar acesso). */
  initialTab?: "signin" | "signup";
  /** Produto que originou a abertura (apenas para contexto no texto). */
  productName?: string | null;
  /** Chamado quando o lojista entra e o preço deve ser reidratado na vitrine. */
  onApproved?: () => void | Promise<void>;
};

/**
 * Modal de AUTENTICAÇÃO da loja virtual privada (white-label).
 *
 * Regras:
 *  - nunca redireciona para o `/login` institucional: o lojista continua
 *    na página da loja (produto/categoria preservados);
 *  - mostra APENAS a identidade da distribuidora (logo, nome e cor
 *    primária) — sem marca do uVendedor;
 *  - aba "Já sou cliente": e-mail e senha. Se o vínculo com a distribuidora
 *    estiver `pendente`, mostra aviso amigável (sem liberar preço); se
 *    estiver `bloqueado`, orienta falar com a distribuidora; se estiver
 *    `aprovado`, fecha o modal e reidrata os preços na vitrine;
 *  - aba "Solicitar acesso": Nome do responsável, Nome da Loja, CNPJ,
 *    WhatsApp/Telefone, E-mail e Senha — cria a conta e registra o
 *    vínculo com a distribuidora em status `pendente`.
 */
export function StoreAuthDialog({
  open,
  onOpenChange,
  companyId,
  companyName,
  logoUrl,
  primaryColor,
  initialTab = "signin",
  productName,
  onApproved,
}: StoreAuthDialogProps) {
  const [tab, setTab] = useState<"signin" | "signup">(initialTab);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [sessionEmail, setSessionEmail] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const signup = useStoreSignup();
  const [vinculo, setVinculo] = useState<LojistaVinculoStatus | null>(null);
  const [feedback, setFeedback] = useState<{ tipo: "erro" | "ok" | "info"; texto: string } | null>(null);
  const [form, setForm] = useState({
    responsavel: "",
    loja: "",
    cnpj: "",
    telefone: "",
    email: "",
    senha: "",
  });

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  // Sessão do visitante: o modal reage ao login/logout sem recarregar a loja.
  useEffect(() => {
    let cancelled = false;
    const apply = (session: any) => {
      if (cancelled) return;
      const mail = session?.user?.email ?? null;
      setSignedIn(!!session);
      setSessionEmail(mail);
      if (mail) setForm((prev) => (prev.email ? prev : { ...prev, email: mail }));
    };
    void supabase.auth.getSession().then(({ data }) => apply(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => apply(session));
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, []);

  // Status do vínculo do lojista com a distribuidora (lido no banco).
  const loadVinculo = async () => {
    const status = await fetchMyLojistaVinculo(supabase, companyId);
    setVinculo(status);
    return status;
  };

  useEffect(() => {
    if (!open || !signedIn) return;
    let cancelled = false;
    void (async () => {
      const status = await fetchMyLojistaVinculo(supabase, companyId);
      if (!cancelled) setVinculo(status);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, signedIn, companyId]);

  const handleApproved = async () => {
    onOpenChange(false);
    await onApproved?.();
  };

  const doSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setFeedback(null);
    const { error } = await supabase.auth.signInWithPassword({
      email: form.email.trim(),
      password: form.senha,
    });
    setAuthBusy(false);
    if (error) {
      setFeedback({
        tipo: "erro",
        texto: translateAuthError(error.message),
      });
      return;
    }
    const status = await loadVinculo();
    if (status === "aprovado") {
      toast.success("Bem-vindo de volta!");
      await handleApproved();
      return;
    }
    if (status === "bloqueado") {
      setFeedback({
        tipo: "erro",
        texto: `Seu acesso à loja ${companyName} está suspenso. Fale com a distribuidora para regularizar.`,
      });
      return;
    }
    if (status === "pendente") {
      setFeedback({
        tipo: "info",
        texto:
          "Seu cadastro está em análise pela distribuidora. Assim que o acesso for aprovado, os preços aparecem aqui — você continua na loja.",
      });
      return;
    }
    setFeedback({
      tipo: "info",
      texto:
        "Você entrou na sua conta, mas ainda não tem vínculo com esta loja. Use a aba “Solicitar acesso” para pedir a liberação.",
    });
    setTab("signup");
  };

  const doSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!isValidCnpj(form.cnpj)) {
      setFeedback({ tipo: "erro", texto: "Informe um CNPJ válido." });
      return;
    }
    if (!form.responsavel.trim() || !form.loja.trim()) {
      setFeedback({ tipo: "erro", texto: "Preencha o nome do responsável e o nome da loja." });
      return;
    }

    setSubmitting(true);
    try {
      // 1) Garante a conta de usuário (idempotente).
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData?.session) {
        const result = await signup({
          email: form.email.trim(),
          password: form.senha,
          name: form.responsavel.trim(),
        });
        if (!result.ok) {
          setSubmitting(false);
          setFeedback({ tipo: "erro", texto: result.mensagem });
          return;
        }
        if (!result.session) {
          setSubmitting(false);
          setFeedback({
            tipo: "ok",
            texto:
              "Conta criada! Confirme o e-mail que enviamos e volte a esta loja para concluir o pedido de acesso.",
          });
          return;
        }
      }

      // 2) Registra o vínculo com a distribuidora (status `pendente`).
      const outcome = await solicitarLojistaVinculo(supabase, {
        distribuidorId: companyId,
        nomeLoja: form.loja.trim(),
        cnpj: cnpjDigits(form.cnpj),
        telefone: form.telefone.replace(/\D/g, ""),
      });
      setSubmitting(false);
      if (!outcome.ok) {
        // A estrutura de vínculos ainda não está disponível neste banco:
        // usa a fila de pedidos de acesso por CNPJ (já aplicada).
        if (outcome.indisponivel) {
          const fallback = await submitStoreAccessRequest(supabase, {
            companyId,
            cnpj: form.cnpj,
            razaoSocial: form.loja.trim(),
            nomeContato: form.responsavel.trim(),
            email: form.email.trim(),
            telefone: form.telefone.trim(),
          });
          if (!fallback.ok) {
            setFeedback({ tipo: "erro", texto: fallback.mensagem });
            return;
          }
          setVinculo("pendente");
          setFeedback({
            tipo: "ok",
            texto:
              "Pedido de acesso enviado! A distribuidora vai analisar o seu cadastro e, assim que aprovar, os preços aparecem nesta mesma página.",
          });
          toast.success("Pedido de acesso enviado");
          return;
        }
        setFeedback({ tipo: "erro", texto: outcome.mensagem });
        return;
      }
      setVinculo("pendente");
      setFeedback({
        tipo: "ok",
        texto:
          "Pedido de acesso enviado! A distribuidora vai analisar o seu cadastro e, assim que aprovar, os preços aparecem nesta mesma página.",
      });
      toast.success("Pedido de acesso enviado");
    } catch {
      setSubmitting(false);
      setFeedback({
        tipo: "erro",
        texto: "Não foi possível enviar o pedido agora. Tente novamente em instantes.",
      });
    }
  };

  const field = (
    id: string,
    label: string,
    key: keyof typeof form,
    placeholder: string,
    type = "text",
    inputMode?: "text" | "email" | "tel",
    autoComplete?: string,
    required = true,
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-sm">
        {label}
      </Label>
      <Input
        id={id}
        type={type}
        inputMode={inputMode}
        autoComplete={autoComplete}
        className="h-11 w-full text-base"
        placeholder={placeholder}
        value={form[key]}
        onChange={(e) => {
          const raw = e.target.value;
          setForm((prev) => ({
            ...prev,
            [key]: key === "cnpj" ? formatCnpj(raw) : key === "telefone" ? formatPhone(raw) : raw,
          }));
          if (feedback?.tipo === "erro") setFeedback(null);
        }}
        required={required}
      />
    </div>
  );

  const feedbackBox = feedback ? (
    <p
      className={
        feedback.tipo === "erro"
          ? "flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
          : feedback.tipo === "ok"
            ? "flex items-start gap-2 rounded-lg border border-emerald-700/30 bg-emerald-50 px-3 py-2 text-sm text-emerald-700"
            : "flex items-start gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-foreground"
      }
    >
      {feedback.tipo === "erro" ? (
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      ) : feedback.tipo === "ok" ? (
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      ) : (
        <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      )}
      <span>{feedback.texto}</span>
    </p>
  ) : null;

  const statusPanel = () => {
    if (vinculo === "aprovado") {
      return (
        <div className="space-y-3 text-center">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-emerald-50 text-emerald-700">
            <CheckCircle2 className="h-6 w-6" aria-hidden />
          </div>
          <p className="text-base font-semibold text-foreground">Acesso liberado!</p>
          <p className="text-sm text-muted-foreground">
            Os preços de {companyName} já estão disponíveis para a sua conta
            {productName ? ` — inclusive os de ${productName}` : ""}.
          </p>
          <Button type="button" className="w-full" onClick={() => void handleApproved()}>
            Ver preços
          </Button>
        </div>
      );
    }
    if (vinculo === "bloqueado") {
      return (
        <div className="space-y-3 text-center">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-destructive/10 text-destructive">
            <ShieldAlert className="h-6 w-6" aria-hidden />
          </div>
          <p className="text-base font-semibold text-foreground">Acesso suspenso</p>
          <p className="text-sm text-muted-foreground">
            O seu acesso à loja {companyName} está suspenso. Fale com a distribuidora para
            regularizar a sua conta.
          </p>
          <Button type="button" variant="outline" className="w-full" onClick={() => onOpenChange(false)}>
            Fechar
          </Button>
        </div>
      );
    }
    return null;
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[92vh] w-[94vw] overflow-y-auto p-4 sm:p-6"
        style={primaryColor ? { borderTop: `4px solid ${primaryColor}` } : undefined}
      >
        {/* Identidade da DISTRIBUIDORA (white-label): logo, nome e cor
            primária. Nenhuma marca do uVendedor aparece aqui. */}
        <DialogHeader>
          <div className="flex items-center gap-3">
            {logoUrl ? (
              <img src={logoUrl} alt={companyName} className="h-12 w-12 shrink-0 rounded object-contain" />
            ) : null}
            <div className="min-w-0">
              <DialogTitle
                className="truncate text-lg sm:text-xl"
                style={primaryColor ? { color: primaryColor } : undefined}
              >
                {companyName}
              </DialogTitle>
              <DialogDescription className="text-sm">
                {productName ? (
                  <>
                    Entre para ver os preços de <strong className="text-foreground">{productName}</strong>.
                  </>
                ) : (
                  "Entre para ver os preços e solicitar o seu acesso."
                )}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {signedIn === null ? (
          <p className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Verificando a sua sessão…
          </p>
        ) : (
          <Tabs value={tab} onValueChange={(value) => setTab(value as "signin" | "signup")}>
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="signin">Já sou cliente</TabsTrigger>
              <TabsTrigger value="signup">Solicitar acesso</TabsTrigger>
            </TabsList>

            <TabsContent value="signin" className="mt-4 space-y-3">
              {signedIn ? (
                <>
                  {sessionEmail ? (
                    <p className="rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                      Conectado como <strong className="text-foreground">{sessionEmail}</strong>
                    </p>
                  ) : null}
                  {statusPanel() ?? (
                    <>
                      <p className="text-sm text-muted-foreground">
                        Entre com o e-mail e a senha da sua conta para ver os preços.
                      </p>
                      <Button type="button" className="w-full" onClick={() => void loadVinculo().then(async (status) => {
                        if (status === "aprovado") await handleApproved();
                      })}>
                        Atualizar status
                      </Button>
                    </>
                  )}
                </>
              ) : (
                <form onSubmit={doSignIn} className="space-y-3">
                  {field(
                    "store-auth-login-email",
                    "E-mail",
                    "email",
                    "voce@empresa.com.br",
                    "email",
                    "email",
                    "email",
                  )}
                  {field(
                    "store-auth-login-password",
                    "Senha",
                    "senha",
                    "Sua senha",
                    "password",
                    undefined,
                    "current-password",
                  )}
                  {feedbackBox}
                  <Button type="submit" className="w-full" disabled={authBusy}>
                    {authBusy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                    {authBusy ? "Entrando…" : "Entrar"}
                  </Button>
                </form>
              )}
            </TabsContent>

            <TabsContent value="signup" className="mt-4 space-y-3">
              <form onSubmit={doSubmitRequest} className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  Preencha os dados abaixo. A {companyName} analisa o pedido e, assim que aprovar o
                  seu acesso, os preços aparecem nesta mesma página.
                </p>
                {field(
                  "store-auth-responsavel",
                  "Nome do responsável",
                  "responsavel",
                  "Quem responde pelo cadastro",
                )}
                {field("store-auth-loja", "Nome da loja", "loja", "Sua loja")}
                {field("store-auth-cnpj", "CNPJ", "cnpj", "00.000.000/0000-00", "text", "text", "off")}
                {field(
                  "store-auth-telefone",
                  "WhatsApp / Telefone",
                  "telefone",
                  "(11) 99999-9999",
                  "tel",
                  "tel",
                  "tel",
                )}
                {field(
                  "store-auth-signup-email",
                  "E-mail",
                  "email",
                  "voce@empresa.com.br",
                  "email",
                  "email",
                  "email",
                )}
                {field(
                  "store-auth-signup-password",
                  "Senha",
                  "senha",
                  "Mínimo de 6 caracteres",
                  "password",
                  undefined,
                  "new-password",
                )}
                {feedbackBox}
                <Button type="submit" className="w-full" disabled={submitting}>
                  {submitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                  {submitting ? "Enviando…" : "Solicitar acesso"}
                </Button>
              </form>
            </TabsContent>
          </Tabs>
        )}
      </DialogContent>
    </Dialog>
  );
}
