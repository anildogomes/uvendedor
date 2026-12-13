/**
 * Consulta de cliente já cadastrado na distribuidora (loja virtual privada).
 *
 * Usada no passo "Ainda não é nosso cliente?": quando o lojista digita um
 * CNPJ/CPF que JÁ tem cadastro de cliente na distribuidora, em vez de pedir
 * todos os dados de novo, mostramos o aviso de que ele só precisa registrar
 * a senha.
 *
 * O Helper abaixo é neutro quanto ao nome da tabela/colunas: o CRM pode
 * usar `customers` ou `clientes`, e o documento pode estar em `cnpj`,
 * `cnpj_cpf`, `documento` etc. Se nada for encontrado, devolvemos null e o
 * fluxo segue normalmente.
 */

export type StoreCustomerHit = {
  /** E-mail cadastrado do cliente (para preencher o login). */
  email: string | null;
  /** Nome/razão social do cliente. */
  nome: string | null;
  /** Telefone cadastrado. */
  telefone: string | null;
};

export const onlyDocumentDigits = (value: string): string =>
  String(value ?? "").replace(/\D/g, "");

const CNPJ_FIELDS = ["cnpj", "cnpj_cpf", "cnpjcpf", "documento", "document", "doc", "cpf"];
const EMAIL_FIELDS = ["email", "e_mail", "contato_email", "email_contato"];
const NAME_FIELDS = [
  "nome",
  "name",
  "razao_social",
  "razao_social_cliente",
  "nome_cliente",
  "nome_fantasia",
  "contato_nome",
];
const PHONE_FIELDS = ["telefone", "phone", "celular", "whatsapp", "telefone_contato", "contato_telefone"];
const COMPANY_FIELDS = ["company_id", "empresa_id", "companyid", "empresaid", "id_empresa"];

const pick = (row: Record<string, unknown>, fields: string[]): unknown => {
  for (const field of fields) {
    const value = row[field];
    if (value !== undefined && value !== null && value !== "") return value;
  }
  return null;
};

/**
 * Procura, nas linhas informadas, o cliente cujo documento (CNPJ/CPF)
 * coincide com o digitado.
 */
export function matchCustomerByDocument(
  rows: Record<string, unknown>[],
  document: string,
): StoreCustomerHit | null {
  const digits = onlyDocumentDigits(document);
  if (!digits) return null;
  for (const row of rows) {
    for (const field of CNPJ_FIELDS) {
      const value = row[field];
      if (value === undefined || value === null) continue;
      if (onlyDocumentDigits(String(value)) !== digits) continue;
      return {
        email: (pick(row, EMAIL_FIELDS) as string | null) ?? null,
        nome: (pick(row, NAME_FIELDS) as string | null) ?? null,
        telefone: (pick(row, PHONE_FIELDS) as string | null) ?? null,
      };
    }
  }
  return null;
}

/** Mantém apenas as linhas da distribuidora informada (quando a coluna existe). */
export function filterByCompany(
  rows: Record<string, unknown>[],
  companyId: string,
): Record<string, unknown>[] {
  if (!companyId) return rows;
  const scoped = rows.filter((row) => {
    for (const field of COMPANY_FIELDS) {
      const value = row[field];
      if (value === undefined || value === null) continue;
      return String(value) === companyId;
    }
    return true;
  });
  // Se nenhuma linha tinha a coluna de empresa, devolve todas (o filtro do
  // documento é o que decide).
  return scoped.length ? scoped : rows;
}
