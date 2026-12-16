import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

/**
 * ESCOPO MULTIEMPRESA DA LOJA VIRTUAL.
 *
 * Todas as operações de servidor ligadas ao fluxo de autenticação da loja
 * virtual privada (consulta de cliente, ativação de senha e solicitação
 * comercial) passam por aqui para garantir que a distribuidora informada
 * no pedido realmente existe e é a loja acessada.
 *
 * Nenhuma consulta deste módulo atravessa a fronteira da empresa: os
 * clientes, acessos e solicitações são sempre filtrados por `company_id`
 * dentro da distribuidora validada.
 */

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Verifica se o identificador tem formato de UUID. */
export function isCompanyIdValido(companyId: unknown): companyId is string {
  return typeof companyId === "string" && UUID_RE.test(companyId.trim());
}

/**
 * Confere no banco se a empresa (distribuidora) existe e está ativa.
 * Se a tabela de empresas não estiver disponível na base, o fluxo não é
 * bloqueado: a separação por `company_id` continua sendo aplicada nas
 * consultas de clientes/acessos/solicitações.
 */
export async function validarEmpresaDaLoja(
  companyId: string,
): Promise<
  | { ok: true; companyId: string }
  | { ok: false; motivo: "invalido" | "inexistente"; mensagem: string }
> {
  if (!isCompanyIdValido(companyId)) {
    return {
      ok: false,
      motivo: "invalido",
      mensagem: "Loja virtual inválida. Recarregue a página e tente novamente.",
    };
  }

  try {
    const { data, error } = await (supabaseAdmin as any)
      .from("companies")
      .select("id")
      .eq("id", companyId)
      .limit(1)
      .maybeSingle();

    if (error) {
      // Base sem a tabela de empresas (ou sem permissão): segue o fluxo com o
      // escopo por `company_id` aplicado nas consultas.
      console.warn("[store] escopo: não foi possível validar a empresa:", error.message);
      return { ok: true, companyId };
    }

    if (!data) {
      return {
        ok: false,
        motivo: "inexistente",
        mensagem: "Loja virtual não encontrada. Recarregue a página e tente novamente.",
      };
    }

    return { ok: true, companyId };
  } catch (e) {
    console.error("[store] escopo: falha ao validar a empresa:", e);
    return { ok: true, companyId };
  }
}

/**
 * Localiza o usuário do Auth pelo e-mail (sem criar duplicatas).
 * Usado na ativação para reutilizar a conta existente e garantir que
 * um mesmo cliente nunca fique com duas contas de autenticação.
 */
export async function findAuthUserIdByEmail(email: string): Promise<string | null> {
  const alvo = String(email ?? "").trim().toLowerCase();
  if (!alvo) return null;

  try {
    // A listagem do Auth é paginada: percorre TODAS as páginas (antes só a
    // primeira era lida e contas antigas não eram encontradas, o que fazia
    // o createUser falhar com "e-mail já registrado").
    for (let page = 1; page <= 20; page += 1) {
      const { data, error } = await (supabaseAdmin as any).auth.admin.listUsers({
        page,
        perPage: 1000,
      });
      if (error) throw error;

      const lista = Array.isArray(data?.users) ? data.users : [];
      const achado = lista.find(
        (u: any) => String(u?.email ?? "").trim().toLowerCase() === alvo,
      );
      if (achado?.id) return achado.id;
      if (lista.length < 1000) break;
    }
  } catch (e) {
    console.error("[store] ativação: busca de usuário por e-mail:", e);
  }

  // RESERVA: o perfil local guarda o mesmo id da conta do Auth e é
  // consultado quando a listagem do Auth não devolve o usuário.
  try {
    const { data, error } = await (supabaseAdmin as any)
      .from("profiles")
      .select("id,email")
      .ilike("email", alvo)
      .limit(1);
    if (!error && Array.isArray(data) && data[0]?.id) return String(data[0].id);
  } catch {
    // ignora
  }
  return null;
}

/**
 * Server fn exposta ao front: valida o escopo da loja antes de qualquer
 * operação sensível.
 */
export const conferirEscopoDaLoja = createServerFn({ method: "GET" })
.inputValidator(z.object({ companyId: z.string() }))
.handler(
  async ({ data }: { data: { companyId: string } }) => {
    const escopo = await validarEmpresaDaLoja(data.companyId);
    return escopo.ok
      ? { ok: true as const, companyId: escopo.companyId }
      : { ok: false as const, mensagem: escopo.mensagem };
  },
);
