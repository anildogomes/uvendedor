import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { safeStoreRecoveryOrigin, storeRecoveryPath } from "@/lib/store-recovery";

/**
 * REDEFINIÇÃO DE SENHA DO LOJISTA DA LOJA VIRTUAL PRIVADA.
 *
 * Fluxo:
 *  1) Na loja, o lojista clica em "Esqueceu sua senha?" informando o
 *     e-mail ou CNPJ usado no login. O pedido é gravado em
 *     `loja_redefinicoes_senha` (status `pendente`).
 *  2) No CRM (Meu site → Personalizar loja → Lojistas) o pedido aparece em
 *     "Pendentes" com os botões "Confirmar pedido" (WhatsApp perguntando se
 *     o lojista realmente pediu a redefinição) e "Nova senha" (gera o link
 *     de redefinição e abre o WhatsApp do lojista com o link).
 */

const onlyDigits = (value: unknown) => String(value ?? "").replace(/\D/g, "");

function isMissingRelation(error: unknown): boolean {
  const code = String((error as { code?: string })?.code ?? "");
  const message = String((error as { message?: string })?.message ?? "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    code === "PGRST202" ||
    message.includes("does not exist") ||
    message.includes("não existe") ||
    message.includes("schema cache")
  );
}

const solicitarSchema = z.object({
  companyId: z.string().uuid(),
  identificador: z.string().trim().min(3),
  email: z.string().trim().nullable().optional(),
  telefone: z.string().trim().nullable().optional(),
  nome: z.string().trim().nullable().optional(),
  cnpj: z.string().trim().nullable().optional(),
  slug: z.string().trim().nullable().optional(),
});

export const solicitarRedefinicaoSenhaServer = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => solicitarSchema.parse(d))
  .handler(async ({ data }: { data: z.infer<typeof solicitarSchema> }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (!supabaseAdmin) return { ok: false, mensagem: "Servidor indisponível." };

    try {
      const digitos = onlyDigits(data.identificador);
      const cnpj = onlyDigits(data.cnpj) || (digitos.length >= 11 ? digitos : "");
      let email = String(data.email ?? "").trim();
      if (!email && data.identificador.includes("@")) email = data.identificador.trim();
      let telefone = String(data.telefone ?? "").trim();
      let nome = String(data.nome ?? "").trim();
      let usuarioId: string | null = null;

      // Completa os dados a partir do vínculo do lojista com a distribuidora
      // (quando existir): telefone é o contato usado no WhatsApp do CRM.
      try {
        let consulta = (supabaseAdmin as any)
          .from("distribuidor_lojistas")
          .select("usuario_id,nome_loja,nome_fantasia,razao_social,cnpj,telefone")
          .eq("distribuidor_id", data.companyId);
        if (cnpj) consulta = consulta.eq("cnpj", cnpj);
        else if (email) consulta = consulta.eq("email", email);
        else consulta = null;
        if (consulta) {
          const { data: vinculo } = await consulta.maybeSingle();
          if (vinculo) {
            usuarioId = vinculo.usuario_id ?? null;
            telefone = telefone || String(vinculo.telefone ?? "");
            nome =
              nome ||
              String(vinculo.nome_fantasia ?? vinculo.nome_loja ?? vinculo.razao_social ?? "");
          }
        }
      } catch {
        /* vínculo ausente: segue com os dados informados */
      }

      if (!email && usuarioId) {
        try {
          const { data: perfil } = await (supabaseAdmin as any)
            .from("profiles")
            .select("email,name")
            .eq("id", usuarioId)
            .maybeSingle();
          email = String(perfil?.email ?? "").trim();
          nome = nome || String(perfil?.name ?? "").trim();
        } catch {
          /* sem perfil */
        }
      }

      // O fluxo público não cria nem altera solicitações persistentes e
      // nunca devolve um token. O Supabase envia a recuperação diretamente
      // ao e-mail, que é a prova de posse necessária para trocar a senha.
      if (!email) return { ok: true };
      const { getRequest } = await import("@tanstack/react-start/server");
      const requestOrigin = getRequest()?.headers?.get("origin") ?? "";
      const origin = safeStoreRecoveryOrigin(requestOrigin) ?? "https://uvendedor.com";
      const { createClient } = await import("@supabase/supabase-js");
      const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? "";
      const key =
        process.env.SUPABASE_PUBLISHABLE_KEY ??
        process.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
        process.env.SUPABASE_ANON_KEY ??
        process.env.VITE_SUPABASE_ANON_KEY ??
        "";
      if (!url || !key) return { ok: false, mensagem: "Servidor indisponível." };
      const publicClient = createClient(url, key, {
        auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
      });
      const { error } = await publicClient.auth.resetPasswordForEmail(email, {
        redirectTo: `${origin}${storeRecoveryPath(data.slug)}`,
      });
      if (error) console.error("[store] envio de recuperação:", error.message);
      // Resposta uniforme: não revela se o e-mail possui conta.
      return { ok: true };
    } catch (e) {
      console.error("[store] pedido de nova senha:", e);
      return { ok: false, mensagem: "Não foi possível registrar o pedido agora." };
    }
  });

const listarSchema = z.object({ companyId: z.string().uuid() });

export type RedefinicaoSenhaRow = {
  id: string;
  identificador: string;
  usuario_id: string | null;
  nome: string | null;
  cnpj: string | null;
  email: string | null;
  telefone: string | null;
  slug: string | null;
  status: string;
  criado_em: string | null;
};

