import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Clock, Crown, Eye, EyeOff, Loader2, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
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
import { validarDocumento, mascaraDocumento } from "@/lib/store-document-validation";
import {
  cnpjDigits,
  fetchMyLojistaVinculo,
  formatPhone,
  isValidCnpj,
  solicitarLojistaVinculoDetalhado,
  type LojistaVinculoStatus,
} from "@/lib/distribuidor-lojistas";
import { submitStoreAccessRequest } from "@/lib/store-access-request";
import { submitStoreAccessRequestServer } from "@/lib/store-access-request.functions";
import { lookupStoreCustomerByCnpj } from "@/lib/store-customer-lookup.functions";
import { signInStoreCustomer } from "@/lib/store-login.functions";
import { solicitarRedefinicaoSenhaServer } from "@/lib/store-password-reset.functions";
import { StoreExistingCustomerAlert } from "@/components/store-existing-customer-alert";
import { StoreCustomerActivation } from "@/components/store-customer-activation";
import { StoreCommercialRequestForm } from "@/components/store-commercial-request-form";
import type { StoreCustomerHit } from "@/lib/store-customer-lookup";
import { fetchMyStoreAccess, type StoreAccessStatus } from "@/lib/store-catalog-page";
import { translateAuthError } from "@/hooks/use-store-signup";
import { cn } from "@/lib/utils";

/**
 * Une o status do vínculo (`distribuidor_lojistas`) com o status legado
 * (`acessos_loja`): qualquer um dos dois caminhos de aprovação libera o
 * preço no banco, então o modal precisa refletir a mesma verdade.
 */
/**
 * Máscara automática do documento informado: enquanto o usuário digita
 * não sabemos se é CPF (11 dígitos) ou CNPJ (14 dígitos). A regra é a mesma
 * da referência da tela: até 11 dígitos, o documento recebe a máscara de
 * CPF; a partir do 12º dígito, passa a receber a de CNPJ.
 */
export function maskDocumento(value: string | null | undefined): string {
  return mascaraDocumento(String(value ?? ""));
}

/**
 * Validação de CPF pelos dígitos verificadores (o CNPJ já tem `isValidCnpj`).
 */
export function isValidCpfDigits(value: string): boolean {
  const d = String(value ?? "").replace(/\D/g, "");
  if (d.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(d)) return false;
  const digito = (base: string): number => {
    let soma = 0;
    for (let i = 0; i < base.length; i++) soma += Number(base[i]) * (base.length + 1 - i);
    const resto = (soma * 10) % 11;
    return resto === 10 ? 0 : resto;
  };
  return digito(d.slice(0, 9)) === Number(d[9]) && digito(d.slice(0, 10)) === Number(d[10]);
}

/** Documento válido: CPF (11 dígitos) ou CNPJ (14 dígitos). */
export function isValidDocumento(value: string): boolean {
  return validarDocumento(value) === null;
}

function combineStatus(
  vinculo: LojistaVinculoStatus | null,
  legacy: StoreAccessStatus | null,
): LojistaVinculoStatus | null {
  if (vinculo === "aprovado" || legacy === "aprovado") return "aprovado";
  if (vinculo === "bloqueado" || legacy === "bloqueado" || legacy === "recusado")
    return "bloqueado";
  if (vinculo === "pendente" || legacy === "pendente") return "pendente";
  return null;
}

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
  /**
   * Modo "só cadastro": mostra apenas o quadro "Preencha seu CNPJ e solicite
   * uma análise comercial" (campo de CNPJ + Verificar) sem a coluna de login.
   * É usado quando o visitante escolhe "Cadastrar agora" no alerta de
   * conteúdo exclusivo para membros.
   */
  signupOnly?: boolean;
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
 *  - aba "Solicitar acesso": CNPJ, Razão social, Nome de fantasia,
 *    WhatsApp/Telefone, E-mail e Senha — cria a conta (aproveitando a conta
 *    existente quando o CNPJ já está no sistema) e registra o vínculo com a
 *    distribuidora em status `pendente`.
 */
