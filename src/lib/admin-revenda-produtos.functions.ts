import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Produtos da aba Revenda do gerenciador do SaaS.
 *
 * Fontes possíveis de um produto (somente estas):
 *  1. cadastro manual;
 *  2. importação via planilha (xlsx/csv);
 *  3. repasse a partir de outra distribuidora do SaaS.
 *
 * Exclusivo do administrador do sistema (profiles.role = admin).
 */

export type RevendaDistribuidora = {
  id: string;
  name: string;
  /** Quantidade de produtos cadastrados na distribuidora. */
  produtos: number;
};

export type RepasseProduto = {
  id: string;
  name: string;
  sku: string | null;
  brand: string | null;
  category: string | null;
  price: number | null;
  stock: number | null;
  image_url: string | null;
  company_id: string | null;
  /** Já está na distribuidora de destino (ligado a este original). */
  already: boolean;
};

type AuthCtx = {
  userId: string;
  supabase: { rpc: (fn: "has_role", args: { _user_id: string; _role: "admin" }) => PromiseLike<{ data: unknown }> };
};

async function assertAdmin(context: unknown) {
  const ctx = context as AuthCtx;
  const { data } = await ctx.supabase.rpc("has_role", { _user_id: ctx.userId, _role: "admin" });
  if (!data) throw new Error("Apenas o administrador do sistema pode gerenciar produtos da revenda.");
}

/**
 * Todas as distribuidoras com cadastro no SaaS (empresa em `companies`),
 * com a contagem de produtos de cada uma — são as origens possíveis
 * do repasse.
 */
export const listarRevendaDistribuidoras = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<RevendaDistribuidora[]> => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("companies")
      .select("id, name")
      .order("name", { ascending: true });
    if (error) throw new Error(error.message);
    const empresas = new Map<string, string>();
    for (const c of (data ?? []) as { id: string; name: string }[]) empresas.set(c.id, c.name);

    // Distribuidoras cadastradas no SaaS: além das empresas em `companies`,
    // entram as empresas dos usuários donos (memberships) que ainda não têm
    // linha em `companies` — assim todas as distribuidoras cadastradas
    // aparecem no seletor de origem do repasse.
    const { data: perfis } = await supabaseAdmin
      .from("profiles")
      .select("id, name, role")
      .eq("role", "owner")
      .limit(2000);
    const { data: vinculos } = await supabaseAdmin
      .from("memberships")
      .select("user_id, company_id, role, status")
      .limit(5000);
    const porUsuario = new Map<string, string>();
    for (const v of (vinculos ?? []) as { user_id: string; company_id: string }[]) {
      if (!porUsuario.has(v.user_id)) porUsuario.set(v.user_id, v.company_id);
    }
    for (const p of (perfis ?? []) as { id: string; name: string | null }[]) {
      const companyId = porUsuario.get(p.id);
      if (!companyId || empresas.has(companyId)) continue;
      empresas.set(companyId, p.name || "Distribuidora");
    }

    // Contagem de produtos por distribuidora.
    const comProdutos = await Promise.all(
      [...empresas.keys()].map(async (id) => {
        const { count } = await supabaseAdmin
          .from("products")
          .select("id", { count: "exact", head: true })
          .eq("company_id", id);
        return [id, count ?? 0] as const;
      }),
    );
    const mapa = new Map(comProdutos);

    return [...empresas.entries()]
      .map(([id, name]) => ({ id, name, produtos: mapa.get(id) ?? 0 }))
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  });

const consultaRepasseSchema = z.object({
  empresaId: z.string().min(1),
  destinoId: z.string().min(1).nullish(),
  query: z.string().max(200).default(""),
  onlyAvailable: z.boolean().default(false),
  brandFilter: z.string().max(200).nullish().default(null),
});

/** Marcas disponíveis na distribuidora de origem (mesmo mecanismo do CRM). */
export const listarRepasseMarcas = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((dados: unknown) => z.object({ empresaId: z.string().min(1) }).parse(dados))
  .handler(async ({ data, context }): Promise<string[]> => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: facets, error } = await supabaseAdmin.rpc("company_catalog_facets", { _company: data.empresaId });
    if (error) throw new Error(error.message);
    const facetData = facets as { brands?: string[] } | null;
    return (facetData?.brands ?? []).sort((a, b) => a.localeCompare(b));
  });

