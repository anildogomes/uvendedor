import { useEffect, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Clock, Loader2, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { signInWithGoogle } from "@/integrations/lovable";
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
import { fetchMyStoreAccess, type StoreAccessStatus } from "@/lib/store-catalog-page";
import { formatCnpj, submitStoreAccessRequest } from "@/lib/store-access-request";
import { createStoreCustomerAccount } from "@/lib/store-signup.functions";
import { translateAuthError, useStoreSignup } from "@/hooks/use-store-signup";

export type StorePriceAccessDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Distribuidora (empresa da loja virtual). */
  companyId: string;
  /** Nome exibido da loja. */
  companyName: string;
  /** Slug da loja (usado no retorno após o login). */
  slug: string;
  /** Produto que originou a abertura do modal (retorno ao mesmo produto). */
  productId?: string | null;
  productName?: string | null;
  /** Logotipo da distribuidora (white-label). */
  logoUrl?: string | null;
  /** Cor primária da distribuidora (white-label). */
  primaryColor?: string | null;
  /** Status do acesso já conhecido pela página da loja. */
  accessStatus?: StoreAccessStatus | null;
  /** Chamado quando o acesso muda (para a página recarregar o catálogo). */
  onAccessChanged?: () => void | Promise<void>;
};

/**
 * Modal "Acessar preços" da loja virtual.
 *
 * Fluxo:
 *  - visitante SEM sessão  → abas "Entrar" / "Criar conta" (Google e
 *    e-mail/senha), com retorno à MESMA loja e ao MESMO produto;
 *  - visitante COM sessão e SEM pedido → formulário "Solicitar acesso"
 *    (CNPJ com máscara e validação de dígitos verificadores, razão social,
 *    nome do contato, e-mail e telefone/WhatsApp);
 *  - visitante COM pedido → painel de status (pendente / aprovado / recusado);
 *  - CNPJ já aprovado na distribuidora → o banco libera o acesso
 *    automaticamente (a RPC devolve "aprovado").
 */
