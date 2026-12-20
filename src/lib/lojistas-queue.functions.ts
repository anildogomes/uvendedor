import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type AuthContext = { supabase: SupabaseClient<Database>; userId: string };

async function authorizeStoreManager(context: unknown, companyId: string): Promise<void> {
  const ctx = context as AuthContext;
  const { requireStoreManager } = await import("@/lib/store-manager-access.server");
  await requireStoreManager(ctx.supabase, ctx.userId, companyId);
}

/**
 * FILA DE PEDIDOS DE ACESSO — LEITURA PELO SERVIDOR (service role).
 *
 * POR QUE ISTO EXISTE: o pedido do lojista é gravado pelo servidor em
 * `distribuidor_lojistas` (service role), mas a aba "Lojistas" do CRM lia
 * essa fila por RPCs (`loja_listar_solicitacoes_unificadas` /
 * `loja_listar_lojistas`) e, quando a RPC não existia no banco ou a RLS
 * bloqueava a leitura, a tela ficava vazia — o gestor via o cadastro feito
 * pelo lojista, mas não via o pedido de autorização.
 *
 * Esta função lê a MESMA tabela direto no servidor (sem RLS) e devolve a fila,
 * garantindo que todo pedido gravado apareça na tela do CRM.
 */

const listSchema = z.object({
  companyId: z.string().uuid(),
});

type VinculoRow = {
  id: string;
  usuario_id: string | null;
  nome_loja: string | null;
  razao_social: string | null;
  nome_fantasia: string | null;
  cnpj: string | null;
  telefone: string | null;
  status: string | null;
  created_at: string | null;
  updated_at: string | null;
};

/** A tabela/RPC não existe neste banco (migration ausente)? */
function isMissingRelation(error: unknown): boolean {
  const code = String((error as { code?: string })?.code ?? "");
  const message = String((error as { message?: string })?.message ?? "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    code === "42883" ||
    code === "PGRST202" ||
    message.includes("does not exist") ||
    message.includes("não existe") ||
    message.includes("schema cache")
  );
}

