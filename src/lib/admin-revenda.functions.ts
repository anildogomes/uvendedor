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

/** Produto exibido na cópia do CRM-Dashboard da aba Revenda. */
export type RevendaProduto = {
  id: string;
  name: string;
  sku: string | null;
  brand: string | null;
  category: string | null;
  price: number | null;
  stock: number | null;
  image_url: string | null;
  description: string | null;
};

/** Dados de apoio do CRM-Dashboard (marcas, categorias e vínculos). */
export type RevendaDashboardApoio = {
  marcas: string[];
  categorias: Array<{ id: string; name: string; parent_id: string | null }>;
  vinculos: Array<{ product_id: string; category_id: string }>;
};

export type RevendaDashboardDados = RevendaDashboardApoio & {
  produtos: RevendaProduto[];
  temMais: boolean;
};

type AuthCtx = {
  userId: string;
  supabase: { rpc: (fn: "has_role", args: { _user_id: string; _role: "admin" }) => PromiseLike<{ data: unknown }> };
};

async function assertAdmin(context: unknown) {
  const ctx = context as AuthCtx;
  const { data } = await ctx.supabase.rpc("has_role", { _user_id: ctx.userId, _role: "admin" });
  if (!data) {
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
      const empresa = produto.company_id ? nomeEmpresa.get(produto.company_id) ?? "-" : "-";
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

const dashboardSchema = z.object({
  empresaId: z.string().min(1),
  termo: z.string().default(""),
  marcas: z.array(z.string()).default([]),
  categorias: z.array(z.string()).default([]),
  estoque: z.enum(["available", "all"]).default("available"),
  ordenacao: z.string().default("sku_asc"),
  offset: z.number().int().min(0).default(0),
  limite: z.number().int().min(1).max(60).default(24),
});

const LIMITE_PADRAO = 24;

/**
 * Cópia do CRM-Dashboard do distribuidor para a aba Revenda do gerenciador:
 * devolve os produtos da distribuidora em foco (com os mesmos filtros de
 * marcas, categorias, estoque e ordenação) e os dados de apoio dos filtros.
 */
export const buscarRevendaDashboard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((dados: unknown) => dashboardSchema.parse(dados))
  .handler(async ({ data, context }): Promise<RevendaDashboardDados> => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const empresaId = data.empresaId;
    const termo = data.termo.trim();
    const limite = data.limite || LIMITE_PADRAO;

    const [marcasRes, categoriasRes, vinculosRes] = await Promise.all([
      supabaseAdmin
        .from("products")
        .select("brand")
        .eq("company_id", empresaId)
        .not("brand", "is", null)
        .not("revenda_origem", "is", null),
      supabaseAdmin
        .from("product_categories")
        .select("id, name, parent_id")
        .eq("company_id", empresaId)
        .order("name", { ascending: true }),
      supabaseAdmin
        .from("product_category_assignments")
        .select("product_id, category_id")
        .eq("company_id", empresaId),
    ]);

    const marcas = Array.from(
      new Set(
        (marcasRes.data ?? [])
          .map((linha) => (linha as { brand?: string | null }).brand)
          .filter((valor): valor is string => typeof valor === "string" && !!valor.trim()),
      ),
    ).sort((a, b) => a.localeCompare(b));

    const categorias = (categoriasRes.data ?? []) as Array<{
      id: string;
      name: string;
      parent_id: string | null;
    }>;
    const vinculos = (vinculosRes.data ?? []) as Array<{
      product_id: string;
      category_id: string;
    }>;

    // Só existem produtos da revenda os cadastrados manualmente, importados
    // por planilha ou repassados de outra distribuidora (revenda_origem).
    let req = (supabaseAdmin as any)
      .from("products")
      .select("id, name, sku, brand, category, price, stock, image_url, description")
      .eq("company_id", empresaId)
      .eq("hidden", false)
      .not("revenda_origem", "is", null);

    if (termo) {
      const tokens = termo.split(/\s+/).filter(Boolean);
      for (const token of tokens) {
        const seguro = token.replace(/[,()]/g, " ");
        req = req.or(
          `name.ilike.%${seguro}%,sku.ilike.%${seguro}%,brand.ilike.%${seguro}%,category.ilike.%${seguro}%,description.ilike.%${seguro}%`,
        );
      }
    }

    if (data.marcas.length > 0) {
      req = req.in("brand", data.marcas);
    }

    if (data.categorias.length > 0) {
      // Categorias filhas também entram no filtro (mesma regra do CRM).
      const ids = new Set(data.categorias);
      let mudou = true;
      while (mudou) {
        mudou = false;
        for (const categoria of categorias) {
          if (categoria.parent_id && ids.has(categoria.parent_id) && !ids.has(categoria.id)) {
            ids.add(categoria.id);
            mudou = true;
          }
        }
      }
      const produtoIds = vinculos
        .filter((vinculo) => ids.has(vinculo.category_id))
        .map((vinculo) => vinculo.product_id);
      req = req.in("id", produtoIds.length > 0 ? produtoIds : ["__sem__"]);
    }

    if (data.estoque === "available") {
      req = req.gt("stock", 0);
    }

    const ordenacao = data.ordenacao || "sku_asc";
    const colunaOrdenacao = ordenacao.split("_")[0];
    const colunaPermitida = ["sku", "name", "brand", "price"].includes(colunaOrdenacao)
      ? colunaOrdenacao
      : "sku";
    const crescente = !ordenacao.endsWith("_desc");
    req = req.order(colunaPermitida as never, { ascending: crescente } as never);

    const { data: linhas, error } = await req.range(data.offset, data.offset + limite - 1);
    if (error) throw new Error(error.message);

    const produtos = (linhas ?? []) as RevendaProduto[];

    return {
      produtos,
      temMais: produtos.length === limite,
      marcas,
      categorias,
      vinculos,
    };
  });
