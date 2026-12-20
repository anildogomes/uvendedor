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
};

export type RepasseProduto = {
  id: string;
  name: string;
  sku: string | null;
  brand: string | null;
  price: number | null;
  stock: number | null;
  image_url: string | null;
  company_id: string | null;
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

/** Distribuidoras do SaaS que podem ser a origem do repasse. */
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
    return (data ?? []) as RevendaDistribuidora[];
  });

const consultaRepasseSchema = z.object({
  empresaId: z.string().min(1),
});

/** Produtos de uma distribuidora, para repassar (copiar) para a distribuidora em foco. */
export const listarRepasseProdutos = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((dados: unknown) => consultaRepasseSchema.parse(dados))
  .handler(async ({ data, context }): Promise<RepasseProduto[]> => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: linhas, error } = await supabaseAdmin
      .from("products")
      .select("id, name, sku, brand, price, stock, image_url, company_id")
      .eq("company_id", data.empresaId)
      .order("name", { ascending: true })
      .limit(60);
    if (error) throw new Error(error.message);
    return (linhas ?? []) as RepasseProduto[];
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
        sku: data.sku?.trim() || null,
        brand: data.marca?.trim() || null,
        price: data.preco ?? 0,
        cost_price: data.custo ?? null,
        category: data.categoria?.trim() || null,
        stock: data.estoque ?? 0,
        description: data.descricao?.trim() || null,
        image_url: data.imagemUrl?.trim() || null,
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
  .handler(async ({ data, context }): Promise<{ criados: number }> => {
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
      if (!p.id || p.name == null || p.sku == null || p.price == null) return [];
      return [{
        company_id: data.empresaAlvoId,
        source_product_id: p.id as string,
        resale_margin: data.margemPercent,
        name: p.name as string,
        sku: p.sku as string,
        brand: (p.brand as string | null) ?? null,
        internal_code: (p.internal_code as string | null) ?? "",
        category: (p.category as string | null) ?? null,
        description: (p.description as string | null) ?? null,
        stock: (p.stock as number | null) ?? 0,
        image_url: (p.image_url as string | null) ?? null,
        cost_price: Number(p.price),
        price: Math.round((Number(p.price) / fator) * 100) / 100,
      }];
    });
    if (!linhas.length) return { criados: 0 };

    for (let i = 0; i < linhas.length; i += 200) {
      const chunk = linhas.slice(i, i + 200);
      const { error: erroInsert } = await supabaseAdmin
        .from("products")
        .upsert(chunk, { onConflict: "company_id,sku,brand,internal_code" });
      if (erroInsert) throw new Error(erroInsert.message);
    }
    return { criados: linhas.length };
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

    const linhas = data.linhas.map((l) => ({
      company_id: data.empresaId,
      name: l.nome,
      sku: l.sku?.trim() || null,
      brand: l.marca?.trim() || null,
      price: l.preco ?? 0,
      cost_price: l.custo ?? null,
      category: l.categoria?.trim() || null,
      stock: l.estoque ?? 0,
      description: l.descricao?.trim() || null,
      image_url: l.imagemUrl?.trim() || null,
    }));

    const { error } = await supabaseAdmin.from("products").insert(linhas);
    if (error) throw new Error(error.message);
    return { criados: linhas.length };
  });
