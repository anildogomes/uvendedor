import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, Loader2, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { submitCommercialRequest } from "@/lib/store-commercial-request.functions";

/**
 * Formulário de solicitação de cadastro comercial para visitantes que
 * ainda não são clientes da distribuidora da loja virtual.
 */

type TipoPessoa = "fisica" | "juridica";

type Dados = {
  tipoPessoa: TipoPessoa;
  cnpj: string;
  razaoSocial: string;
  nomeFantasia: string;
  nomeResponsavel: string;
  telefone: string;
  email: string;
  cep: string;
  estado: string;
  cidade: string;
  bairro: string;
  endereco: string;
  numero: string;
  complemento: string;
};

const vazio: Dados = {
  tipoPessoa: "juridica",
  cnpj: "",
  razaoSocial: "",
  nomeFantasia: "",
  nomeResponsavel: "",
  telefone: "",
  email: "",
  cep: "",
  estado: "",
  cidade: "",
  bairro: "",
  endereco: "",
  numero: "",
  complemento: "",
};

/** Máscara automática de CPF/CNPJ conforme a quantidade de dígitos. */
export function maskDocumentoDocumento(valor: string): string {
  const d = valor.replace(/\D/g, "").slice(0, 14);
  if (d.length <= 11) {
    return d
      .replace(/(\d{3})(\d)/, "$1.$2")
      .replace(/(\d{3})(\d{3})/, "$1.$2")
      .replace(/(\d{3})(\d{2})$/, "$1-$2");
  }
  return d
    .replace(/(\d{2})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d)/, "$1/$2")
    .replace(/(\d{4})(\d{2})$/, "$1-$2");
}

