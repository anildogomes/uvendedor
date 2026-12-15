/**
 * Validação de CPF/CNPJ usada nos fluxos da loja virtual privada.
 *
 * Regras puras (sem banco), compartilhadas entre a tela e o servidor para
 * que a validação seja sempre a mesma nos dois lados:
 *  - remove tudo que não for dígito antes de validar;
 *  - aceita apenas 11 dígitos (CPF) ou 14 dígitos (CNPJ);
 *  - confere os dígitos verificadores.
 */

/** Normaliza o documento: remove pontuação, barras, traços e letras. */
export function normalizarDocumento(valor: string): string {
  return String(valor ?? "").replace(/\D/g, "");
}

/** Confere os dígitos verificadores de um CPF (11 dígitos). */
export function cpfValido(cpf: string): boolean {
  const d = normalizarDocumento(cpf);
  if (d.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(d)) return false; // CPF com todos os dígitos iguais
  let soma = 0;
  for (let i = 0; i < 9; i += 1) soma += Number(d[i]) * (10 - i);
  let dv1 = (soma * 10) % 11;
  if (dv1 === 10) dv1 = 0;
  if (dv1 !== Number(d[9])) return false;
  soma = 0;
  for (let i = 0; i < 10; i += 1) soma += Number(d[i]) * (11 - i);
  let dv2 = (soma * 10) % 11;
  if (dv2 === 10) dv2 = 0;
  return dv2 === Number(d[10]);
}

/** Confere os dígitos verificadores de um CNPJ (14 dígitos). */
export function cnpjValido(cnpj: string): boolean {
  const d = normalizarDocumento(cnpj);
  if (d.length !== 14) return false;
  if (/^(\d)\1{13}$/.test(d)) return false; // CNPJ com todos os dígitos iguais
  const pesos1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const pesos2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const dig = (base: number[], pesos: number[], alvo: number): boolean => {
    let soma = 0;
    for (let i = 0; i < pesos.length; i += 1) soma += base[i] * pesos[i];
    const resto = soma % 11;
    const dv = resto < 2 ? 0 : 11 - resto;
    return dv === alvo;
  };
  if (!dig(Array.from(d, Number), pesos1, Number(d[12]))) return false;
  return dig(Array.from(d, Number), pesos2, Number(d[13]));
}

/**
 * Valida o documento informado.
 * Retorna `null` quando válido, ou a mensagem de erro.
 */
export function validarDocumento(valor: string): string | null {
  const d = normalizarDocumento(valor);
  if (!d) return "Informe o CPF ou CNPJ.";
  if (d.length !== 11 && d.length !== 14) return "CPF ou CNPJ inválido.";
  if (d.length === 11 && !cpfValido(d)) return "CPF inválido.";
  if (d.length === 14 && !cnpjValido(d)) return "CNPJ inválido.";
  return null;
}

/**
 * Confere se o documento combina com o tipo de pessoa informado.
 * Pessoa física usa CPF (11 dígitos) e pessoa jurídica usa CNPJ (14).
 * Retorna `null` quando combina, ou a mensagem de erro.
 */
export function validarDocumentoPorTipo(
  valor: string,
  tipoPessoa: "fisica" | "juridica",
): string | null {
  const erro = validarDocumento(valor);
  if (erro) return erro;
  const d = normalizarDocumento(valor);
  if (tipoPessoa === "fisica" && d.length !== 11) {
    return "Para pessoa física, informe o CPF.";
  }
  if (tipoPessoa === "juridica" && d.length !== 14) {
    return "Para pessoa jurídica, informe o CNPJ.";
  }
  return null;
}

/** `true` quando o documento é um CPF válido. */
export function ehCpf(valor: string): boolean {
  const d = normalizarDocumento(valor);
  return d.length === 11 && cpfValido(d);
}

/** `true` quando o documento é um CNPJ válido. */
export function ehCnpj(valor: string): boolean {
  const d = normalizarDocumento(valor);
  return d.length === 14 && cnpjValido(d);
}

/**
 * Aplica a máscara de CNPJ (00.000.000/0000-00) durante a digitação.
 * Equivalente à máscara de 14 dígitos de `mascaraDocumento`, exposta com nome
 * próprio para os formulários que só aceitam CNPJ.
 */
export function formatarCnpj(valor: string | null | undefined): string {
  const d = normalizarDocumento(String(valor ?? "")).slice(0, 14);
  if (d.length <= 2) return d;
  if (d.length <= 5) return `${d.slice(0, 2)}.${d.slice(2)}`;
  if (d.length <= 8) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5)}`;
  if (d.length <= 12) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8)}`;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

/**
 * Máscara automática do documento, conforme a quantidade de dígitos
 * digitados: até 11 dígitos usa a máscara de CPF; a partir do 12º, a de
 * CNPJ (mesma regra da tela de login da loja virtual).
 */
export function mascaraDocumento(valor: string): string {
  const d = normalizarDocumento(valor).slice(0, 14);
  if (d.length <= 11) {
    // Máscara de CPF: 000.000.000-00
    if (d.length <= 3) return d;
    if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
    if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
    return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
  }
  // Máscara de CNPJ: 00.000.000/0000-00
  if (d.length <= 2) return d;
  if (d.length <= 5) return `${d.slice(0, 2)}.${d.slice(2)}`;
  if (d.length <= 8) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5)}`;
  if (d.length <= 12) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8)}`;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}