export const listarPedidosAcessoServer = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => listSchema.parse(d))
  .handler(async ({ data, context }: { data: { companyId: string }; context: unknown }) => {
    await authorizeStoreManager(context, data.companyId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (!supabaseAdmin) return { rows: [] as any[], disponivel: false };

    const { data: vinculos, error } = await (supabaseAdmin as any)
      .from("distribuidor_lojistas")
      .select(
        "id,usuario_id,nome_loja,razao_social,nome_fantasia,cnpj,telefone,status,created_at,updated_at",
      )
      .eq("distribuidor_id", data.companyId)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("[crm] lista de pedidos de acesso:", error.message);
      return { rows: [] as any[], disponivel: false };
    }

    const lista = (Array.isArray(vinculos) ? vinculos : []) as VinculoRow[];

    // Fila por CNPJ (`acessos_loja`): é o REGISTRO ALTERNATIVO do pedido
    // (usado quando o vínculo não pôde ser ligado a um `usuario_id`).
    // Lemos aqui para que o pedido NUNCA fique invisível na aba "Lojistas".
    const legados: Array<Record<string, any>> = [];
    try {
      const { data: legacy, error: legacyError } = await (supabaseAdmin as any)
        .from("acessos_loja")
        .select("*")
        .eq("empresa_id", data.companyId)
        .order("created_at", { ascending: false });
      if (!legacyError && Array.isArray(legacy)) {
        legados.push(...(legacy as Array<Record<string, any>>));
      }
    } catch (e) {
      console.error("[crm] fila por CNPJ:", e);
    }

    // Nomes/e-mails dos lojistas (perfis) — melhor effort.
    const ids = lista.map((r) => r.usuario_id).filter(Boolean) as string[];
    let perfis = new Map<string, { nome: string | null; email: string | null }>();
    if (ids.length > 0) {
      try {
        const { data: dados, error: erroPerfis } = await (supabaseAdmin as any)
          .from("profiles")
          .select("id,name,email")
          .in("id", ids);
        if (!erroPerfis && Array.isArray(dados)) {
          perfis = new Map(
            (dados as Array<Record<string, any>>).map((p) => [
              String(p.id),
              { nome: p.name ?? null, email: p.email ?? null },
            ]),
          );
        }
      } catch {
        /* sem perfis: a fila segue válida */
      }
    }

    const rows: Array<Record<string, any>> = lista.map((row) => {
      const perfil = row.usuario_id ? perfis.get(String(row.usuario_id)) : undefined;
      const statusBruto = String(row.status ?? "pendente").toLowerCase();
      const status =
        statusBruto === "aprovado"
          ? "aprovado"
          : statusBruto === "bloqueado" || statusBruto === "recusado"
            ? "bloqueado"
            : "pendente";
      return {
        id: String(row.id),
        origem: "vinculo" as const,
        usuario_id: row.usuario_id ? String(row.usuario_id) : "",
        nome_loja: row.nome_loja,
        razao_social: row.razao_social,
        nome_fantasia: row.nome_fantasia,
        cnpj: row.cnpj,
        telefone: row.telefone,
        status,
        status_bruto: statusBruto,
        criado_em: row.created_at,
        usuario_nome: perfil?.nome ?? null,
        usuario_email: perfil?.email ?? null,
        total_count: 0,
      };
    });

    // Mescla a fila por CNPJ, sem repetir quem já está na fila por usuário.
    const cnpjJaNaFila = new Set(
      lista.map((r) => (r.cnpj ?? "").replace(/\D/g, "")).filter(Boolean),
    );
    for (const legado of legados) {
      const cnpj = String(legado.cnpj ?? "").replace(/\D/g, "");
      if (cnpj && cnpjJaNaFila.has(cnpj)) continue;
      const statusBruto = String(legado.status ?? "pendente").toLowerCase();
      const status =
        statusBruto === "aprovado"
          ? "aprovado"
          : statusBruto === "bloqueado" || statusBruto === "recusado"
            ? "bloqueado"
            : "pendente";
      const nome =
        legado.nome_loja ?? legado.nome_fantasia ?? legado.razao_social ?? legado.nome_contato ?? null;
      rows.push({
        id: String(legado.id ?? `cnpj:${cnpj}`),
        origem: "cnpj" as const,
        usuario_id: legado.user_id ? String(legado.user_id) : "",
        nome_loja: nome,
        razao_social: legado.razao_social ?? nome,
        nome_fantasia: legado.nome_fantasia ?? nome,
        cnpj: legado.cnpj ?? null,
        telefone: legado.telefone ?? null,
        status,
        status_bruto: statusBruto,
        criado_em: legado.created_at ?? legado.data_criacao ?? null,
        usuario_nome: legado.nome_contato ?? legado.nome ?? null,
        usuario_email: legado.email ?? null,
        total_count: 0,
      });
    }
    rows.sort((a, b) =>
      String(b.criado_em ?? "").localeCompare(String(a.criado_em ?? "")),
    );

    return { rows, disponivel: true };
  });

/**
 * DECISÃO DO PEDIDO (Autorizar / Recusar / Pausar) — PELO SERVIDOR.
 *
 * POR QUE ISTO EXISTE: a decisão costuma passar pela RPC
 * `loja_decidir_solicitacao`, que pode não existir no banco (ou falhar).
 * Quando isso acontecia, o gestor clicava em "Autorizar" e o pedido
 * continuava na fila — sem nenhuma decisão registrada. Aqui a decisão é
 * gravada direto na tabela (service role), com o espelho do CNPJ
 * aprovado, exatamente como a RPC faria.
 */
const decideSchema = z.object({
  companyId: z.string().uuid(),
  id: z.string().trim().min(1),
  origem: z.enum(["vinculo", "cnpj"]),
  status: z.enum(["pendente", "aprovado", "bloqueado"]),
});