/** Produtos de uma distribuidora, para repassar (copiar) para a distribuidora em foco. */
export const listarRepasseProdutos = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((dados: unknown) => consultaRepasseSchema.parse(dados))
  .handler(async ({ data, context }): Promise<RepasseProduto[]> => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // Mesma busca do dashboard do CRM: AND entre palavras, OR entre campos.
    let req = supabaseAdmin
      .from("visible_products")
      .select("id, name, sku, brand, category, price, stock, image_url, company_id")
      .eq("company_id", data.empresaId)
      .eq("hidden", false)
      // Só os produtos nativos da distribuidora de origem são repassáveis:
      // as cópias já repassadas não voltam para a lista de origem.
      .is("source_product_id", null);
    if (data.onlyAvailable) req = req.gt("stock", 0);
    if (data.brandFilter && data.brandFilter !== "__all") req = req.eq("brand", data.brandFilter);
    for (const tok of data.query.trim().split(/\s+/).filter(Boolean)) {
      const safe = tok.replace(/[,()%]/g, " ");
      req = req.or(
        `name.ilike.%${safe}%,sku.ilike.%${safe}%,brand.ilike.%${safe}%,category.ilike.%${safe}%,description.ilike.%${safe}%`,
      );
    }
    const { data: linhas, error } = await req.order("name").limit(500);
    if (error) throw new Error(error.message);

    const validos = (linhas ?? []).filter(
      (r): r is typeof r & { id: string; name: string; sku: string; price: number } =>
        r.id !== null && r.name !== null && r.sku !== null && r.price !== null,
    );
    const ids = validos.map((r) => r.id);
    let ligados = new Set<string>();
    if (ids.length && data.destinoId) {
      const { data: meus } = await supabaseAdmin
        .from("products")
        .select("source_product_id")
        .eq("company_id", data.destinoId)
        .in("source_product_id", ids);
      ligados = new Set((meus ?? []).map((m) => m.source_product_id as string));
    }
    return validos.map((r) => ({ ...r, already: ligados.has(r.id) })) as RepasseProduto[];
  });

const produtoSchema = z.object({
  empresaId: z.string().min(1),
  nome: z.string().min(1),
  sku: z.string().optional(),
  marca: z.string().optional(),
  preco: z.number().nonnegative().optional(),
  custo: z.number().nonnegative().optional(),
  categoria: z.string().optional(),
  estoque: z.number().int().nonnegative().optional(),
  descricao: z.string().optional(),
  imagemUrl: z.string().optional(),
  origem: z.string().optional(),
});

export type RevendaProdutoNovo = z.infer<typeof produtoSchema>;

/** Cadastro manual de produto na distribuidora em foco. */
export const criarRevendaProduto = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((dados: unknown) => produtoSchema.parse(dados))
  .handler(async ({ data, context }): Promise<{ id: string }> => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: criado, error } = await supabaseAdmin
      .from("products")
      .insert({
        company_id: data.empresaId,
        name: data.nome,
        sku: data.sku?.trim() || `MAN-${Date.now()}`,
        brand: data.marca?.trim() || null,
        price: data.preco ?? 0,
        cost_price: data.custo ?? null,
        category: data.categoria?.trim() || null,
        stock: data.estoque ?? 0,
        description: data.descricao?.trim() || null,
        image_url: data.imagemUrl?.trim() || null,
        internal_code: data.sku?.trim() || `MAN-${Date.now()}`,
        revenda_origem: "manual",
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { id: criado.id as string };
  });

const repasseSchema = z.object({
  empresaAlvoId: z.string().min(1),
  empresaOrigemId: z.string().min(1),
  produtoIds: z.array(z.string().min(1)).min(1),
  margemPercent: z.number().min(0).max(95).default(0),
});

/**
 * Repasse: copia produtos de outra distribuidora para a distribuidora em foco,
 * mantendo imagem e preço no momento da cópia.
 */
