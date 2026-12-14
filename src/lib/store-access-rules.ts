/**
 * REGRAS PUAS DO PROCESSO DE ACESSO À LOJA VIRTUAL PRIVADA.
 *
 * Este módulo concentra as decisões do fluxo (validar documento, decidir
 * entre "cliente existente" e "novo cliente", exigir senha forte,
 * confirmar identidade e checar o escopo da distribuidora) em funções
 * sem acesso ao banco. Assim o mesmo comportamento é usado:
 *  - na tela de login/ativação (cliente);
 *  - no servidor (validação final antes de gravar);
 *  - nos testes automatizados.
 *
 * Nenhuma função aqui grava ou altera dados: apenas decide.
 */

import {
  ehCpf,
  ehCnpj,
  normalizarDocumento,
  validarDocumento,
} from "@/lib/store-document-validation";
import {
  maskDocumentoParcial,
  validatePasswordConfirmation,
  validateStorePassword,
} from "@/lib/store-customer-activation.rules";

export { maskDocumentoParcial, validatePasswordConfirmation, validateStorePassword };

/** Resultado da verificação do documento informado pelo visitante. */
export type DocumentoVerificado =
  | { ok: true; tipo: "cpf" | "cnpj"; digitos: string; mascarado: string }
  | { ok: false; mensagem: string };

/**
 * Cenário 5 — valida o documento informado (CPF ou CNPJ), normalizando
 * pontos, barras, traços e outros caracteres não numéricos.
 */
export function verificarDocumento(valor: string): DocumentoVerificado {
  const digitos = normalizarDocumento(valor);
  if (!digitos) return { ok: false, mensagem: "Informe o CPF ou CNPJ." };
  if (digitos.length !== 11 && digitos.length !== 14) {
    return { ok: false, mensagem: "CPF ou CNPJ inválido." };
  }
  const problema = validarDocumento(digitos);
  if (problema) return { ok: false, mensagem: problema };
  const tipo = digitos.length === 11 ? ("cpf" as const) : ("cnpj" as const);
  return {
    ok: true,
    tipo,
    digitos,
    mascarado: maskDocumentoParcial(digitos),
  };
}

/** `true` quando o documento informado é um CPF válido. */
export function documentoEhCpf(valor: string): boolean {
  return ehCpf(valor);
}

/** `true` quando o documento informado é um CNPJ válido. */
export function documentoEhCnpj(valor: string): boolean {
  return ehCnpj(valor);
}

/** Destino do fluxo após a identificação do documento. */
export type DestinoAcesso = "ativacao" | "solicitacao";

/**
 * Cenários 1 e 2 — decide o destino do visitante a partir do resultado da
 * consulta de cadastro:
 *  - cliente encontrado na distribuidora → ativação (criar senha);
 *  - cliente não encontrado → solicitação de análise comercial.
 *
 * `clienteEncontrado` é o resultado devolvido pela consulta de cadastro
 * (servidor). A decisão aqui é pura, para poder ser testada isoladamente.
 */
export function decidirDestinoAcesso(clienteEncontrado: boolean): DestinoAcesso {
  return clienteEncontrado ? "ativacao" : "solicitacao";
}

/** Etapas da ativação de conta (Cenário 1). */
export type EtapaAtivacao = "documento" | "codigo" | "senha" | "concluido";

/**
 * Cenário 1 — valida a senha e a confirmação informadas na ativação.
 * Devolve a mensagem de erro ou `null` quando está tudo certo.
 */
export function validarSenhaAtivacao(
  senha: string,
  confirmacao: string,
): string | null {
  return validateStorePassword(senha) ?? validatePasswordConfirmation(senha, confirmacao);
}

/**
 * Cenário 5 — campos obrigatórios do formulário de solicitação comercial.
 * Devolve a lista de campos ausentes (vazia quando tudo foi preenchido).
 */
export function camposObrigatoriosVazios(campos: Record<string, string>): string[] {
  const obrigatorios = [
    "tipoPessoa",
    "documento",
    "nome",
    "nomeResponsavel",
    "telefone",
    "email",
    "cep",
    "cidade",
    "endereco",
  ];
  return obrigatorios.filter((campo) => !String(campos[campo] ?? "").trim());
}

/**
 * Cenário 4 — segurança multiempresa: uma linha de dados só vale se
 * pertence à distribuidora acessada. Sem o identificador da distribuidora
 * (ou com identificador divergente) a linha é descartada.
 */
export function linhaPertenceADistribuidora(
  linha: Record<string, unknown>,
  empresaAcessada: string,
  camposDeEmpresa: string[] = ["company_id", "empresa_id", "distribuidora_id"],
): boolean {
  if (!empresaAcessada) return false;
  for (const campo of camposDeEmpresa) {
    const valor = linha[campo];
    if (valor === undefined || valor === null) continue;
    return String(valor) === empresaAcessada;
  }
  // Sem coluna de empresa não dá para provar a titularidade: descarta.
  return false;
}