export const decidirPedidoAcessoServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => decideSchema.parse(d))
  .handler(async ({ data, context }: { data: z.infer<typeof decideSchema>; context: unknown }) => {
    await authorizeStoreManager(context, data.companyId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (!supabaseAdmin) return { ok: false, mensagem: "Servidor indisponível." };

    const status = data.status === "bloqueado" ? "bloqueado" : data.status;

    try {
      if (data.origem === "cnpj") {
        const statusLegado = status === "bloqueado" ? "recusado" : status;
        const { data: linha, error: erroLeitura } = await (supabaseAdmin as any)
          .from("acessos_loja")
          .select("id,cnpj,user_id,status")
          .eq("id", data.id)
          .eq("empresa_id", data.companyId)
          .maybeSingle();
        if (erroLeitura && !isMissingRelation(erroLeitura)) {
          return { ok: false, mensagem: erroLeitura.message };
        }
        if (!linha) return { ok: false, mensagem: "Pedido não encontrado." };

        const { error: erroUpdate } = await (supabaseAdmin as any)
          .from("acessos_loja")
          .update({ status: statusLegado })
          .eq("id", data.id);
        if (erroUpdate && !isMissingRelation(erroUpdate)) {
          return { ok: false, mensagem: erroUpdate.message };
        }

        // Ao aprovar, o vínculo por usuário nasce/é atualizado para que o
        // lojista entre na loja como aprovado.
        if (status === "aprovado" && linha.user_id) {
          await (supabaseAdmin as any).from("distribuidor_lojistas").upsert(
            {
              distribuidor_id: data.companyId,
              usuario_id: linha.user_id,
              cnpj: linha.cnpj ?? null,
              status: "aprovado",
              updated_at: new Date().toISOString(),
            },
            { onConflict: "distribuidor_id,usuario_id" },
          );
        }
        return { ok: true, status };
      }

      // Origem "vinculo": pedido por usuário (`distribuidor_lojistas`).
      const { data: vinculo, error: erroLeitura } = await (supabaseAdmin as any)
        .from("distribuidor_lojistas")
        .select("id,usuario_id,cnpj,nome_loja,razao_social,nome_fantasia,telefone,status")
        .eq("id", data.id)
        .eq("distribuidor_id", data.companyId)
        .maybeSingle();
      if (erroLeitura && !isMissingRelation(erroLeitura)) {
        return { ok: false, mensagem: erroLeitura.message };
      }
      if (!vinculo) return { ok: false, mensagem: "Pedido não encontrado." };

      const { error: erroUpdate } = await (supabaseAdmin as any)
        .from("distribuidor_lojistas")
        .update({ status, updated_at: new Date().toISOString() })
        .eq("id", data.id);
      if (erroUpdate && !isMissingRelation(erroUpdate)) {
        return { ok: false, mensagem: erroUpdate.message };
      }

      // Espelho do CNPJ aprovado (libera o preço por CNPJ).
      if (status === "aprovado" && vinculo.cnpj) {
        const { data: espelho } = await (supabaseAdmin as any)
          .from("acessos_loja")
          .select("id")
          .eq("empresa_id", data.companyId)
          .eq("cnpj", vinculo.cnpj)
          .maybeSingle();
        if (espelho) {
          await (supabaseAdmin as any)
            .from("acessos_loja")
            .update({ status: "aprovado" })
            .eq("id", espelho.id);
        } else {
          await (supabaseAdmin as any).from("acessos_loja").insert({
            empresa_id: data.companyId,
            cnpj: vinculo.cnpj,
            status: "aprovado",
          });
        }
        await (supabaseAdmin as any)
          .from("acessos_loja_cnpj_links")
          .upsert(
            {
              empresa_id: data.companyId,
              cnpj: vinculo.cnpj,
              user_id: vinculo.usuario_id ?? null,
            },
            { onConflict: "empresa_id,cnpj,user_id", ignoreDuplicates: true },
          );
      }
      return { ok: true, status };
    } catch (e) {
      console.error("[crm] decisão do pedido:", e);
      return { ok: false, mensagem: "Não foi possível registrar a decisão agora." };
    }
  });

/**
 * EXCLUSÃO DO LOJISTA (vínculo apagado de vez).
 *
 * Diferente de "Pausar acesso" (que só muda o status e permite reativar),
 * excluir remove o vínculo em `distribuidor_lojistas` e o espelho por CNPJ
 * (`acessos_loja` / `acessos_loja_cnpj_links`) desta distribuidora. Sem o
 * vínculo e sem o espelho, o lojista volta a ser um visitante sem acesso e
 * precisa refazer todo o processo de cadastramento (e a aprovação) para
 * voltar a ver os preços.
 *
 * Não apaga a conta do usuário (Auth) nem o cadastro de cliente da
 * distribuidora: apenas o acesso à loja virtual.
 */
const deleteSchema = z.object({
  companyId: z.string().uuid(),
  id: z.string().trim().min(1),
  origem: z.enum(["vinculo", "cnpj"]),
  cnpj: z.string().trim().nullable().optional(),
});

export const excluirPedidoAcessoServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => deleteSchema.parse(d))
  .handler(async ({ data, context }: { data: z.infer<typeof deleteSchema>; context: unknown }) => {
    await authorizeStoreManager(context, data.companyId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (!supabaseAdmin) return { ok: false, mensagem: "Servidor indisponível." };

    const onlyDigits = (value: unknown) => String(value ?? "").replace(/\D/g, "");

    try {
      // Candidatos de CNPJ (com máscara e só dígitos): a mesma pessoa pode
      // estar gravada com máscara em uma tabela e sem em outra.
      const cnpjs = new Set<string>();
      const guardarCnpj = (value: unknown) => {
        const bruto = String(value ?? "").trim();
        if (!bruto) return;
        cnpjs.add(bruto);
        const digitos = onlyDigits(bruto);
        if (digitos) cnpjs.add(digitos);
      };
      guardarCnpj(data.cnpj);

      if (data.origem === "vinculo") {
        const { data: vinculo, error: erroLeitura } = await (supabaseAdmin as any)
          .from("distribuidor_lojistas")
          .select("id,cnpj")
          .eq("id", data.id)
          .eq("distribuidor_id", data.companyId)
          .maybeSingle();
        if (erroLeitura && !isMissingRelation(erroLeitura)) {
          return { ok: false, mensagem: erroLeitura.message };
        }
        if (!vinculo) return { ok: false, mensagem: "Lojista não encontrado." };
        guardarCnpj(vinculo.cnpj);

        const { error: erroDelete } = await (supabaseAdmin as any)
          .from("distribuidor_lojistas")
          .delete()
          .eq("id", data.id)
          .eq("distribuidor_id", data.companyId);
        if (erroDelete && !isMissingRelation(erroDelete)) {
          return { ok: false, mensagem: erroDelete.message };
        }
      } else {
        const { data: linha, error: erroLeitura } = await (supabaseAdmin as any)
          .from("acessos_loja")
          .select("id,cnpj")
          .eq("id", data.id)
          .eq("empresa_id", data.companyId)
          .maybeSingle();
        if (erroLeitura && !isMissingRelation(erroLeitura)) {
          return { ok: false, mensagem: erroLeitura.message };
        }
        if (!linha) return { ok: false, mensagem: "Lojista não encontrado." };
        guardarCnpj(linha.cnpj);

        const { error: erroDelete } = await (supabaseAdmin as any)
          .from("acessos_loja")
          .delete()
          .eq("id", data.id)
          .eq("empresa_id", data.companyId);
        if (erroDelete && !isMissingRelation(erroDelete)) {
          return { ok: false, mensagem: erroDelete.message };
        }
      }

      // Exclusão completa: apaga também o espelho por CNPJ e qualquer outro
      // vínculo do mesmo CNPJ nesta distribuidora, para que o lojista
      // realmente volte à estaca zero do cadastramento.
      const listaCnpjs = Array.from(cnpjs);
      if (listaCnpjs.length > 0) {
        await (supabaseAdmin as any)
          .from("distribuidor_lojistas")
          .delete()
          .eq("distribuidor_id", data.companyId)
          .in("cnpj", listaCnpjs);
        await (supabaseAdmin as any)
          .from("acessos_loja")
          .delete()
          .eq("empresa_id", data.companyId)
          .in("cnpj", listaCnpjs);
        try {
          await (supabaseAdmin as any)
            .from("acessos_loja_cnpj_links")
            .delete()
            .eq("empresa_id", data.companyId)
            .in("cnpj", listaCnpjs);
        } catch {
          /* tabela de links ausente: nada a limpar */
        }
      }

      return { ok: true };
    } catch (e) {
      console.error("[crm] exclusão do lojista:", e);
      return { ok: false, mensagem: "Não foi possível excluir o lojista agora." };
    }
  });