export function StoreAuthDialog({
  open,
  onOpenChange,
  companyId,
  companyName,
  slug,
  logoUrl,
  primaryColor,
  initialTab = "signin",
  productName,
  signupOnly = false,
  onApproved,
}: StoreAuthDialogProps) {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [sessionEmail, setSessionEmail] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  /**
   * Pedido gravado NO SERVIDOR: garante a conta do lojista e registra o
   * pedido mesmo quando o navegador ainda não tem sessão (o caso do NOVO
   * usuário). É este caminho que faz o pedido aparecer automaticamente na
   * aba "Lojistas / Solicitações de acesso" do CRM.
   */
  const submitRequestServer = useServerFn(submitStoreAccessRequestServer);
  const [vinculo, setVinculo] = useState<LojistaVinculoStatus | null>(null);
  // Acesso legado (fila `acessos_loja`, por CNPJ): também libera o preço no
  // banco. É consultado para não «esconder» um lojista já aprovado por esse
  // caminho antigo.
  const [legacyStatus, setLegacyStatus] = useState<StoreAccessStatus | null>(null);
  const [feedback, setFeedback] = useState<{ tipo: "erro" | "ok" | "info"; texto: string } | null>(null);
  /**
   * Cliente JÁ CADASTRADO na distribuidora (mesmo CNPJ/CPF). Detectado
   * enquanto o lojista digita o documento: nesse caso ele não precisa
   * preencher tudo de novo — só registrar a senha.
   */
  const [existingCustomer, setExistingCustomer] = useState<StoreCustomerHit | null>(null);
  const [lookupBusy, setLookupBusy] = useState(false);
  /**
   * Resultado do botão "Verificar":
   *  - "existente": o documento JÁ tem cadastro na distribuidora;
   *  - "novo": o documento não foi encontrado na base.
   * O visitante só avança para o fluxo correspondente ao clicar em
   * "Continuar".
   */
  const [verificacao, setVerificacao] = useState<{
    resultado: "existente" | "novo";
    customer: StoreCustomerHit | null;
  } | null>(null);
  /** Visibilidade da senha no campo "Senha" (ícone de olho). */
  const [showPassword, setShowPassword] = useState(false);
  /**
   * Etapa do formulário de solicitação: "cnpj" (só o documento) ou "form"
   * (demais dados). Quando o CNPJ já tem cadastro na distribuidora, o
   * avisa e o lojista segue direto para a senha.
   */
  const [signupStage, setSignupStage] = useState<"cnpj" | "form" | "solicitacao">("cnpj");
  /**
   * Tela de ATIVAÇÃO: cliente já cadastrado na distribuidora que precisa
   * apenas criar a senha (com confirmação de identidade por código).
   */
  const [ativacao, setAtivacao] = useState<{
    cnpj: string;
    nome: string | null;
    email: string | null;
    telefone?: string | null;
  } | null>(null);
  const lookupCustomer = useServerFn(lookupStoreCustomerByCnpj);
  /**
   * Login no SERVIDOR: resolve o cliente dentro da distribuidora e
   * contorna o bloqueio de "login por e-mail" do Auth.
   */
  const signInServer = useServerFn(signInStoreCustomer);
  /** Pedido de redefinição de senha ("Esqueceu sua senha?") no servidor. */
  const solicitarRedefinicao = useServerFn(solicitarRedefinicaoSenhaServer);
  const [resetBusy, setResetBusy] = useState(false);
  const [form, setForm] = useState({
    razaoSocial: "",
    nomeFantasia: "",
    cnpj: "",
    telefone: "",
    email: "",
    senha: "",
    /** Usuário do login: e-mail, telefone ou CNPJ. */
    loginUser: "",
  });

  useEffect(() => {
    // Ao abrir o diálogo na aba de login, o campo "usuário" já vem com o
    // e-mail conhecido (quando houver sessão ou rascunho salvo).
    if (!open) return;
    setForm((prev) =>
      prev.loginUser ? prev : { ...prev, loginUser: prev.email || "" },
    );
  }, [open, initialTab]);

  /**
   * Ao digitar um CNPJ/CPF válido, procura um cliente já cadastrado na
   * distribuidora. Se encontrar, avisamos que o cadastro existe e o
   * lojista só precisa registrar a senha; se não, o fluxo segue pedindo
   * os demais dados.
   */
  useEffect(() => {
    const digitos = form.cnpj.replace(/\D/g, "");
    if (!isValidDocumento(digitos)) {
      setExistingCustomer(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLookupBusy(true);
      try {
        const resultado = await lookupCustomer({ data: { companyId, cnpj: digitos } });
        if (cancelled) return;
        const hit = resultado?.found ? resultado.customer : null;
        setExistingCustomer(hit ?? null);
        if (hit) {
          // Cadastro encontrado: o lojista só precisa registrar a senha.
          setForm((prev) => ({
            ...prev,
            razaoSocial: prev.razaoSocial || hit.nome || "",
            nomeFantasia: prev.nomeFantasia || hit.nome || "",
            telefone: prev.telefone || hit.telefone || "",
            email: prev.email || hit.email || "",
          }));
        }
      } catch (e) {
        console.error("[store] consulta de cliente por CNPJ:", e);
      } finally {
        if (!cancelled) setLookupBusy(false);
      }
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [form.cnpj, companyId, lookupCustomer]);

  // Sessão do visitante: o modal reage ao login/logout sem recarregar a loja.
  useEffect(() => {
    let cancelled = false;
    const apply = (session: any) => {
      if (cancelled) return;
      const mail = session?.user?.email ?? null;
      setSignedIn(!!session);
      setSessionEmail(mail);
      if (mail) setForm((prev) => (prev.email ? prev : { ...prev, email: mail, loginUser: mail }));
    };
    void supabase.auth.getSession().then(({ data }) => apply(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => apply(session));
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, []);

  // Status do vínculo do lojista com a distribuidora (lido no banco),
  // considerando também o acesso legado (`acessos_loja`).
  const loadVinculo = async () => {
    const [status, legacy] = await Promise.all([
      fetchMyLojistaVinculo(supabase, companyId),
      fetchMyStoreAccess(supabase, companyId),
    ]);
    setVinculo(status);
    setLegacyStatus(legacy);
    return combineStatus(status, legacy);
  };

  useEffect(() => {
    if (!open || !signedIn) return;
    let cancelled = false;
    void (async () => {
      const [status, legacy] = await Promise.all([
        fetchMyLojistaVinculo(supabase, companyId),
        fetchMyStoreAccess(supabase, companyId),
      ]);
      if (cancelled) return;
      setVinculo(status);
      setLegacyStatus(legacy);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, signedIn, companyId]);

  const handleApproved = async () => {
    onOpenChange(false);
    await onApproved?.();
  };

  /**
   * Resolve o e-mail do login quando o usuário digita CNPJ/CPF: procura o
   * cliente já cadastrado na distribuidora e usa o e-mail dele.
   */
  const resolverEmailLogin = async (usuario: string): Promise<string> => {
    const trimmed = usuario.trim();
    if (trimmed.includes("@")) return trimmed;
    const digitos = cnpjDigits(trimmed);
    if (digitos.length < 11) return "";
    try {
      const resultado = await lookupCustomer({ data: { companyId, cnpj: digitos } });
      return resultado?.found && resultado.customer?.email
        ? resultado.customer.email
        : "";
    } catch {
      return "";
    }
  };

  /**
   * Link "Esqueceu sua senha?": registra o PEDIDO DE NOVA SENHA para o
   * lojista identificado no campo de login (e-mail ou CNPJ). O pedido cai
   * automaticamente na aba "Lojistas" do CRM, em "Pendentes", com os
   * botões "Confirmar pedido" e "Nova senha" — a distribuidora confirma
   * pelo WhatsApp se o lojista pediu a redefinição e envia o link.
   */
  const handleEsqueceuSenha = async () => {
    if (resetBusy) return;
    const usuario = (
      form.loginUser ||
      form.email ||
      cnpjDigits(form.cnpj) ||
      cnpjDigits(readCnpjSalvo())
    ).trim();
    if (!usuario) {
      setFeedback({
        tipo: "erro",
        texto:
          "Informe o seu e-mail ou CNPJ no campo de login acima para pedir a redefinição da senha.",
      });
      const campoLogin = document.getElementById("store-auth-login-user");
      campoLogin?.focus();
      return;
    }
    setResetBusy(true);
    setFeedback(null);
    try {
      const ehEmail = usuario.includes("@");
      const digitos = ehEmail ? "" : cnpjDigits(usuario);
      let email = ehEmail ? usuario : "";
      let nome: string | null = null;
      let telefone: string | null = null;
      if (!ehEmail && digitos.length >= 11) {
        try {
          const resultado = await lookupCustomer({ data: { companyId, cnpj: digitos } });
          if (resultado?.found && resultado.customer) {
            email = email || resultado.customer.email || "";
            nome = resultado.customer.nome ?? null;
            telefone = resultado.customer.telefone ?? null;
          }
        } catch {
          /* segue com o identificador informado */
        }
      }
      const resposta = await solicitarRedefinicao({
        data: {
          companyId,
          identificador: usuario,
          email: email || null,
          telefone: telefone || null,
          nome: nome || null,
          cnpj: digitos || null,
          slug: slug || null,
        },
      });
      if (!resposta?.ok) {
        setFeedback({
          tipo: "erro",
          texto: resposta?.mensagem ?? "Não foi possível registrar o pedido de nova senha agora.",
        });
        return;
      }
      setFeedback({
        tipo: "info",
        texto:
          "Se houver uma conta para os dados informados, enviaremos as instruções de recuperação para o e-mail cadastrado.",
      });
    } catch (e) {
      console.error("[store] pedido de nova senha:", e);
      setFeedback({
        tipo: "erro",
        texto: "Não foi possível registrar o pedido de nova senha agora. Tente novamente em instantes.",
      });
    } finally {
      setResetBusy(false);
    }
  };

  /**
   * "Verificar" do bloco "Ainda não é nosso cliente?": confirma se o CNPJ
   * já tem cadastro. Se tem, avisa e segue só para a senha; se não tem,
   * libera o preenchimento dos demais dados.
   */
  const handleVerificar = async () => {
    const digitos = cnpjDigits(form.cnpj);
    if (!isValidDocumento(digitos)) {
      setVerificacao(null);
      setFeedback({ tipo: "erro", texto: "Informe um CPF ou CNPJ válido." });
      return;
    }
    setLookupBusy(true);
    setFeedback(null);
    try {
      const resultado = await lookupCustomer({ data: { companyId, cnpj: digitos } });
      const hit = resultado?.found ? resultado.customer : null;
      setExistingCustomer(hit ?? null);
      if (hit) {
        setForm((prev) => ({
          ...prev,
          razaoSocial: prev.razaoSocial || hit.nome || "",
          nomeFantasia: prev.nomeFantasia || hit.nome || "",
          telefone: prev.telefone || hit.telefone || "",
          email: prev.email || hit.email || "",
        }));
      }
      setVerificacao({ resultado: hit ? "existente" : "novo", customer: hit ?? null });
      if (hit) {
        // Cliente já cadastrado: abre NA HORA os campos editáveis e a
        // criação de senha, sem depender de um clique extra em "Continuar".
        setAtivacao({
          cnpj: form.cnpj,
          nome: hit.nome ?? null,
          email: hit.email ?? null,
          telefone: hit.telefone ?? null,
        });
        setTimeout(() => {
          document
            .getElementById("store-activation-panel")
            ?.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 80);
      } else {
        setAtivacao(null);
      }
    } catch (e) {
      console.error("[store] verificação de cadastro por CNPJ:", e);
      setVerificacao(null);
      setFeedback({
        tipo: "erro",
        texto: "Não foi possível verificar o cadastro agora. Tente novamente em instantes.",
      });
    } finally {
      setLookupBusy(false);
    }
  };

  /**
   * "Continuar" após a verificação: leva o visitante ao fluxo correto —
   * cliente existente (registrar senha) ou novo cliente (solicitação de
   * análise comercial).
   */
  const handleContinuar = () => {
    if (!verificacao) return;
    if (verificacao.resultado === "existente") {
      const hit = verificacao.customer;
      setExistingCustomer(hit ?? null);
      setForm((prev) => ({
        ...prev,
        razaoSocial: prev.razaoSocial || hit?.nome || "",
        nomeFantasia: prev.nomeFantasia || hit?.nome || "",
        telefone: prev.telefone || hit?.telefone || "",
        email: prev.email || hit?.email || "",
      }));
      // Cliente já cadastrado: vai para a ativação (criar senha com
      // confirmação de identidade pelo contato já verificado).
      setAtivacao({
        cnpj: form.cnpj,
        nome: hit?.nome ?? null,
        email: hit?.email ?? null,
        telefone: hit?.telefone ?? null,
      });
      // A partir de agora a tela é a de ativação (senha + código).
      setVerificacao(null);
      setSignupStage("form");
      setFeedback(null);
      return;
    }
    setAtivacao(null);
    setExistingCustomer(null);
    // Visitante SEM cadastro na distribuidora: vai para o FORMULÁRIO DE
    // SOLICITAÇÃO COMERCIAL (dados completos para análise da equipe).
    setSignupStage("solicitacao");
    setFeedback({
      tipo: "info",
      texto:
        "Preencha seus dados para que nossa equipe comercial possa analisar sua solicitação.",
    });
  };

  const doSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setFeedback(null);
    // O usuário pode ter digitado o documento no quadro "Ainda não é
    // nosso cliente?" (CPF/CNPJ) e clicado em "Entrar" sem preencher o
    // campo "Usuário": nesse caso usamos o documento (ou o rascunho salvo)
    // como identificador, senão o servidor responderia apenas "informe o
    // seu e-mail (ou o CNPJ já cadastrado)".
    const usuario = (
      form.loginUser ||
      form.email ||
      cnpjDigits(form.cnpj) ||
      cnpjDigits(readCnpjSalvo())
    ).trim();
    let emailLogin = usuario;
    if (!usuario.includes("@")) {
      const resolvido = await resolverEmailLogin(usuario);
      if (resolvido) {
        emailLogin = resolvido;
        setForm((prev) => ({ ...prev, email: resolvido }));
      }
      // Sem e-mail resolvido (documento ainda não espelhado no cadastro ou
      // login por e-mail desativado): NÃO abortamos aqui — o servidor
      // resolve o cliente dentro da distribuidora e devolve a sessão.
    }

    let error: { message: string } | null = null;
    if (emailLogin.includes("@")) {
      const resposta = await supabase.auth.signInWithPassword({
        email: emailLogin,
        password: form.senha,
      });
      error = resposta.error ?? null;
    }

    // Fallback no SERVIDOR: o Auth pode recusar o login por e-mail e o
    // visitante pode ter digitado o CNPJ/CPF. No servidor a sessão é criada
    // com a service role, sempre dentro da distribuidora da loja.
    let mensagemDoServidor: string | null = null;
    let entrouNoServidor = false;
    if (error || !emailLogin.includes("@")) {
      try {
        const servidor = await signInServer({
          data: { companyId, identifier: usuario, password: form.senha },
        });
        if (servidor?.ok && servidor.accessToken) {
          await supabase.auth.setSession({
            access_token: servidor.accessToken,
            refresh_token: servidor.refreshToken ?? "",
          });
          entrouNoServidor = true;
          const confirmedEmail = servidor.email;
          if (confirmedEmail) {
            setForm((prev) => ({ ...prev, email: confirmedEmail }));
          }
        } else {
          mensagemDoServidor = servidor?.mensagem ?? null;
        }
      } catch (e) {
        console.error("[store] login via servidor:", e);
        // Mensagem do servidor tem prioridade sobre a do navegador: o
        // aviso de "login por e-mail desativado" do Auth é enganoso,
        // porque o login por e-mail/CNPJ funciona pelo servidor.
        mensagemDoServidor =
          "Não foi possível confirmar seu acesso agora. Tente novamente em instantes ou fale com a distribuidora.";
      }
    }
    setAuthBusy(false);
    if (entrouNoServidor) {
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
          "Você entrou na sua conta, mas ainda não tem vínculo com esta loja. Abaixo, preencha o CNPJ e envie o pedido (os dados digitados foram mantidos).",
      });
      return;
    }
    if (error || mensagemDoServidor) {
      // O servidor é a fonte de verdade do login da loja: a mensagem dele
      // tem prioridade sobre a tradução do erro do Auth (que costuma
      // avisar que o login por e-mail está desativado, mesmo funcionando).
      const texto = mensagemDoServidor ?? translateAuthError(error?.message ?? "");
      // Mesmo sem conseguir entrar, o pedido de acesso não pode se
      // perder: gravamos o pedido no servidor (que identifica a conta pelo
      // e-mail) para que ele apareça na aba “Lojistas” do CRM.
      const registrado = await registrarPedidoComDados();
      if (registrado) {
        setFeedback({
          tipo: "info",
          texto:
            "Não foi possível entrar com esses dados, mas seu pedido de acesso foi enviado. A distribuidora já pode visualizá-lo na aba “Lojistas” do CRM e liberar o acesso quando quiser.",
        });
        return;
      }
      // RESERVA: o pedido também pode ser gravado na fila por CNPJ
      // (`acessos_loja`), que é lida pela aba "Lojistas" do CRM. Sem
      // esta reserva o lojista ficava sem NENHUM registro no CRM.
      const cnpjReserva = cnpjDigits(form.cnpj) || cnpjDigits(readCnpjSalvo());
      if (cnpjReserva && form.email.trim()) {
        const fallback = await submitStoreAccessRequest(supabase, {
          companyId,
          cnpj: form.cnpj || cnpjReserva,
          razaoSocial: form.razaoSocial.trim() || form.nomeFantasia.trim() || form.email.trim(),
          nomeContato: form.nomeFantasia.trim() || form.email.trim(),
          email: form.email.trim(),
          telefone: form.telefone.trim(),
        });
        if (fallback.ok) {
          setVinculo("pendente");
          setFeedback({
            tipo: "info",
            texto:
              "Não foi possível entrar com esses dados, mas seu pedido de acesso foi enviado. A distribuidora já pode visualizá-lo na aba “Lojistas” do CRM e liberar o acesso quando quiser.",
          });
          return;
        }
      }
      setFeedback({
        tipo: "erro",
        texto:
          texto === "Não foi possível concluir agora. Tente novamente em instantes."
            ? "Não foi possível entrar com esses dados. Se você ainda não tem conta nesta loja, volte à aba “Ainda não sou cliente” e envie o pedido: a solicitação de acesso fica registrada na distribuidora mesmo sem o login."
            : texto,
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
    // Entrou na conta, mas ainda NÃO existe vínculo com esta loja.
    // Se os dados do pedido (CNPJ) já estão preenchidos — o caso de quem
    // preencheu o CNPJ na aba de cadastro e depois entrou em "Já sou
    // cliente" — o pedido é registrado AGORA: a sessão autenticada prova
    // a posse do e-mail. Antes, o lojista era apenas mandado para a outra
    // aba e o pedido nunca chegava ao CRM.
    if (isValidCnpj(form.cnpj)) {
      const registrado = await registrarPedidoNaSessao();
      if (registrado) return;
    }

    setFeedback({
      tipo: "info",
      texto:
        "Você entrou na sua conta, mas ainda não tem vínculo com esta loja. Abaixo, preencha o CNPJ e envie o pedido (os dados digitados foram mantidos).",
    });
  };

  /**
   * Registra o pedido de acesso usando a sessão já ativa no navegador
   * (prova de posse do e-mail). Usado depois do login na aba "Já sou
   * cliente" e como reforço no final do cadastro.
   */
  const registrarPedidoNaSessao = async (): Promise<boolean> => {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData?.session?.access_token;
    if (!token) return false;

    const email = (sessionData?.session?.user?.email ?? form.email).trim();
    const cnpj = cnpjDigits(form.cnpj);
    const razaoSocial = form.razaoSocial.trim() || form.nomeFantasia.trim() || email;
    const nomeFantasia = form.nomeFantasia.trim() || razaoSocial;

    try {
      const resultado = await submitRequestServer({
        data: {
          companyId,
          email,
          password: form.senha || "temp-sem-senha",
          name: razaoSocial,
          cnpj,
          razaoSocial,
          nomeFantasia,
          nomeLoja: nomeFantasia,
          nomeContato: nomeFantasia,
          telefone: form.telefone.replace(/\D/g, ""),
        },
      });

      if (!resultado.vinculoRegistrado) return false;

      const status = (await fetchMyLojistaVinculo(supabase, companyId)) ?? "pendente";
      setVinculo(status);
      if (status === "aprovado") {
        setFeedback({
          tipo: "ok",
          texto:
            "Acesso liberado! O CNPJ da sua loja já está aprovado nesta distribuidora, então os preços já estão disponíveis nesta página.",
        });
        toast.success("Acesso liberado");
        return true;
      }
      setFeedback({
        tipo: "ok",
        texto:
          "Pedido de acesso enviado! A distribuidora vai analisar o seu cadastro e, assim que aprovar, os preços aparecem nesta mesma página.",
      });
      toast.success("Pedido de acesso enviado");
      return true;
    } catch (e) {
      console.error("[store] registro do pedido com sessão:", e);
      return false;
    }
  };

  /**
   * Registra o pedido de acesso a partir dos dados digitados no formulário,
   * SEM depender de sessão do navegador. É o caminho que garante que todo
   * pedido chegue à aba "Lojistas" do CRM — inclusive quando o lojista já
   * tem conta (e por isso não consegue entrar, ou digita a senha errada).
   */
  /** Lê o CNPJ salvo no navegador (digitado numa visita anterior). */
  const readCnpjSalvo = (): string => {
    try {
      return window.localStorage.getItem("uvendedor:lojista:cnpj") ?? "";
    } catch {
      return "";
    }
  };

  const registrarPedidoComDados = async (): Promise<boolean> => {
    const email = form.email.trim();
    // O CNPJ pode ter sido digitado na aba de cadastro (ou numa visita
    // anterior ao diálogo): usamos o rascunho salvo para que o pedido
    // NUNCA se perca por falta do CNPJ no formulário.
    const cnpjSalvo = readCnpjSalvo();
    const cnpj = cnpjDigits(form.cnpj) || cnpjDigits(cnpjSalvo);
    if (!email || !isValidCnpj(cnpj)) return false;

    const razaoSocial = form.razaoSocial.trim() || form.nomeFantasia.trim() || email;
    const nomeFantasia = form.nomeFantasia.trim() || razaoSocial;

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const resultado = await submitRequestServer({
        data: {
          companyId,
          email,
          password: form.senha || "temp-sem-senha",
          name: razaoSocial,
          cnpj,
          razaoSocial,
          nomeFantasia,
          nomeLoja: nomeFantasia,
          nomeContato: nomeFantasia,
          telefone: form.telefone.replace(/\D/g, ""),
        },
      });
      if (!resultado.vinculoRegistrado) return false;
      if (resultado.accessToken && resultado.refreshToken) {
        await supabase.auth.setSession({
          access_token: resultado.accessToken,
          refresh_token: resultado.refreshToken,
        });
      }
      const status = (await fetchMyLojistaVinculo(supabase, companyId)) ?? "pendente";
      setVinculo(status);
      return true;
    } catch (e) {
      console.error("[store] registro do pedido sem sessão:", e);
      return false;
    }
  };

  const doSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!isValidCnpj(form.cnpj)) {
      setFeedback({ tipo: "erro", texto: "Informe um CNPJ válido." });
      return;
    }
    if (!existingCustomer && (!form.razaoSocial.trim() || !form.nomeFantasia.trim())) {
      setFeedback({ tipo: "erro", texto: "Preencha a razão social e o nome de fantasia." });
      return;
    }
    if (!form.email.trim() || !form.senha) {
      setFeedback({ tipo: "erro", texto: "Informe o e-mail e a senha da conta." });
      return;
    }

    setSubmitting(true);
    try {
      const cnpj = cnpjDigits(form.cnpj);
      // Guarda o CNPJ digitado pelo lojista: ao voltar pela aba "Já sou
      // cliente", o pedido é registrado mesmo sem repetir o CNPJ.
      try {
        window.localStorage.setItem("uvendedor:lojista:cnpj", form.cnpj);
      } catch {
        /* armazenamento indisponível: o fluxo segue normalmente */
      }
      const email = form.email.trim();
      const razaoSocial = form.razaoSocial.trim();
      const nomeFantasia = form.nomeFantasia.trim();
      const telefone = form.telefone.replace(/\D/g, "");

      const { data: sessionData } = await supabase.auth.getSession();

      // 1) Pedido gravado NO SERVIDOR — a ÚNICA fonte que a aba "Lojistas"
      //    do CRM lê (`distribuidor_lojistas`). O caminho do servidor vale
      //    tanto para a conta nova quanto para quem JÁ ESTAVA autenticado:
      //    antes, quem já tinha conta registrava o pedido por uma RPC do
      //    navegador e o pedido podia não aparecer na fila do CRM.
      try {
        const resultado = await submitRequestServer({
          data: {
            companyId,
            email,
            password: form.senha,
            name: razaoSocial,
            cnpj,
            razaoSocial,
            nomeFantasia,
            nomeLoja: nomeFantasia,
            nomeContato: nomeFantasia,
            telefone,
          },
        });

        if (resultado.vinculoRegistrado) {
          // Aplica a sessão devolvida pelo servidor: a vitrine passa a
          // reagir (os preços são reidratados quando o acesso for aprovado).
          if (resultado.accessToken && resultado.refreshToken) {
            await supabase.auth.setSession({
              access_token: resultado.accessToken,
              refresh_token: resultado.refreshToken,
            });
          }
          setSubmitting(false);
          if (resultado.precisaConfirmarEmail) {
            setVinculo("pendente");
            setFeedback({
              tipo: "ok",
              texto:
                "Pedido registrado. Confirme o e-mail recebido e depois entre na aba “Já sou cliente”; a liberação dos preços continua sujeita à análise da distribuidora.",
            });
            toast.success("Confirme seu e-mail para continuar");
            return;
          }
          const status = (await fetchMyLojistaVinculo(supabase, companyId)) ?? "pendente";
          setVinculo(status);
          if (status === "aprovado") {
            setFeedback({
              tipo: "ok",
              texto:
                "Acesso liberado! O CNPJ da sua loja já está aprovado nesta distribuidora, então os preços já estão disponíveis nesta página.",
            });
            toast.success("Acesso liberado");
            return;
          }
          setFeedback({
            tipo: "ok",
            texto:
              "Pedido de acesso enviado! A distribuidora vai analisar o seu cadastro e, assim que aprovar, os preços aparecem nesta mesma página.",
          });
          toast.success("Pedido de acesso enviado");
          return;
        }

        // Não gravou e o lojista ainda não tem sessão: ou a conta já existe
        // com outra senha, ou a gravação falhou.
        if (!sessionData?.session) {
          setSubmitting(false);
          setFeedback({
            tipo: "erro",
            texto:
              resultado.motivo === "falha_gravacao"
                ? "Não foi possível registrar o seu pedido agora. Tente novamente em instantes."
                : "Já existe uma conta com este e-mail. Entre na aba “Já sou cliente” com a sua senha e depois solicite o acesso a esta loja.",
          });
          if (resultado.motivo !== "falha_gravacao") setFeedback({
            tipo: "info",
            texto:
              "Já existe uma conta com este e-mail. Entre com o seu usuário e senha acima e, se o acesso ainda não estiver liberado, solicite-o novamente.",
          });
          return;
        }
      } catch (e) {
        console.error("[store] pedido de acesso (servidor):", e);
        if (!sessionData?.session) {
          setSubmitting(false);
          setFeedback({
            tipo: "erro",
            texto: "Não foi possível enviar o pedido agora. Tente novamente em instantes.",
          });
          return;
        }
        // Com sessão ativa, cai no caminho do navegador (passo 2).
      }

      // 2) Registra o vínculo com a distribuidora (status `pendente`).
      const outcome = await solicitarLojistaVinculoDetalhado(supabase, {
        distribuidorId: companyId,
        nomeLoja: nomeFantasia,
        razaoSocial,
        nomeFantasia,
        cnpj,
        telefone,
      });
      setSubmitting(false);
      if (!outcome.ok) {
        // A estrutura de vínculos ainda não está disponível neste banco:
        // usa a fila de pedidos de acesso por CNPJ (já aplicada).
        if (outcome.indisponivel) {
          const fallback = await submitStoreAccessRequest(supabase, {
            companyId,
            cnpj: form.cnpj,
            razaoSocial,
            nomeContato: nomeFantasia,
            email,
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
      // O CNPJ já pode estar aprovado nesta distribuidora: nesse caso o
      // vínculo nasce aprovado e os preços aparecem de imediato.
      if (outcome.status === "aprovado") {
        setVinculo("aprovado");
        setFeedback({
          tipo: "ok",
          texto:
            "Acesso liberado! O CNPJ da sua loja já está aprovado nesta distribuidora, então os preços já estão disponíveis nesta página.",
        });
        toast.success("Acesso liberado");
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
    withEyeToggle = false,
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-sm">
        {label}
      </Label>
      <div className="relative">
        <Input
          id={id}
          type={withEyeToggle && !showPassword ? "password" : type}
          inputMode={inputMode}
          autoComplete={autoComplete}
          className={cn("h-11 w-full text-base", withEyeToggle && "pr-11")}
          placeholder={placeholder}
          value={form[key]}
          onChange={(e) => {
            const raw = e.target.value;
            setForm((prev) => ({
              ...prev,
              [key]:
                key === "cnpj"
                  ? maskDocumento(raw)
                  : key === "telefone"
                    ? formatPhone(raw)
                    : raw,
            }));
            if (feedback?.tipo === "erro") setFeedback(null);
            // Ao trocar o documento, a verificação anterior deixa de valer.
            if (key === "cnpj") {
              setExistingCustomer(null);
              setVerificacao(null);
              setSignupStage("cnpj");
            }
          }}
          required={required}
        />
        {withEyeToggle ? (
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-2 text-muted-foreground transition hover:text-foreground"
            aria-label={showPassword ? "Ocultar senha" : "Ver senha"}
            title={showPassword ? "Ocultar senha" : "Ver senha"}
          >
            {showPassword ? (
              <EyeOff className="h-4 w-4" aria-hidden />
            ) : (
              <Eye className="h-4 w-4" aria-hidden />
            )}
          </button>
        ) : null}
      </div>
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
    const status = combineStatus(vinculo, legacyStatus);
    if (status === "aprovado") {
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
    if (status === "bloqueado") {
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

  const membersOnlyAlert = () => {
    const status = combineStatus(vinculo, legacyStatus);
    if (status === "aprovado" || status === "bloqueado") return null;

    return (
      <div className="space-y-3 text-center">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-yellow-100 text-yellow-600">
          <Crown className="h-6 w-6" aria-hidden />
        </div>
        <p className="text-base font-semibold text-foreground">Este é um conteúdo exclusivo para membros!</p>
        <p className="text-sm text-gray-900">
          Cadastre-se para se tornar um membro e ganhe acesso imediato
        </p>
        <Button
          type="button"
          className="w-full bg-emerald-600 text-white hover:bg-emerald-700"
          onClick={() => {
            const el = document.getElementById("store-auth-cnpj");
            if (el) {
              el.scrollIntoView({ behavior: "smooth", block: "center" });
              el.focus();
            }
          }}
        >
          CADASTRAR AGORA
        </Button>
        <button
          type="button"
          className="text-sm font-medium text-gray-900 underline underline-offset-4 hover:underline"
          onClick={() => {
            const el = document.getElementById("store-auth-login-user");
            if (el) {
              el.scrollIntoView({ behavior: "smooth", block: "center" });
              el.focus();
            }
          }}
        >
          Já possui uma conta? Faça Login
        </button>
      </div>
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[92vh] w-[94vw] max-w-[calc(100vw-1rem)] overflow-y-auto p-4 sm:w-[min(92vw,860px)] sm:max-w-[860px] sm:p-6"
        style={primaryColor ? { borderTop: `4px solid ${primaryColor}` } : undefined}
      >
        {/* Identidade da DISTRIBUIDORA (white-label): logo, nome e cor
            primária. Nenhuma marca do uVendedor aparece aqui. */}
        <DialogHeader className="space-y-3">
          <div className="flex items-center justify-center gap-2">
            {logoUrl ? (
              <img src={logoUrl} alt={companyName} className="h-10 w-10 shrink-0 rounded object-contain" />
            ) : null}
            <span
              className="truncate text-sm font-medium text-muted-foreground"
              style={primaryColor ? { color: primaryColor } : undefined}
            >
              {companyName}
            </span>
          </div>
        </DialogHeader>

        {signedIn === null ? (
          <p className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Verificando a sua sessão…
          </p>
        ) : (
          <div className="mt-4 space-y-5">
            {statusPanel() ?? (
              !signupOnly && productName && initialTab !== "signin" ? (
                membersOnlyAlert()
              ) : (
                <div className={signupOnly ? "grid gap-5" : "grid gap-5 sm:grid-cols-2 sm:gap-0"}>
              <div className={signupOnly ? "hidden" : "space-y-4 sm:border-r sm:border-border sm:pr-6"}>
                <div className="space-y-1 text-center sm:text-left">
                  <DialogTitle className="text-xl font-semibold text-foreground sm:text-2xl">
                    Bem-vindo de volta
                  </DialogTitle>
                  <DialogDescription className="text-sm">
                    Acesse sua conta para continuar comprando
                    {productName ? (
                      <>
                        {" "}
                        e ver os preços de <strong className="text-foreground">{productName}</strong>.
                      </>
                    ) : (
                      "."
                    )}
                  </DialogDescription>
                </div>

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
                  <form onSubmit={doSignIn} className="space-y-4">
                    {field(
                      "store-auth-login-user",
                      "E-mail ou CNPJ",
                      "loginUser",
                      "Digite seu e-mail ou CNPJ",
                      "text",
                      "text",
                      "username",
                    )}
                    {field(
                      "store-auth-login-password",
                      "Senha",
                      "senha",
                      "Digite sua senha",
                      "password",
                      undefined,
                      "current-password",
                      true,
                      true,
                    )}
                    <div className="text-right">
                      <button
                        type="button"
                        onClick={handleEsqueceuSenha}
                        className="text-sm font-medium text-primary underline-offset-4 hover:underline"
                      >
                        Esqueceu sua senha?
                      </button>
                    </div>
                    {feedbackBox}
                    <Button
                      type="submit"
                      className="w-full bg-destructive text-destructive-foreground shadow hover:bg-destructive/90"
                      disabled={authBusy}
                    >
                      {authBusy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                      {authBusy ? "Entrando…" : "Entrar"}
                    </Button>
                  </form>
                )}
              </div>

              <div className={cn("space-y-3 rounded-xl border border-border bg-muted/30 p-4", !signupOnly && "sm:ml-6")}>
                <div className="space-y-1">
                  {signupOnly ? null : (
                    <p className="text-sm font-semibold text-foreground">
                      Ainda não é nosso cliente?
                    </p>
                  )}
                  <p className="text-sm text-muted-foreground">
                    Preencha seu CNPJ e solicite uma análise comercial. A {companyName} analisa o
                    pedido e, assim que aprovar o seu acesso, os preços aparecem nesta mesma página.
                  </p>
                </div>
                {field(
                  "store-auth-cnpj",
                  "CNPJ",
                  "cnpj",
                  "00.000.000/0000-00",
                  "text",
                  "text",
                  "off",
                )}
                {lookupBusy && !existingCustomer ? (
                  <p className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Verificando o cadastro…
                  </p>
                ) : null}
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  onClick={() => void handleVerificar()}
                  disabled={lookupBusy}
                >
                  {lookupBusy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                  {lookupBusy ? "Verificando…" : "Verificar"}
                </Button>
                {verificacao ? (
                  verificacao.resultado === "existente" ? (
                    <div className="space-y-3">
                      <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                        <span>
                          Identificamos que você já possui cadastro em nossa distribuidora!
                          Confira ou corrija os seus dados abaixo e crie a senha de acesso à loja
                          virtual.
                        </span>
                      </div>
                      <div id="store-activation-panel">
                        {ativacao ? (
                          <StoreCustomerActivation
                            companyId={companyId}
                            companyName={companyName}
                            cnpj={ativacao.cnpj}
                            nome={ativacao.nome}
                            email={ativacao.email}
                            telefone={ativacao.telefone ?? null}
                            onBack={() => {
                              setAtivacao(null);
                              setVerificacao(null);
                            }}
                            onSuccess={async (acesso) => {
                              // Pedido registrado: a sessão já foi aberta no navegador
                              // (quando possível) e o acesso fica pendente de aprovação.
                              setAtivacao(null);
                              setVerificacao(null);
                              setExistingCustomer(null);
                              setSignupStage("cnpj");
                              setFeedback({
                                tipo: "ok",
                                texto:
                                  acesso?.mensagem ??
                                  `Seu cadastro foi recebido pela ${companyName}. Aguarde a aprovação e o retorno pelo WhatsApp informado.`,
                              });
                              const status = await loadVinculo();
                              if (status === "aprovado") {
                                toast.success("Bem-vindo de volta!");
                                await handleApproved();
                              }
                            }}
                          />
                        ) : null}
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-foreground">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                      <div className="space-y-2">
                        <span>
                          Não encontramos seu cadastro em nossa base. Você poderá solicitar uma
                          análise comercial para se tornar nosso cliente.
                        </span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="w-full"
                          onClick={handleContinuar}
                        >
                          Continuar
                        </Button>
                      </div>
                    </div>
                  )
                ) : null}
                {/* No modo só-cadastro a coluna de login fica oculta, então o
                    retorno do pedido (aprovado/pendente/erro) aparece aqui. */}
                {signupOnly ? feedbackBox : null}
              </div>
            </div>
              )
            )}

              {!ativacao && signupStage === "solicitacao" ? (
                <div className="space-y-3">
                  <StoreCommercialRequestForm
                    companyId={companyId}
                    companyName={companyName}
                    cnpjInicial={form.cnpj}
                    onCancel={() => setSignupStage("cnpj")}
                  />
                  <button
                    type="button"
                    onClick={() => setSignupStage("form")}
                    className="w-full text-center text-sm font-medium text-primary underline-offset-4 hover:underline"
                  >
                    Já tenho conta: quero solicitar o acesso com e-mail e senha
                  </button>
                </div>
              ) : null}

              {!ativacao && signupStage === "form" ? (
                <form onSubmit={doSubmitRequest} className="space-y-3">
                    {existingCustomer ? (
                      <StoreExistingCustomerAlert
                        nome={existingCustomer.nome}
                        email={existingCustomer.email}
                      />
                    ) : null}
                    {field(
                      "store-auth-razao-social",
                      "Razão social",
                      "razaoSocial",
                      "Razão social da empresa",
                    )}
                    {field(
                      "store-auth-nome-fantasia",
                      "Nome de fantasia",
                      "nomeFantasia",
                      "Como a sua loja aparece na vitrine",
                    )}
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
              ) : null}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