export const repassarRevendaProdutos = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((dados: unknown) => repasseSchema.parse(dados))
  .handler(async ({ data, context }): Promise<{ criados: number; ignorados: number }> => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: origem, error } = await supabaseAdmin
      .from("products")
      .select("id, name, sku, brand, category, description, price, stock, image_url, internal_code")
      .eq("company_id", data.empresaOrigemId)
      .in("id", data.produtoIds);
    if (error) throw new Error(error.message);

    const fator = 1 - data.margemPercent / 100;
    const linhas = (origem ?? []).flatMap((p) => {
      if (!p.id || p.name == null || p.price == null) return [];
      return [{
        company_id: data.empresaAlvoId,
        source_product_id: p.id as string,
        resale_margin: data.margemPercent,
        name: p.name as string,
        sku: (p.sku as string | null) ?? `RP-${p.id as string}`,
        brand: (p.brand as string | null) ?? null,
        // Código interno próprio da cópia: a identidade do produto é
        // (empresa + sku + marca + código interno), então a cópia precisa de
        // um código diferente do original — inclusive quando a distribuidora
        // de origem é a própria distribuidora de destino.
        internal_code: `RP-${p.id as string}`,
        category: (p.category as string | null) ?? null,
        description: (p.description as string | null) ?? null,
        stock: (p.stock as number | null) ?? 0,
        image_url: (p.image_url as string | null) ?? null,
        cost_price: Number(p.price),
        price: Math.round((Number(p.price) / fator) * 100) / 100,
        revenda_origem: "repasse",
      }];
    });
    if (!linhas.length) return { criados: 0, ignorados: 0 };

    // Só entram produtos que ainda não foram repassados para a distribuidora
    // de destino (identificados pelo vínculo com o original): assim o
    // repasse não duplica o mesmo produto e a sincronização continua
    // apontando para o original.
    const idsOrigem = linhas.map((l) => l.source_product_id);
    const { data: jaRepassados, error: erroLigados } = await supabaseAdmin
      .from("products")
      .select("source_product_id")
      .eq("company_id", data.empresaAlvoId)
      .in("source_product_id", idsOrigem);
    if (erroLigados) throw new Error(erroLigados.message);
    const jaLigados = new Set(
      (jaRepassados ?? []).map((p) => p.source_product_id as string),
    );
    const novas = linhas.filter((l) => !jaLigados.has(l.source_product_id));
    const ignorados = linhas.length - novas.length;
    if (!novas.length) return { criados: 0, ignorados };

    for (let i = 0; i < novas.length; i += 200) {
      const chunk = novas.slice(i, i + 200);
      const { error: erroInsert } = await supabaseAdmin.from("products").insert(chunk);
      if (erroInsert) throw new Error(erroInsert.message);
    }
    return { criados: novas.length, ignorados };
  });

const importacaoSchema = z.object({
  empresaId: z.string().min(1),
  linhas: z
    .array(
      z.object({
        nome: z.string().min(1),
        sku: z.string().optional(),
        marca: z.string().optional(),
        preco: z.number().nonnegative().optional(),
        custo: z.number().nonnegative().optional(),
        categoria: z.string().optional(),
        estoque: z.number().int().nonnegative().optional(),
        descricao: z.string().optional(),
        imagemUrl: z.string().optional(),
      }),
    )
    .min(1),
});

/** Importação via planilha: grava de uma vez os produtos lidos do xlsx/csv. */
export const importarRevendaProdutos = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((dados: unknown) => importacaoSchema.parse(dados))
  .handler(async ({ data, context }): Promise<{ criados: number }> => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const linhas = data.linhas.map((l, indice) => ({
      company_id: data.empresaId,
      name: l.nome,
      sku: l.sku?.trim() || `IMP-${indice + 1}-${Date.now()}`,
      brand: l.marca?.trim() || null,
      price: l.preco ?? 0,
      cost_price: l.custo ?? null,
      category: l.categoria?.trim() || null,
      stock: l.estoque ?? 0,
      description: l.descricao?.trim() || null,
      image_url: l.imagemUrl?.trim() || null,
      internal_code: l.sku?.trim() || `IMP-${indice + 1}-${Date.now()}`,
      revenda_origem: "importacao",
    }));

    const { error } = await supabaseAdmin.from("products").insert(linhas);
    if (error) throw new Error(error.message);
    return { criados: linhas.length };
  });
