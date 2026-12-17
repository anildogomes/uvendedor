import { describe, expect, it } from "vitest";
import {
  ehCnpj,
  ehCpf,
  mascaraDocumento,
  normalizarDocumento,
  validarDocumento,
  validarDocumentoPorTipo,
} from "@/lib/store-document-validation";
import {
  PASSWORD_REQUIREMENTS,
  maskDocumentoParcial,
  maskEmail,
  validatePasswordConfirmation,
  validatePasswordStrength,
  validateStorePassword,
} from "@/lib/store-customer-activation.rules";
import { isCompanyIdValido } from "@/lib/store-tenant-scope.functions";
import { decidirDestinoAcesso } from "@/lib/store-access-rules";

/**
 * Suíte de testes do processo de acesso à loja virtual privada.
 *
 * Cobre os cenários de validação (Cenário 5), de desvio do fluxo
 * (Cenários 1 e 2) e de isolamento multiempresa (Cenário 4) nas camadas
 * puras (regras e validações), sem tocar no banco nem em dados reais.
 */

/** CPF sinteticamente válido (dígitos verificadores conferidos). */
const CPF_TESTE = "52998224725";
/** CNPJ sinteticamente válido (dígitos verificadores conferidos). */
const CNPJ_TESTE = "11222333000181";

describe("Cenário 5 — validações de documento", () => {
  it("rejeita CPF com dígitos verificadores inválidos", () => {
    expect(validarDocumento("11111111111")).toBe("CPF inválido.");
    expect(ehCpf("11111111111")).toBe(false);
  });

  it("rejeita CNPJ com dígitos verificadores inválidos", () => {
    expect(validarDocumento("11222333000182")).toBe("CNPJ inválido.");
    expect(ehCnpj("11222333000182")).toBe(false);
  });

  it("rejeita documento com quantidade de dígitos inesperada", () => {
    expect(validarDocumento("123")).toBe("CPF ou CNPJ inválido.");
    expect(validarDocumento("112223330001812")).toBe("CPF ou CNPJ inválido.");
  });

  it("aceita documento válido, com ou sem máscara", () => {
    expect(validarDocumento(CPF_TESTE)).toBeNull();
    expect(validarDocumento("529.982.247-25")).toBeNull();
    expect(validarDocumento(CNPJ_TESTE)).toBeNull();
    expect(validarDocumento("11.222.333/0001-81")).toBeNull();
  });

  it("remove pontuação, barras, traços e letras antes de comparar", () => {
    expect(normalizarDocumento("529.982.247-25")).toBe(CPF_TESTE);
    expect(normalizarDocumento("11.222.333/0001-81")).toBe(CNPJ_TESTE);
    expect(normalizarDocumento("abc 529 982 247 25")).toBe(CPF_TESTE);
  });

  it("aplica a máscara automática conforme a quantidade de dígitos", () => {
    expect(mascaraDocumento("11222333000181")).toBe("11.222.333/0001-81");
    expect(mascaraDocumento("529982247")).toBe("529.982.247");
    expect(mascaraDocumento("52998224725")).toBe("529.982.247-25");
  });

  it("confere o documento com o tipo de pessoa informado", () => {
    expect(validarDocumentoPorTipo(CPF_TESTE, "fisica")).toBeNull();
    expect(validarDocumentoPorTipo(CNPJ_TESTE, "juridica")).toBeNull();
    expect(validarDocumentoPorTipo(CNPJ_TESTE, "fisica")).toBeTruthy();
    expect(validarDocumentoPorTipo(CPF_TESTE, "juridica")).toBeTruthy();
  });
});

describe("Cenário 5 — validações de senha", () => {
  it("exige os requisitos mínimos de segurança", () => {
    expect(validateStorePassword("abc")).toBeTruthy();
    expect(validateStorePassword("12345")).toBeTruthy();
    expect(validateStorePassword("12345678")).toBeNull();
    expect(validateStorePassword("abcdefgh")).toBeNull();
    expect(validateStorePassword("abc12345")).toBeNull();
    expect(validatePasswordStrength("abc12345")).toBeNull();
    expect(PASSWORD_REQUIREMENTS).toBeTruthy();
  });

  it("exige a confirmação igual à senha", () => {
    expect(validatePasswordConfirmation("abc12345", "abc12345")).toBeNull();
    expect(validatePasswordConfirmation("abc12345", "abc12346")).toBeTruthy();
    expect(validatePasswordConfirmation("abc12345", "")).toBeTruthy();
  });

  it("mantém o documento parcialmente mascarado na ativação", () => {
    expect(maskDocumentoParcial(CNPJ_TESTE)).toBe("***.***.***/****-81");
    expect(maskDocumentoParcial(CPF_TESTE)).toBe("***.***.***-25");
    expect(maskDocumentoParcial("")).toBe("***.***");
  });

  it("oculta parte do e-mail de contato", () => {
    expect(maskEmail("cliente@exemplo.com.br")).toContain("***");
    expect(maskEmail("cliente@exemplo.com.br")).toContain("@exemplo.com.br");
  });
});

describe("Cenários 1 e 2 — desvio do fluxo após a verificação", () => {
  it("envia cliente existente para a ativação de senha", () => {
    expect(decidirDestinoAcesso(true)).toBe("ativacao");
  });

  it("envia documento não encontrado para a solicitação comercial", () => {
    expect(decidirDestinoAcesso(false)).toBe("solicitacao");
  });
});

describe("Cenário 4 — isolamento multiempresa", () => {
  it("só aceita identificador de empresa em formato de UUID", () => {
    expect(isCompanyIdValido("11111111-1111-4111-8111-111111111111")).toBe(true);
    expect(isCompanyIdValido("empresa-1")).toBe(false);
    expect(isCompanyIdValido("")).toBe(false);
    expect(isCompanyIdValido(null)).toBe(false);
  });
});