export function StoreCommercialRequestForm({
  companyId,
  companyName,
  cnpjInicial,
  onCancel,
}: {
  companyId: string;
  companyName: string;
  cnpjInicial?: string;
  onCancel?: () => void;
}) {
  const [dados, setDados] = useState<Dados>(() => ({
    ...vazio,
    cnpj: cnpjInicial ? maskDocumentoDocumento(cnpjInicial) : "",
  }));
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [enviado, setEnviado] = useState(false);
  const enviarSolicitacao = useServerFn(submitCommercialRequest);

  const set = (chave: keyof Dados, valor: string) => {
    setDados((prev) => ({
      ...prev,
      [chave]:
        chave === "cnpj"
          ? maskDocumentoDocumento(valor)
          : chave === "cep"
            ? valor.replace(/\D/g, "").slice(0, 8).replace(/(\d{5})(\d{3})/, "$1-$2")
            : chave === "telefone"
              ? valor.replace(/\D/g, "").slice(0, 11)
              : valor,
    }));
    setErro(null);
  };

  const validar = (): string | null => {
    const digitos = dados.cnpj.replace(/\D/g, "");
    if (digitos.length !== 11 && digitos.length !== 14)
      return "Informe um CPF ou CNPJ válido.";
    if (!dados.razaoSocial.trim()) return "Informe o nome completo ou razão social.";
    if (!dados.nomeResponsavel.trim()) return "Informe o nome do responsável.";
    if (dados.telefone.replace(/\D/g, "").length < 8) return "Informe o telefone/WhatsApp.";
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(dados.email.trim()))
      return "Informe um e-mail válido.";
    if (dados.cep.replace(/\D/g, "").length !== 8) return "Informe o CEP.";
    if (!dados.estado.trim()) return "Informe o estado.";
    if (!dados.cidade.trim()) return "Informe a cidade.";
    if (!dados.bairro.trim()) return "Informe o bairro.";
    if (!dados.endereco.trim()) return "Informe o endereço.";
    return null;
  };

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    const problema = validar();
    if (problema) {
      setErro(problema);
      return;
    }
    setEnviando(true);
    setErro(null);
    try {
      const resultado: any = await enviarSolicitacao({
        data: {
          companyId,
          tipoPessoa: dados.tipoPessoa,
          cnpj: dados.cnpj,
          razaoSocial: dados.razaoSocial.trim(),
          nomeFantasia: dados.nomeFantasia.trim() || undefined,
          nomeResponsavel: dados.nomeResponsavel.trim(),
          telefone: dados.telefone,
          email: dados.email.trim(),
          cep: dados.cep,
          estado: dados.estado,
          cidade: dados.cidade,
          bairro: dados.bairro,
          endereco: dados.endereco,
          numero: dados.numero,
          complemento: dados.complemento,
        },
      });
      if (!resultado?.ok) {
        setErro(resultado?.mensagem || "Não foi possível enviar sua solicitação agora.");
        return;
      }
      setEnviado(true);
    } catch (err) {
      console.error("[store] envio da solicitação comercial:", err);
      setErro("Não foi possível enviar sua solicitação agora. Tente novamente em instantes.");
    } finally {
      setEnviando(false);
    }
  };

  if (enviado) {
    return (
      <div className="space-y-3 rounded-xl border border-emerald-700/30 bg-emerald-50 p-4 text-center">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-white text-emerald-700">
          <CheckCircle2 className="h-6 w-6" aria-hidden />
        </div>
        <p className="text-base font-semibold text-emerald-900">Solicitação enviada com sucesso!</p>
        <p className="text-sm text-emerald-900/90">
          Seus dados foram encaminhados para análise comercial. Nossa equipe entrará em contato após
          avaliar sua solicitação.
        </p>
        <p className="text-xs text-emerald-900/70">
          A solicitação fica registrada em {companyName} e ainda não libera os preços da loja.
        </p>
      </div>
    );
  }

  const campo = (
    id: string,
    label: string,
    chave: keyof Dados,
    placeholder: string,
    type = "text",
    required = true,
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-sm">
        {label}
        {required ? <span className="text-destructive"> *</span> : null}
      </Label>
      <Input
        id={id}
        type={type}
        className="h-11 w-full text-base"
        placeholder={placeholder}
        value={dados[chave] as string}
        onChange={(e) => set(chave, e.target.value)}
        required={required}
      />
    </div>
  );

  return (
    <form onSubmit={enviar} className="space-y-4 rounded-xl border border-border bg-muted/30 p-4">
      <div className="space-y-1">
        <p className="text-base font-semibold text-foreground">Solicite seu cadastro</p>
        <p className="text-sm text-muted-foreground">
          Preencha seus dados para que nossa equipe comercial possa analisar sua solicitação.
        </p>
      </div>

      <div className="space-y-1.5">
        <Label className="text-sm">
          Tipo de pessoa<span className="text-destructive"> *</span>
        </Label>
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              ["juridica", "Jurídica"],
              ["fisica", "Física"],
            ] as [TipoPessoa, string][]
          ).map(([valor, rotulo]) => (
            <button
              key={valor}
              type="button"
              onClick={() => setDados((prev) => ({ ...prev, tipoPessoa: valor }))}
              className={
                dados.tipoPessoa === valor
                  ? "h-11 rounded-md border border-primary bg-primary/10 text-sm font-medium text-foreground"
                  : "h-11 rounded-md border border-border bg-white text-sm text-muted-foreground transition hover:border-primary/50"
              }
            >
              {rotulo}
            </button>
          ))}
        </div>
      </div>

      {campo("store-commercial-cnpj", "CPF ou CNPJ", "cnpj", "00.000.000/0000-00")}
      {campo(
        "store-commercial-razao",
        dados.tipoPessoa === "juridica" ? "Razão Social" : "Nome completo",
        "razaoSocial",
        dados.tipoPessoa === "juridica" ? "Razão social da empresa" : "Nome completo",
      )}
      {dados.tipoPessoa === "juridica"
        ? campo(
            "store-commercial-fantasia",
            "Nome fantasia",
            "nomeFantasia",
            "Como a sua loja aparece na vitrine",
            "text",
            false,
          )
        : null}
      {campo(
        "store-commercial-responsavel",
        "Nome do responsável",
        "nomeResponsavel",
        "Quem responde pela loja",
      )}
      {campo(
        "store-commercial-telefone",
        "Telefone/WhatsApp",
        "telefone",
        "(11) 99999-9999",
        "tel",
      )}
      {campo(
        "store-commercial-email",
        "E-mail",
        "email",
        "voce@empresa.com.br",
        "email",
      )}
      {campo("store-commercial-cep", "CEP", "cep", "00000-000")}
      <div className="grid gap-4 sm:grid-cols-2">
        {campo("store-commercial-estado", "Estado", "estado", "SP")}
        {campo("store-commercial-cidade", "Cidade", "cidade", "São Paulo")}
      </div>
      {campo("store-commercial-bairro", "Bairro", "bairro", "Centro")}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="sm:col-span-2">
          {campo("store-commercial-endereco", "Endereço", "endereco", "Rua, avenida…")}
        </div>
        {campo("store-commercial-numero", "Número", "numero", "123", "text", false)}
      </div>
      {campo(
        "store-commercial-complemento",
        "Complemento",
        "complemento",
        "Sala, loja, andar…",
        "text",
        false,
      )}

      {erro ? (
        <p className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>{erro}</span>
        </p>
      ) : null}

      <Button type="submit" className="w-full" disabled={enviando}>
        {enviando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
        {enviando ? "Enviando…" : "Enviar solicitação"}
      </Button>
      {onCancel ? (
        <Button type="button" variant="ghost" className="w-full" onClick={onCancel}>
          Voltar
        </Button>
      ) : null}
    </form>
  );
}
