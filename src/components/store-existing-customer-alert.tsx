import { AlertTriangle, CheckCircle2 } from "lucide-react";

export interface StoreExistingCustomerAlertProps {
  /** Nome do cliente já cadastrado na distribuidora (razão social). */
  nome?: string | null;
  /** E-mail já cadastrado (opcional, apenas informativo). */
  email?: string | null;
  /** Documento (CNPJ/CPF) que originou a busca, apenas informativo. */
  documento?: string | null;
  /** Mensagem de erro na busca do cadastro (opcional). */
  erro?: string | null;
}

/**
 * Aviso mostrado no pedido de acesso da loja virtual quando o CNPJ/CPF
 * informado JÁ tem cadastro de cliente na distribuidora: nesse caso o
 * lojista não precisa solicitar a análise comercial — basta registrar
 * a senha para solicitar o acesso à loja.
 */
export function StoreExistingCustomerAlert({
  nome,
  email,
  documento,
  erro,
}: StoreExistingCustomerAlertProps) {
  if (erro) {
    return (
      <div
        role="alert"
        className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
      >
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <span>{erro}</span>
      </div>
    );
  }

  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-900"
    >
      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div className="space-y-1">
        <p className="font-medium">
          Você já possui cadastro nesta distribuidora
          {nome ? ` (${nome})` : ""}
          {documento ? ` — ${documento}` : ""}.
        </p>
        <p>
          Por isso não é preciso solicitar uma nova análise comercial: basta
          registrar a sua senha para solicitar o acesso a esta loja. Os dados
          do seu cadastro já foram preenchidos abaixo
          {email ? ` (${email})` : ""}.
        </p>
      </div>
    </div>
  );
}
