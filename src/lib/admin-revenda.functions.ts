import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Busca da aba Revenda do gerenciador do SaaS — copia da busca do CRM das
 * distribuidoras (mesmo formato e mecânica), com escopo sobre todas as
 * distribuidoras. Exclusivo do administrador do sistema (profiles.role = admin).
 */

export type RevendaEmpresa = {
  id: string;
  name: string;
  slug: string | null;
};

export type RevendaResultado = {
  tipo: "empresa" | "produto" | "venda";
  id: string;
  titulo: string;
  descricao: string;
  empresa: string;
};

type AuthCtx = {
  userId: string;
};

async function assertAdmin(context: unknown) {
  const ctx = context as AuthCtx;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("profiles")
    .select("role")
    .eq("id", ctx.userId)
    .maybeSingle();

  if (error) throw new Error("Falha ao validar o perfil do administrador.");
  const role = (data as { role?: string } | null)?.role;
  if (role !== "admin") {
    throw new Error("Apenas o administrador do sistema pode usar a busca da revenda.");
  }
}

/**
 * Lista as empresas (distribuidoras) do SaaS para a busca da aba Revenda.
 */
export const listRevendaEmpresas = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<RevendaEmpresa[]> => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data, error } = await supabaseAdmin
      .from("companies")
      .select("id, name, slug")
      .order("name", { ascending: true });

    if (error) throw new Error(error.message);
    return (data ?? []) as RevendaEmpresa[];
  });

const buscaSchema = z.object({
  termo: z.string().min(2),
  empresaId: z.string().optional(),
});

/**
 * Busca global (distribuidoras, produtos e pedidos) da aba Revenda do gerenciador.
 */
export const buscarRevenda = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((dados: unknown) => buscaSchema.parse(dados))
  .handler(async ({ data, context }): Promise<RevendaResultado[]> => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const termo = data.termo.trim();
    const like = `%${termo}%`;
    const filtroEmpresa = data.empresaId || undefined;

    const [empresasRes, produtosRes, pedidosRes, mapaRes] = await Promise.all([
      supabaseAdmin.from("companies").select("id, name").ilike("name", like).limit(10),
      supabaseAdmin
        .from("products")
        .select("id, name, sku, company_id, price, stock")
        .ilike("name", like)
        .limit(20),
      supabaseAdmin
        .from("orders")
        .select("id, number, customer_name, total, status, company_id")
        .ilike("customer_name", like)
        .limit(20),
      supabaseAdmin.from("companies").select("id, name"),
    ]);

    const empresas = (empresasRes.data ?? []) as Array<{ id: string; name: string }>;
    const produtos = (produtosRes.data ?? []) as Array<{
      id: string;
      name: string;
      sku: string | null;
      company_id: string | null;
      price: number | null;
      stock: number | null;
    }>;
    const pedidos = (pedidosRes.data ?? []) as Array<{
      id: string;
      number: number | null;
      customer_name: string | null;
      total: number | null;
      status: string | null;
      company_id: string | null;
    }>;

    const nomeEmpresa = new Map<string, string>();
    for (const linha of (mapaRes.data ?? []) as Array<{ id: string; name: string }>) {
      nomeEmpresa.set(linha.id, linha.name);
    }

    const resultados: RevendaResultado[] = [];

    for (const empresa of empresas) {
      if (filtroEmpresa && empresa.id !== filtroEmpresa) continue;
      resultados.push({
        tipo: "empresa",
        id: empresa.id,
        titulo: empresa.name,
        descricao: "Distribuidora",
        empresa: empresa.name,
      });
    }

    for (const produto of produtos) {
      if (filtroEmpresa && produto.company_id !== filtroEmpresa) continue;
      const empresa = produto.company_id ? nomeEmpresa.get(proto.company_id) ?? "-" : "-";
      resultados.push({
        tipo: "produto",
        id: produto.id,
        titulo: produto.name,
        descricao: `SKU ${produto.sku ?? "-"} - estoque ${produto.stock ?? 0}`,
        empresa,
      });
    }

    for (const pedido of pedidos) {
      if (filtroEmpresa && pedido.company_id !== filtroEmpresa) continue;
      const empresa = pedido.company_id ? nomeEmpresa.get(pedido.company_id) ?? "-" : "-";
      resultados.push({
        tipo: "venda",
        id: pedido.id,
        titulo: pedido.customer_name || `Pedido ${pedido.number ?? ""}`,
        descricao: `Pedido ${pedido.number ?? "-"} - ${pedido.status ?? "-"}`,
        empresa,
      });
    }

    return resultados;
  });
