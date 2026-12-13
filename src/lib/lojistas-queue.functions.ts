import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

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

export const listarPedidosAcessoServer = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => listSchema.parse(d))
  .handler(async ({ data }: { data: { companyId: string } }) => {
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

    const rows = lista.map((row) => {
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

    return { rows, disponivel: true };
  });
