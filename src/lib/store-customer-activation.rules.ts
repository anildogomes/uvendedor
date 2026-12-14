/**
 * Regras de segurança da ativação de conta do cliente na loja virtual.
 * Regras puras (sem acesso ao banco), compartilhadas entre o servidor e a
 * tela de ativação, para que a validação seja sempre a mesma nos dois lados.
 */

/** Texto exibido ao cliente com os requisitos mínimos de senha. */
export const PASSWORD_REQUIREMENTS =
  "Use pelo menos 8 caracteres, com letras e números.";

/**
 * Valida a senha escolhida pelo cliente.
 * Retorna a mensagem de erro ou `null` quando a senha é aceitável.
 */
export function validateStorePassword(password: string): string | null {
  if (!password || password.length < 8) {
    return "A senha deve ter pelo menos 8 caracteres.";
  }
  if (!/[a-zA-Z]/.test(password)) {
    return "A senha deve conter pelo menos uma letra.";
  }
  if (!/[0-9]/.test(password)) {
    return "A senha deve conter pelo menos um número.";
  }
  return null;
}

/** Máscara parcial do documento (ex.: 680.285.690/0001-07 -> ***.285.690/****-07). */
export function maskDocumentoParcial(documento: string): string {
  const d = String(documento ?? "").replace(/\D/g, "");
  if (d.length === 14) {
    return `***.${d.slice(2, 6)}.${d.slice(6, 10)}/****-${d.slice(12)}`;
  }
  if (d.length === 11) {
    return `***.${d.slice(3, 7)}.${d.slice(7)}`;
  }
  return "***.***";
}

/** Oculta parte do e-mail de contato (ex.: a***@email.com). */
export function maskEmail(email: string): string {
  const valor = String(email ?? "").trim();
  const [usuario, dominio] = valor.split("@");
  if (!dominio) return "***";
  const primeiro = usuario.slice(0, 1);
  return `${primeiro}***@${dominio}`;
}
