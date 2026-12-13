import { CheckCircle2, ShieldAlert } from "lucide-react";
import type { StoreCustomerHit } from "@/lib/store-customer-lookup";

export type StoreExistingCustomerAlertProps = {
  /** Cliente já cadastrado na distribuidora (mesmo CNPJ/CPF). */
  customer: StoreCustomerHit;
};

/**
 * Aviso exibido no pedido de acesso da loja virtual quando o CNPJ/CPF
 * digitado JÁ está cadastrado como cliente da distribuidora.
 *
 * Nesse caso o lojista não precisa preencher os dados da empresa: basta
 * registrar a senha da conta para concluir o pedido.
 */
export function StoreExistingCustomerAlert({ customer }: StoreExistingCustomerAlertProps) {
  return (
    <div
      role="status"
      className="flex items-start gap-2 rounded-lg border border-[#B7E4C7] bg-[#E8F8EE] p-3 text-sm text-[#0F6B37]"
    >
      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div className="space-y-1">
        <p className="font-semibold">Você já possui cadastro nesta distribuidora.</p>
        <p className="text-[#0F6B37]/90">
          Encontramos o cliente <strong>{customer.nome || "cadastrado"}</strong> com este CNPJ/CPF.
          Você só precisa registrar a senha da sua conta para concluir o pedido de acesso.
        </p>
        {customer.email ? (
          <p className="flex items-center gap-1 text-xs text-[#0F6B37]/80">
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden />
            E-mail no cadastro: {customer.email}
            {customer.telefone ? ` · Telefone: ${customer.telefone}` : ""}
          </p>
        ) : null}
      </div>
    </div>
  );
}