export function StorePriceAccessDialog({
  open,
  onOpenChange,
  companyId,
  companyName,
  slug,
  productId,
  productName,
  logoUrl,
  primaryColor,
  accessStatus,
  onAccessChanged,
}: StorePriceAccessDialogProps) {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [sessionEmail, setSessionEmail] = useState<string | null>(null);
  const [tab, setTab] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [status, setStatus] = useState<StoreAccessStatus | null>(accessStatus ?? null);
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const signup = useStoreSignup();
  /**
   * Criação de conta pelo SERVIDOR (`email_confirm: true`): quando o Auth
   * exige confirmação de e-mail, o cadastro pelo navegador devolve SEM
   * sessão e o visitante ficava travado (sem poder pedir o acesso).
   */
  const createAccountServer = useServerFn(createStoreCustomerAccount);
  const [feedback, setFeedback] = useState<{ tipo: "erro" | "ok"; texto: string } | null>(null);
  const [form, setForm] = useState({
    cnpj: "",
    razaoSocial: "",
    nomeContato: "",
    email: "",
    telefone: "",
  });

  // Sessão do visitante (o modal reage ao login/logout sem recarregar a loja).
  useEffect(() => {
    let cancelled = false;
    void supabase.auth.getSession().then(({ data }) => {
      if (cancelled) return;
      const mail = data.session?.user?.email ?? null;
      setSignedIn(!!data.session);
      setSessionEmail(mail);
      if (mail) setForm((prev) => (prev.email ? prev : { ...prev, email: mail }));
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      const mail = session?.user?.email ?? null;
      setSignedIn(!!session);
      setSessionEmail(mail);
      if (mail) setForm((prev) => (prev.email ? prev : { ...prev, email: mail }));
    });
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, []);

  // Status do acesso do visitante (lido no banco).
  useEffect(() => {
    setStatus(accessStatus ?? null);
  }, [accessStatus]);

  useEffect(() => {
    if (!open || !signedIn) return;
    let cancelled = false;
    void (async () => {
      const current = await fetchMyStoreAccess(supabase, companyId);
      if (!cancelled) setStatus(current);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, signedIn, companyId]);

  // Destino após o login: a MESMA loja e o MESMO produto.
  const returnTarget = useMemo(() => {
    const base = `/store/${slug}`;
    return productId ? `${base}?produto=${encodeURIComponent(productId)}` : base;
  }, [slug, productId]);

  const refresh = async () => {
    const current = await fetchMyStoreAccess(supabase, companyId);
    setStatus(current);
    await onAccessChanged?.();
  };

  const doSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setAuthBusy(false);
    if (error) {
      toast.error("Não foi possível entrar.", { description: translateAuthError(error.message) });
      return;
    }
    toast.success("Bem-vindo de volta!");
    await refresh();
  };

  const doSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    const result = await signup({ email, password, name });
    if (!result.ok) {
      setAuthBusy(false);
      toast.error("Não foi possível criar a conta.", { description: result.mensagem });
      return;
    }
    if (result.session) {
      setAuthBusy(false);
      toast.success("Conta criada!");
      await refresh();
      return;
    }
    // O Auth exige confirmação de e-mail: a conta foi criada, mas o
    // visitante NÃO tem sessão — e a RPC do pedido (`loja_solicitar_acesso`)
    // exige `auth.uid()`. Criamos a conta pelo servidor (já confirmada) e
    // abrimos a sessão para o pedido ser registrado de fato.
    try {
      await createAccountServer({ data: { email: email.trim(), password, name: name.trim() || undefined } });
    } catch {
      setAuthBusy(false);
      toast.error("Não foi possível criar a conta.", {
        description: "Tente novamente em instantes ou use a aba Entrar.",
      });
      return;
    }
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setAuthBusy(false);
    if (signInError) {
      toast.error("Conta criada!", {
        description: "Entre com a sua senha para solicitar o acesso a esta loja.",
      });
      setTab("signin");
      return;
    }
    toast.success("Conta criada!");
    await refresh();
  };

  const doGoogle = async () => {
    try {
      await signInWithGoogle(returnTarget);
    } catch (e) {
      toast.error("Falha ao entrar com Google", {
        description: e instanceof Error ? e.message : undefined,
      });
    }
  };

  const submitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    const outcome = await submitStoreAccessRequest(supabase, {
      companyId,
      cnpj: form.cnpj,
      razaoSocial: form.razaoSocial,
      nomeContato: form.nomeContato,
      email: form.email,
      telefone: form.telefone,
    });
    setSubmitting(false);
    if (!outcome.ok) {
      setFeedback({ tipo: "erro", texto: outcome.mensagem });
      return;
    }
    setFeedback({ tipo: "ok", texto: outcome.mensagem });
    setStatus(outcome.status);
    setShowForm(false);
    await refresh();
  };

  const updateField = (field: keyof typeof form, value: string) => {
    setForm((prev) => {
      if (field === "cnpj") return { ...prev, cnpj: formatCnpj(value) };
      if (field === "razaoSocial") return { ...prev, razaoSocial: value };
      if (field === "nomeContato") return { ...prev, nomeContato: value };
      if (field === "email") return { ...prev, email: value };
      return { ...prev, telefone: value };
    });
    if (feedback?.tipo === "erro") setFeedback(null);
  };

  const formField = (
    label: string,
    field: keyof typeof form,
    placeholder: string,
    type = "text",
    inputMode?: "text" | "email" | "tel",
    autoComplete?: string,
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={`store-access-${field}`} className="text-sm">
        {label}
      </Label>
      <Input
        id={`store-access-${field}`}
        type={type}
        inputMode={inputMode}
        autoComplete={autoComplete}
        className="h-11 w-full text-base"
        placeholder={placeholder}
        value={form[field]}
        onChange={(e) => updateField(field, e.target.value)}
      />
    </div>
  );

  const renderStatusPanel = () => {
    if (status === "aprovado") {
      return (
        <div className="space-y-3 text-center">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-[#E8F8EE] text-[#168A46]">
            <CheckCircle2 className="h-6 w-6" aria-hidden />
          </div>
          <p className="text-base font-semibold text-foreground">Acesso liberado!</p>
          <p className="text-sm text-muted-foreground">
            Os preços de {companyName} já estão disponíveis para a sua conta
            {productName ? ` — inclusive os de ${productName}` : ""}.
          </p>
          {feedback?.tipo === "ok" ? (
            <p className="rounded-lg border bg-muted/40 px-3 py-2 text-sm text-foreground">
              {feedback.texto}
            </p>
          ) : null}
          <Button type="button" className="w-full" onClick={() => onOpenChange(false)}>
            Fechar
          </Button>
        </div>
      );
    }

    if (status === "pendente") {
      return (
        <div className="space-y-3 text-center">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-[#EFF6FF] text-primary">
            <Clock className="h-6 w-6" aria-hidden />
          </div>
          <p className="text-base font-semibold text-foreground">Solicitação em análise</p>
          <p className="text-sm text-muted-foreground">
            A sua solicitação de acesso foi enviada e está aguardando a análise da distribuidora.
            Assim que for aprovada, os preços aparecem aqui.
          </p>
          {feedback?.tipo === "ok" ? (
            <p className="rounded-lg border bg-muted/40 px-3 py-2 text-sm text-foreground">
              {feedback.texto}
            </p>
          ) : null}
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
            <Button type="button" variant="outline" onClick={() => void refresh()}>
              Atualizar status
            </Button>
            <Button type="button" onClick={() => onOpenChange(false)}>
              Fechar
            </Button>
          </div>
        </div>
      );
    }

    // recusado / bloqueado
    return (
      <div className="space-y-3 text-center">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-destructive/10 text-destructive">
          <ShieldAlert className="h-6 w-6" aria-hidden />
        </div>
        <p className="text-base font-semibold text-foreground">Acesso não autorizado</p>
        <p className="text-sm text-muted-foreground">
          A distribuidora não liberou o acesso para o seu cadastro nesta loja. Você pode enviar um
          novo pedido ou falar com a distribuidora.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
          <Button type="button" variant="outline" onClick={() => setShowForm(true)}>
            Solicitar novamente
          </Button>
          <Button type="button" onClick={() => onOpenChange(false)}>
            Fechar
          </Button>
        </div>
      </div>
    );
  };

  const renderRequestForm = () => (
    <form onSubmit={submitRequest} className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Preencha os dados da sua empresa para solicitar o acesso aos preços de {companyName}.
      </p>
      {formField("CNPJ", "cnpj", "00.000.000/0000-00", "text", "text", "off")}
      {formField("Razão social", "razaoSocial", "Nome da empresa LTDA")}
      {formField("Nome do contato", "nomeContato", "Quem responde pelo cadastro")}
      {formField("E-mail", "email", "voce@empresa.com.br", "email", "email", "email")}
      {formField("Telefone / WhatsApp", "telefone", "(11) 99999-9999", "tel", "tel", "tel")}
      {feedback?.tipo === "erro" ? (
        <p className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>{feedback.texto}</span>
        </p>
      ) : null}
      <Button type="submit" className="w-full" disabled={submitting}>
        {submitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
        {submitting ? "Enviando..." : "Solicitar acesso"}
      </Button>
    </form>
  );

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
                    Os preços de <strong className="text-foreground">{productName}</strong> exigem um
                    acesso aprovado.
                  </>
                ) : (
                  "Os preços desta loja exigem um acesso aprovado."
                )}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {signedIn === null ? (
          <p className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Verificando sua sessão...
          </p>
        ) : !signedIn ? (
          /* Visitante sem conta: entrar ou criar conta (com retorno à mesma
             loja e ao mesmo produto). */
          <Tabs value={tab} onValueChange={(value) => setTab(value as "signin" | "signup")}>
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="signin">Entrar</TabsTrigger>
              <TabsTrigger value="signup">Criar conta</TabsTrigger>
            </TabsList>

            <TabsContent value="signin" className="mt-4">
              <form onSubmit={doSignIn} className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="store-access-login-email" className="text-sm">
                    E-mail
                  </Label>
                  <Input
                    id="store-access-login-email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    className="h-11 w-full text-base"
                    placeholder="voce@empresa.com.br"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="store-access-login-password" className="text-sm">
                    Senha
                  </Label>
                  <Input
                    id="store-access-login-password"
                    type="password"
                    autoComplete="current-password"
                    className="h-11 w-full text-base"
                    placeholder="Sua senha"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                </div>
                <Button type="submit" className="w-full" disabled={authBusy}>
                  {authBusy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                  {authBusy ? "Entrando..." : "Entrar"}
                </Button>
              </form>
            </TabsContent>

            <TabsContent value="signup" className="mt-4">
              <form onSubmit={doSignUp} className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="store-access-signup-name" className="text-sm">
                    Nome
                  </Label>
                  <Input
                    id="store-access-signup-name"
                    className="h-11 w-full text-base"
                    placeholder="Seu nome"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="store-access-signup-email" className="text-sm">
                    E-mail
                  </Label>
                  <Input
                    id="store-access-signup-email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    className="h-11 w-full text-base"
                    placeholder="voce@empresa.com.br"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="store-access-signup-password" className="text-sm">
                    Senha
                  </Label>
                  <Input
                    id="store-access-signup-password"
                    type="password"
                    minLength={6}
                    autoComplete="new-password"
                    className="h-11 w-full text-base"
                    placeholder="Mínimo de 6 caracteres"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                </div>
                <Button type="submit" className="w-full" disabled={authBusy}>
                  {authBusy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                  {authBusy ? "Criando..." : "Criar conta"}
                </Button>
              </form>
            </TabsContent>

            <div className="my-4 flex items-center gap-2">
              <div className="h-px flex-1 bg-border" />
              <span className="text-xs text-muted-foreground">ou</span>
              <div className="h-px flex-1 bg-border" />
            </div>

            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={() => void doGoogle()}
            >
              Continuar com Google
            </Button>
            <p className="mt-3 text-center text-xs text-muted-foreground">
              Depois de entrar, você volta para esta loja e para o produto que você estava vendo.
            </p>
          </Tabs>
        ) : status === null || showForm ? (
          /* Visitante com conta e SEM pedido (ou querendo refazer o pedido). */
          <>
            {sessionEmail ? (
              <p className="rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                Conectado como <strong className="text-foreground">{sessionEmail}</strong>
              </p>
            ) : null}
            {renderRequestForm()}
          </>
        ) : (
          renderStatusPanel()
        )}
      </DialogContent>
    </Dialog>
  );
}
