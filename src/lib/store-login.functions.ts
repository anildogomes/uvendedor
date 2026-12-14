import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * LOGIN DA LOJA VIRTUAL PRIVADA (roda no servidor).
 *
 * Por que existe: o projeto tem o login por e-mail do Auth desativado
 * ("email logins are disabled"), então `signInWithPassword` no navegador
 * sempre falha e o visitante nunca entra — mesmo com o acesso já
 * aprovado no CRM. Aqui a senha é conferida no próprio banco (crypt sobre
 * o hash guardado em auth.users) e a sessão é emitida pelo servidor.
 *
 * Regras:
 * - aceita e-mail OU CNPJ/CPF como identificador;
 * - só autentica clientes da distribuidora dona da loja acessada
 *   (nunca consulta clientes de outra distribuidora);
 * - exige vínculo aprovado (autorização no CRM);
 * - não cria nem altera nenhum cadastro.
 */

const loginSchema = z.object({
  companyId: z.string().min(1),
  identifier: z.string().min(1),
  password: z.string().min(1),
});

export function normalizeStoreIdentifier(identifier: string): {
  tipo: "email" | "documento";
  valor: string;
} {
  const bruto = (identifier || "").trim();
  if (bruto.includes("@")) return { tipo: "email", valor: bruto.toLowerCase() };
  return { tipo: "documento", valor: bruto.replace(/\D+/g, "") };
}