export const listarRedefinicoesSenhaServer = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => listarSchema.parse(d))
  .handler(async ({ data, context }: { data: { companyId: string }; context: unknown }) => {
    const ctx = context as { supabase: import("@supabase/supabase-js").SupabaseClient<import("@/integrations/supabase/types").Database>; userId: string };
    const { requireStoreManager } = await import("@/lib/store-manager-access.server");
    await requireStoreManager(ctx.supabase, ctx.userId, data.companyId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (!supabaseAdmin) return { rows: [] as RedefinicaoSenhaRow[], disponivel: false };

    try {
      const { data: rows, error } = await (supabaseAdmin as any)
        .from("loja_redefinicoes_senha")
        .select("id,identificador,usuario_id,nome,cnpj,email,telefone,slug,status,criado_em")
        .eq("distribuidor_id", data.companyId)
        .eq("status", "pendente")
        .order("criado_em", { ascending: false });
      if (error) {
        if (!isMissingRelation(error)) {
          console.error("[crm] pedidos de nova senha:", error.message);
        }
        return { rows: [] as RedefinicaoSenhaRow[], disponivel: false };
      }
      return { rows: (rows ?? []) as RedefinicaoSenhaRow[], disponivel: true };
    } catch (e) {
      console.error("[crm] pedidos de nova senha:", e);
      return { rows: [] as RedefinicaoSenhaRow[], disponivel: false };
    }
  });

const linkSchema = z.object({
  companyId: z.string().uuid(),
  id: z.string().trim().min(1),
  origin: z.string().trim().min(1),
  slugFallback: z.string().trim().nullable().optional(),
});

export const gerarLinkNovaSenhaServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => linkSchema.parse(d))
  .handler(async ({ data, context }: { data: z.infer<typeof linkSchema>; context: unknown }) => {
    const ctx = context as { supabase: import("@supabase/supabase-js").SupabaseClient<import("@/integrations/supabase/types").Database>; userId: string };
    const { requireStoreManager } = await import("@/lib/store-manager-access.server");
    await requireStoreManager(ctx.supabase, ctx.userId, data.companyId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (!supabaseAdmin) return { ok: false, mensagem: "Servidor indisponível." };

    try {
      const { data: pedido } = await (supabaseAdmin as any)
        .from("loja_redefinicoes_senha")
        .select("id,usuario_id,nome,cnpj,email,telefone,slug,status")
        .eq("id", data.id)
        .eq("distribuidor_id", data.companyId)
        .maybeSingle();
      if (!pedido) return { ok: false, mensagem: "Pedido não encontrado." };

      let email = String(pedido.email ?? "").trim();
      if (!email && pedido.identificador?.includes?.("@")) email = pedido.identificador;

      // Sem e-mail no pedido: procura no perfil do usuário ou no Auth pelo documento.
      if (!email && pedido.usuario_id) {
        try {
          const { data: perfil } = await (supabaseAdmin as any)
            .from("profiles")
            .select("email")
            .eq("id", pedido.usuario_id)
            .maybeSingle();
          email = String(perfil?.email ?? "").trim();
        } catch {
          /* ignora */
        }
      }
      if (!email && pedido.cnpj) {
        try {
          const { data: achado } = await (supabaseAdmin as any)
            .from("distribuidor_lojistas")
            .select("usuario_id")
            .eq("distribuidor_id", data.companyId)
            .eq("cnpj", pedido.cnpj)
            .maybeSingle();
          if (achado?.usuario_id) {
            const { data: perfil } = await (supabaseAdmin as any)
              .from("profiles")
              .select("email")
              .eq("id", achado.usuario_id)
              .maybeSingle();
            email = String(perfil?.email ?? "").trim();
          }
        } catch {
          /* ignora */
        }
      }
      if (!email) {
        return {
          ok: false,
          mensagem:
            "Não encontramos o e-mail deste lojista para gerar o link de nova senha. Atualize o cadastro no botão de editar e tente novamente.",
        };
      }

      const slug = String(pedido.slug ?? data.slugFallback ?? "").trim();
      const origem = safeStoreRecoveryOrigin(data.origin);
      if (!origem) return { ok: false, mensagem: "O endereço de retorno não é permitido." };
      // Página PRÓPRIA de nova senha (rota de primeiro nível). O link é montado
      // direto para ela com o token_hash: assim o lojista sempre cai na tela de
      // troca de senha, sem depender do redirecionamento do Supabase (que, fora
      // da lista de URLs permitidas, cai no Site URL — o login do portal).
      const redirectTo = `${origem}${storeRecoveryPath(slug)}`;

      const { data: gerado, error } = await (supabaseAdmin as any).auth.admin.generateLink({
        type: "recovery",
        email,
        options: { redirectTo },
      });
      if (error) {
        console.error("[crm] link de nova senha:", error.message);
        return { ok: false, mensagem: "Não foi possível gerar o link de nova senha agora." };
      }
      const tokenHash: string = String(gerado?.properties?.hashed_token ?? "");
      const actionLink: string = String(gerado?.properties?.action_link ?? "");
      if (!tokenHash && !actionLink) {
        return { ok: false, mensagem: "Não foi possível gerar o link de nova senha agora." };
      }

      const parametros = new URLSearchParams({ type: "recovery" });
      if (slug) parametros.set("slug", slug);
      const linkFinal = tokenHash
        ? `${origem}/redefinir-senha?token_hash=${encodeURIComponent(tokenHash)}&${parametros.toString()}`
        : actionLink;


      await (supabaseAdmin as any)
        .from("loja_redefinicoes_senha")
        .update({ status: "link_enviado", atualizado_em: new Date().toISOString() })
        .eq("id", data.id);

      return { ok: true, link: linkFinal, email };
    } catch (e) {
      console.error("[crm] link de nova senha:", e);
      return { ok: false, mensagem: "Não foi possível gerar o link de nova senha agora." };
    }
  });
