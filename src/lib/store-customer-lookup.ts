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

import { normalizarDocumento } from "@/lib/store-document-validation";

export type StoreCustomerHit = {
  /** Id do cliente encontrado (quando a linha tem id). */
  id?: string | null;
  /** E-mail cadastrado do cliente (para preencher o login). */
  email: string | null;
  /** Nome/razão social do cliente. */
  nome: string | null;
  /** Telefone/WhatsApp cadastrado. */
  telefone: string | null;
  /** Endereço já cadastrado (quando houver). */
  endereco?: string | null;
  /** Cidade já cadastrada (quando houver). */
  cidade?: string | null;
  /** Estado já cadastrado (quando houver). */
  estado?: string | null;
};

/** Mantém apenas os dígitos do documento (CPF/CNPJ). */
export const onlyDocumentDigits = (value: string): string => normalizarDocumento(value);

const CNPJ_FIELDS = [
  "cnpj",
  "cnpj_cpf",
  "cpf_cnpj",
  "cnpjcpf",
  "cpfcnpj",
  "cnpj_cpf_documento",
  "documento_cpf_cnpj",
  "documento",
  "document",
  "doc",
  "cpf",
  "cpf_cnpj",
  "numero_documento",
  "numerodocumento",
  "documento_fiscal",
  "doc_fiscal",
];

/**
 * Campos que nunca devem ser lidos como documento no fallback genérico
 * (ids, telefones, CEP, inscrição estadual etc.): um telefone com DDD tem
 * 11 dígitos e poderia ser confundido com um CPF.
 */
const CAMPOS_NAO_DOCUMENTO = /(^id$|^id_|_id$|telefone|phone|celular|whatsapp|fone|^tel$|_tel|tel_|cep|postal|inscri|^ie$|^rg$|placa|ncm|ean|barcode|codigo|code|numero$|number$|sequencial|matricula|conta|agencia)/;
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
const ADDRESS_FIELDS = ["endereco", "address", "logradouro", "rua"];
const CITY_FIELDS = ["cidade", "city", "municipio"];
const STATE_FIELDS = ["estado", "uf", "state"];
const COMPANY_FIELDS = [
  "company_id",
  "empresa_id",
  "companyid",
  "empresaid",
  "id_empresa",
  "distribuidora_id",
  "distribuidor_id",
  "owner_company_id",
];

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
/** Converte um hit a partir da linha encontrada. */
function montarHit(row: Record<string, unknown>): StoreCustomerHit {
  return {
    id: (row.id as string | undefined) ?? null,
    email: (pick(row, EMAIL_FIELDS) as string | null) ?? null,
    nome: (pick(row, NAME_FIELDS) as string | null) ?? null,
    telefone: (pick(row, PHONE_FIELDS) as string | null) ?? null,
    endereco: (pick(row, ADDRESS_FIELDS) as string | null) ?? null,
    cidade: (pick(row, CITY_FIELDS) as string | null) ?? null,
    estado: (pick(row, STATE_FIELDS) as string | null) ?? null,
  };
}

/** Documento (11 ou 14 dígitos) contido em um valor simples. */
function documentoDeValor(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const digits = onlyDocumentDigits(String(value));
  if (digits.length !== 11 && digits.length !== 14) return null;
  return digits;
}

/**
 * Fallback: procura o documento em qualquer campo de texto da linha (inclusive
 * dentro de colunas jsonb), ignorando ids, telefones, CEP etc. Serve para
 * bases cujo CRM guarda o CNPJ/CPF com um nome de coluna não previsto.
 */
function linhaContemDocumento(
  row: Record<string, unknown>,
  digits: string,
  depth = 0,
): boolean {
  if (depth > 3) return false;
  for (const [key, value] of Object.entries(row)) {
    const chave = key.toLowerCase();
    if (depth === 0 && CAMPOS_NAO_DOCUMENTO.test(chave)) continue;
    if (value !== null && typeof value === "object") {
      if (Array.isArray(value)) {
        for (const item of value) {
          if (item !== null && typeof item === "object") {
            if (linhaContemDocumento(item as Record<string, unknown>, digits, depth + 1)) {
              return true;
            }
          } else if (documentoDeValor(item) === digits) {
            return true;
          }
        }
      } else if (linhaContemDocumento(value as Record<string, unknown>, digits, depth + 1)) {
        return true;
      }
      continue;
    }
    if (documentoDeValor(value) === digits) return true;
  }
  return false;
}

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
      return montarHit(row);
    }
  }
  // Fallback: coluna de documento com nome diferente do padrão.
  for (const row of rows) {
    if (linhaContemDocumento(row, digits)) return montarHit(row);
  }
  return null;
}

/** Mantém apenas as linhas da distribuidora informada (quando a coluna existe). */
export function filterByCompany(
  rows: Record<string, unknown>[],
  companyId: string,
): Record<string, unknown>[] {
  if (!companyId) return rows;
  // Descobre se a tabela tem alguma coluna de empresa/distribuidora.
  const temColunaDeEmpresa = rows.some((row) =>
    COMPANY_FIELDS.some((field) => row[field] !== undefined && row[field] !== null),
  );
  if (!temColunaDeEmpresa) {
    // A tabela não diferencia distribuidoras: não há como provar que a
    // linha pertence a esta distribuidora, então nada é devolvido
    // (evita expor clientes de outras empresas).
    return [];
  }
  // Mantém apenas as linhas da distribuidora informada. Linhas sem a
  // coluna preenchida são descartadas (não dá para provar a titularidade).
  return rows.filter((row) => {
    for (const field of COMPANY_FIELDS) {
      const value = row[field];
      if (value === undefined || value === null) continue;
      return String(value) === companyId;
    }
    return false;
  });
}