export function maskStoreDocument(documento: string): string {
  const d = (documento || "").replace(/\D+/g, "");
  if (d.length === 11) return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`;
  if (d.length === 14) return `**.***.${d.slice(5, 8)}/0000-${d.slice(12)}`;
  return d ? `**${d.slice(-2)}` : "";
}

const MENSAGENS = {
  nao_encontrado:
    "Não encontramos seu cadastro nesta distribuidora. Confira os dados ou solicite uma análise comercial.",
  nao_aprovado:
    "Seu cadastro ainda não foi aprovado pela distribuidora. Assim que o acesso for liberado você poderá entrar.",
  senha_invalida: "Usuário ou senha incorretos. Verifique os dados e tente novamente.",
  sem_conta:
    "Este cliente ainda não possui usuário de acesso. Use a opção de ativação para cadastrar sua senha.",
  erro: "Não foi possível entrar agora. Tente novamente em instantes.",
};

export const storeLoginMessages = MENSAGENS;

function texto(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const t = valor.trim();
  return t ? t : null;
}

function digitos(valor: unknown): string {
  return typeof valor === "string" ? valor.replace(/\D+/g, "") : "";
}

function env(...names: string[]): string | undefined {
  for (const name of names) {
    const value = process.env[name];
    if (value) return value;
  }
  return undefined;
}

type Cliente = {
  nome: string | null;
  email: string | null;
  documento: string | null;
  userId: string | null;
  aprovado: boolean;
};

const STATUS_APROVADOS = [
  "aprovado",
  "approved",
  "autorizado",
  "authorized",
  "ativo",
  "active",
  "liberado",
];

function aprovadoDoVinculo(linha: Record<string, unknown>): boolean {
  if (linha.aprovado === true) return true;
  const status = String(linha.status || linha.situacao || "").toLowerCase();
  return STATUS_APROVADOS.includes(status);
}

/**
 * Localiza o cliente SOMENTE dentro da distribuidora informada.
 * Fontes: base de clientes (`customers`) e a fila de lojistas do CRM
 * (`distribuidor_lojistas`), ambas filtradas pela distribuidora da loja.
 */
async function localizarCliente(
  supabase: any,
  companyId: string,
  email: string | null,
  documento: string,
): Promise<Cliente | null> {
  const encontrados: Cliente[] = [];

  // 1) base de clientes da distribuidora
  for (const coluna of ["company_id", "empresa_id", "distribuidora_id"]) {
    try {
      const { data, error } = await supabase
        .from("customers")
        .select("*")
        .eq(coluna, companyId)
        .limit(500);
      if (error || !Array.isArray(data)) continue;
      for (const row of data as any[]) {
        const linha = row as Record<string, unknown>;
        const doc = digitos(linha.cnpj || linha.cpf || linha.document || linha.documento);
        const mail = texto(linha.email);
        const bateDocumento = Boolean(documento) && doc === documento;
        const bateEmail = Boolean(email) && mail?.toLowerCase() === email;
        if (!bateDocumento && !bateEmail) continue;
        encontrados.push({
          nome: texto(linha.name || linha.nome || linha.razao_social),
          email: mail,
          documento: doc || null,
          userId: null,
          // presente na base de clientes da distribuidora = aprovado
          aprovado: true,
        });
      }
      if (encontrados.length) break;
    } catch {
      /* tenta a próxima coluna */
    }
  }

  // 2) fila de lojistas do CRM (Personalizar loja > Lojistas)
  try {
    const { data, error } = await supabase
      .from("distribuidor_lojistas")
      .select("*")
      .eq("distribuidor_id", companyId)
      .limit(500);
    if (!error && Array.isArray(data)) {
      for (const row of data as any[]) {
        const linha = row as Record<string, unknown>;
        const doc = digitos(linha.cnpj || linha.cpf || linha.documento || linha.document);
        const mail = texto(linha.email);
        const bateDocumento = Boolean(documento) && doc === documento;
        const bateEmail = Boolean(email) && mail?.toLowerCase() === email;
        if (!bateDocumento && !bateEmail) continue;
        encontrados.push({
          nome: texto(linha.nome || linha.nome_loja || linha.nome_fantasia || linha.razao_social),
          email: mail,
          documento: doc || null,
          userId: texto(linha.user_id || linha.usuario_id),
          aprovado: aprovadoDoVinculo(linha),
        });
      }
    }
  } catch {
    /* tabela ausente em bases antigas */
  }

  if (!encontrados.length) return null;
  return encontrados.find((c) => c.aprovado) || encontrados[0];
}

async function emailDoUsuario(supabase: any, userId: string): Promise<string | null> {
  try {
    const { data, error } = await supabase.auth.admin.getUserById(userId);
    if (error || !data?.user?.email) return null;
    return data.user.email;
  } catch {
    return null;
  }
}

/**
 * Confere a senha no banco: a função SQL compara o hash (crypt) com o
 * hash guardado em auth.users e devolve o id do usuário quando confere.
 */
async function conferirSenha(
  supabase: any,
  email: string,
  password: string,
): Promise<string | null> {
  try {
    const { data, error } = await supabase.rpc("store_customer_password_check", {
      p_email: email,
      p_password: password,
    });
    if (error) return null;
    return typeof data === "string" && data ? data : null;
  } catch {
    return null;
  }
}

function urlPublica(): string | undefined {
  return env("SUPABASE_URL", "VITE_SUPABASE_URL", "PUBLIC_SUPABASE_URL");
}

function chaveAnon(): string | undefined {
  return env(
    "SUPABASE_ANON_KEY",
    "SUPABASE_PUBLISHABLE_KEY",
    "VITE_SUPABASE_ANON_KEY",
  );
}

async function clienteAnon() {
  const url = urlPublica();
  const key = chaveAnon();
  if (!url || !key) return null;
  const { createClient } = await import("@supabase/supabase-js");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * Emite a sessão do cliente sem depender do login por e-mail do Auth:
 * o admin gera um link mágico (sem enviar e-mail) e o token é validado
 * pela API pública, devolvendo uma sessão real.
 */
async function emitirSessao(
  supabaseAdmin: any,
  email: string,
): Promise<{ accessToken: string; refreshToken: string } | null> {
  const anon = await clienteAnon();
  if (!anon) return null;

  // 1) link mágico gerado pelo admin (não envia e-mail)
  try {
    const { data, error } = await supabaseAdmin.auth.admin.generateLink({
      type: "magiclink",
      email,
    });
    const hashedToken = data?.properties?.hashed_token;
    if (!error && hashedToken) {
      const { data: sessao, error: erroSessao } = await anon.auth.verifyOtp({
        token_hash: hashedToken,
        type: "magiclink",
      });
      if (!erroSessao && sessao?.session) {
        return {
          accessToken: sessao.session.access_token,
          refreshToken: sessao.session.refresh_token ?? "",
        };
      }
    }
  } catch {
    /* tenta a estratégia seguinte */
  }

  // 2) fallback: senha conferida no servidor + link de redefinição com token
  try {
    const { data, error } = await supabaseAdmin.auth.admin.generateLink({
      type: "recovery",
      email,
    });
    const hashedToken = data?.properties?.hashed_token;
    if (!error && hashedToken) {
      const { data: sessao, error: erroSessao } = await anon.auth.verifyOtp({
        token_hash: hashedToken,
        type: "recovery",
      });
      if (!erroSessao && sessao?.session) {
        return {
          accessToken: sessao.session.access_token,
          refreshToken: sessao.session.refresh_token ?? "",
        };
      }
    }
  } catch {
    /* sem sessão */
  }

  return null;
}

export const signInStoreCustomer = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => loginSchema.parse(d))
  .handler(
    async ({
      data,
    }: {
      data: z.infer<typeof loginSchema>;
    }): Promise<{
      ok: boolean;
      accessToken?: string;
      refreshToken?: string;
      email?: string;
      nome?: string | null;
      codigo?: string;
      mensagem?: string;
    }> => {
      const companyId = data.companyId.trim();
      const identifier = data.identifier.trim();
      const password = data.password;
      const { tipo, valor } = normalizeStoreIdentifier(identifier);
      const emailInformado = tipo === "email" ? valor : null;
      const documentoInformado = tipo === "documento" ? valor : "";

      try {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

        const cliente = await localizarCliente(
          supabaseAdmin,
          companyId,
          emailInformado,
          documentoInformado,
        );

        if (!cliente) {
          return { ok: false, codigo: "nao_encontrado", mensagem: MENSAGENS.nao_encontrado };
        }
        if (!cliente.aprovado) {
          return { ok: false, codigo: "nao_aprovado", mensagem: MENSAGENS.nao_aprovado };
        }

        let email = cliente.email;
        if (!email && cliente.userId) {
          email = await emailDoUsuario(supabaseAdmin, cliente.userId);
        }
        if (!email) {
          return { ok: false, codigo: "sem_conta", mensagem: MENSAGENS.sem_conta };
        }

        const userId = await conferirSenha(supabaseAdmin, email, password);
        if (!userId) {
          return { ok: false, codigo: "senha_invalida", mensagem: MENSAGENS.senha_invalida };
        }
        if (cliente.userId && cliente.userId !== userId) {
          // A senha confere, mas para outra conta: não entra.
          return { ok: false, codigo: "senha_invalida", mensagem: MENSAGENS.senha_invalida };
        }

        const session = await emitirSessao(supabaseAdmin, email);
        if (!session) {
          return { ok: false, codigo: "erro", mensagem: MENSAGENS.erro };
        }

        return {
          ok: true,
          accessToken: session.accessToken,
          refreshToken: session.refreshToken,
          email,
          nome: cliente.nome,
        };
      } catch {
        return { ok: false, codigo: "erro", mensagem: MENSAGENS.erro };
      }
    },
  );
