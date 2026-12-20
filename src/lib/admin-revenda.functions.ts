import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createSupabaseServerClient } from "@/integrations/supabase/client.server";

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

/**
 * Lista as empresas (distribuidoras) do SaaS para a tela de busca da aba Revenda.
 * Somente administradores do SaaS podem acessar.
 */
export const listRevendaEmpresas = createServerFn({ method: "GET" }).handler(
  async (): Promise<RevendaEmpresa[]> => {
    const supabase = await createSupabaseServerClient();
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData?.user) throw new Error("Nao autenticado");

    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", userData.user.id)
      .maybeSingle();

    if (profile?.role !== "admin") throw new Error("Sem permissao de administrador");

    const { data, error } = await supabase
      .from("companies")
      .select("id, name, slug")
      .order("name", { ascending: true });

    if (error) throw new Error(error.message);
    return (data ?? []) as RevendaEmpresa[];
  },
);

const buscaSchema = z.object({
  termo: z.string().min(2),
  empresaId: z.string().optional(),
});

/**
 * Busca global (empresas, produtos e pedidos) para a aba Revenda do gerenciador.
 */
export const buscarRevenda = createServerFn({ method: "POST" })
  .inputValidator((dados) => buscaSchema.parse(dados))
  .handler(async ({ dados }): Promise<RevendaResultado[]> => {
    const supabase = await createSupabaseServerClient();
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData?.user) throw new Error("Nao autenticado");

    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", userData.user.id)
      .maybeSingle();

    if (profile?.role !== "admin") throw new Error("Sem permissao de administrador");

    const termo = dados.termo.trim();
    const like = `%${termo}%`;
    const filtroEmpresa = dados.empresaId ? dados.empresaId : undefined;

    const [{ data: empresas }, { data: produtos }, { data: pedidos }] = await Promise.all([
      supabase
        .from("companies")
        .select("id, name")
        .ilike("name", like)
        .limit(10),
      supabase
        .from("products")
        .select("id, name, sku, company_id, companies(name)")
        .ilike("name", like)
        .limit(20),
      supabase
        .from("orders")
        .select("id, number, customer_name, total, company_id, companies(name)")
        .ilike("customer_name", like)
        .limit(20),
    ]);

    const resultados: RevendaResultado[] = [];

    for (const empresa of empresas ?? []) {
      if (filtroEmpresa && empresa.id !== filtroEmpresa) continue;
      resultados.push({
        tipo: "empresa",
        id: empresa.id,
        titulo: empresa.name,
        descricao: "Distribuidora",
        empresa: empresa.name,
      });
    }

    for (const produto of produtos ?? []) {
      const empresaNome = (produto as { companies?: { name?: string } | null }).companies?.name ?? "-";
      if (filtroEmpresa && produto.company_id !== filtroEmpresa) continue;
      resultados.push({
        tipo: "produto",
        id: produto.id,
        titulo: produto.name,
        descricao: `SKU ${produto.sku}`,
        empresa: empresaNome,
      });
    }

    for (const pedido of pedidos ?? []) {
      const empresaNome = (pedido as { companies?: { name?: string } | null }).companies?.name ?? "-";
      if (filtroEmpresa && pedido.company_id !== filtroEmpresa) continue;
      resultados.push({
        tipo: "venda",
        id: pedido.id,
        titulo: pedido.customer_name || `Pedido ${pedido.number ?? ""}`,
        descricao: `Pedido ${pedido.number ?? "-"}`,
        empresa: empresaNome,
      });
    }

    return resultados;
  });
