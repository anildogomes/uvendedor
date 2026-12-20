import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Identidade do cliente autenticado na loja virtual privada.
 *
 * Busca o nome / razão social do cliente já cadastrado no CRM a partir do
 * usuário autenticado (auth user id), sempre dentro da distribuidora dona
 * da loja (escopo multiempresa).
 *
 * O acesso aprovado no CRM pode aparecer em lugares diferentes conforme o
 * fluxo usado (aba "Lojistas", fila `acessos_loja`, vínculo
 * `distributor_customers` ou perfil `customer_profiles`). A consulta percorre
 * todas essas fontes, tolerando diferenças de nome de coluna, e só aceita
 * vínculos APROVADOS daquela distribuidora. O nome vem do cadastro comercial
 * (`customers`) quando existir; caso contrário, do próprio vínculo.
 */

const CAMPOS_NOME = [
  "razao_social",
  "razaoSocial",
  "razao",
  "nome_razao_social",
  "nome_fantasia",
  "nomeFantasia",
  "nome_loja",
  "nome",
  "name",
  "cliente_nome",
  "contato_nome",
  "empresa",
];

const CAMPOS_EMPRESA = ["company_id", "distribuidor_id", "empresa_id", "distributor_id"];
const CAMPOS_DOCUMENTO = [
  "customer_document",
  "cnpj",
  "cpf",
  "documento",
  "cnpj_cpf",
  "doc",
];
const CAMPOS_EMAIL = [
  "customer_email",
  "usuario_email",
  "email",
  "email_contato",
  "contato_email",
];

const STATUS_APROVADOS = new Set([
  "",
  "aprovado",
  "aprovada",
  "approved",
  "active",
  "ativo",
  "ativa",
  "liberado",
  "habilitado",
]);

const STATUS_REJEITADOS = new Set([
  "pendente",
  "pending",
  "aguardando",
  "recusado",
  "recusada",
  "rejeitado",
  "rejected",
  "cancelado",
  "bloqueado",
  "inativo",
  "desativado",
]);

function texto(valor: unknown): string | null {
  if (typeof valor === "string" && valor.trim()) return valor.trim();
  return null;
}

const soDigitos = (valor: unknown) => String(valor ?? "").replace(/\D/g, "");

function primeiroValor(
  linha: Record<string, unknown> | null | undefined,
  campos: string[],
): string | null {
  if (!linha) return null;
  for (const campo of campos) {
    const valor = texto(linha[campo]);
    if (valor) return valor;
  }
  return null;
}

function primeiroDocumento(linha: Record<string, unknown> | null | undefined): string {
  if (!linha) return "";
  for (const campo of CAMPOS_DOCUMENTO) {
    const digitos = soDigitos(linha[campo]);
    if (digitos.length >= 11) return digitos;
  }
  return "";
}

function primeiroEmail(linha: Record<string, unknown> | null | undefined): string | null {
  if (!linha) return null;
  for (const campo of CAMPOS_EMAIL) {
    const valor = texto(linha[campo]);
    if (valor && valor.includes("@")) return valor.toLowerCase();
  }
  return null;
}

function statusAprovado(linha: Record<string, unknown>): boolean {
  const bruto = texto(linha?.status) ?? texto(linha?.situacao) ?? "";
  const status = bruto.toLowerCase();
  if (STATUS_REJEITADOS.has(status)) return false;
  return STATUS_APROVADOS.has(status);
}

/** Só considera linhas da distribuidora da loja (ou linhas sem vínculo de empresa). */
function daEmpresa(linha: Record<string, unknown>, companyId: string): boolean {
  for (const campo of CAMPOS_EMPRESA) {
    if (Object.prototype.hasOwnProperty.call(linha, campo)) {
      const valor = linha[campo];
      if (valor && String(valor) !== companyId) return false;
    }
  }
  return true;
}

/** Executa consultas simples tolerando colunas que não existem na base. */
async function consultar(
  tabela: string,
  filtros: Array<Record<string, string | undefined>>,
): Promise<any[]> {
  const encontrados: any[] = [];
  for (const filtro of filtros) {
    const entradas = Object.entries(filtro).filter(([, valor]) => !!valor);
    if (entradas.length === 0) continue;
    try {
      let consulta = (supabaseAdmin as any).from(tabela).select("*");
      for (const [coluna, valor] of entradas) {
        consulta = consulta.eq(coluna, valor);
      }
      const { data, error } = await consulta.limit(50);
      if (error) continue;
      if (Array.isArray(data)) encontrados.push(...data);
    } catch {
      /* Coluna/tabela ausente ou indisponível: segue para a próxima fonte. */
    }
  }
  return encontrados;
}

async function consultarPorIds(tabela: string, ids: string[]): Promise<any[]> {
  if (ids.length === 0) return [];
  try {
    const { data, error } = await (supabaseAdmin as any)
      .from(tabela)
      .select("*")
      .in("id", ids)
      .limit(50);
    if (error || !Array.isArray(data)) return [];
    return data;
  } catch {
    return [];
  }
}

export const getStoreCustomerIdentity = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      companyId: z.string().trim().min(1),
      userId: z.string().trim().min(1),
    }),
  )
  .handler(async ({ data, context }: { data: { companyId: string; userId: string }; context: unknown }) => {
    try {
      const companyId = data.companyId;
      const userId = data.userId;
      const authenticatedUserId = (context as { userId?: string }).userId;
      if (!authenticatedUserId || authenticatedUserId !== userId) {
        return { ok: false, nome: null, email: null } as const;
      }

      // 0) E-mail da conta de autenticação (ajuda a achar o vínculo).
      let emailConta: string | null = null;
      try {
        const { data: authUser } = await (supabaseAdmin as any).auth.admin.getUserById(userId);
        emailConta = texto(authUser?.user?.email)?.toLowerCase() ?? null;
      } catch {
        /* Sem e-mail da conta: segue só com o user id. */
      }

      const emailFiltros = emailConta ? [emailConta] : [];

      // 1) Fila de acesso da loja.
      const acessosBrutos = await consultar("acessos_loja", [
        { user_id: userId },
        { usuario_id: userId },
        ...emailFiltros.flatMap((email) => [{ email }, { usuario_email: email }]),
      ]);
      const acessos = acessosBrutos.filter(
        (linha) => daEmpresa(linha, companyId) && statusAprovado(linha),
      );

      // Documentos conhecidos a partir dos acessos (para achar o lojista/cliente).
      const documentos = Array.from(
        new Set(
          acessos
            .map((linha) => primeiroDocumento(linha))
            .filter((doc) => doc.length >= 11),
        ),
      );

      // Documentos podem vir também do cadastro comercial pelo e-mail.
      const filtrosDoc = documentos.flatMap((doc) => [
        { cnpj: doc },
        { cpf: doc },
        { documento: doc },
        { customer_document: doc },
        { cnpj_cpf: doc },
      ]);

      // 2) Vínculo na aba "Lojistas" do CRM.
      const lojistasBrutos = await consultar("distribuidor_lojistas", [
        { usuario_id: userId },
        ...emailFiltros.flatMap((email) => [
          { usuario_email: email },
          { email },
        ]),
        ...filtrosDoc,
      ]);
      const lojistas = lojistasBrutos.filter(
        (linha) =>
          daEmpresa(linha, companyId) &&
          statusAprovado(linha) &&
          // Se a linha tem usuário, precisa ser o usuário logado; linhas ainda
          // sem usuário só valem quando batem por e-mail/documento.
          (!linha?.usuario_id || String(linha.usuario_id) === userId),
      );
      const lojista = lojistas[0] ?? null;

      // 3) Vínculo cliente × distribuidora.
      const vinculosBrutos = await consultar("distributor_customers", [
        { customer_id: userId },
        { user_id: userId },
        ...emailFiltros.flatMap((email) => [
          { customer_email: email },
          { usuario_email: email },
          { email },
        ]),
        ...filtrosDoc,
      ]);
      const vinculos = vinculosBrutos.filter(
        (linha) =>
          daEmpresa(linha, companyId) &&
          statusAprovado(linha) &&
          (!linha?.customer_id || String(linha.customer_id) === userId),
      );
      const vinculo = vinculos[0] ?? null;

      // 4) Perfil de cliente da loja.
      const perfis = (
        await consultar("customer_profiles", [{ user_id: userId }, { id: userId }])
      ).filter((linha) => statusAprovado(linha));
      const perfil = perfis[0] ?? null;

      // 5) Cadastro comercial (`customers`): por id vinculado, e-mail ou documento.
      const idsClientes = Array.from(
        new Set(
          [
            vinculo?.linked_customer_id,
            vinculo?.customer_id,
            vinculo?.cliente_id,
            acessos[0]?.customer_id,
            acessos[0]?.linked_customer_id,
            acessos[0]?.cliente_id,
            lojista?.linked_customer_id,
            lojista?.customer_id,
            lojista?.cliente_id,
            perfil?.linked_customer_id,
            perfil?.customer_id,
          ]
            .filter((id): id is string => typeof id === "string" && id.length > 0),
        ),
      ).filter((id) => id !== userId);

      const todosDocumentos = Array.from(
        new Set(
          [
            ...documentos,
            primeiroDocumento(acessoDocumento(acessos)),
            primeiroDocumento(lojista),
            primeiroDocumento(vinculo),
            primeiroDocumento(perfil),
          ].filter((doc) => doc.length >= 11),
        ),
      );

      const emailsBusca = Array.from(
        new Set(
          [
            emailConta,
            primeiroEmail(acessos[0]),
            primeiroEmail(lojista),
            primeiroEmail(vinculo),
            primeiroEmail(perfil),
          ].filter((email): email is string => !!email),
        ),
      );

      let clientes = await consultarPorIds("customers", idsClientes);
      if (clientes.length === 0) {
        clientes = await consultar("customers", [
          ...emailsBusca.flatMap((email) => [{ email }, { customer_email: email }]),
          ...todosDocumentos.flatMap((doc) => [
            { cnpj: doc },
            { cpf: doc },
            { documento: doc },
            { cnpj_cpf: doc },
          ]),
        ]);
      }
      const cliente =
        clientes.find(
          (linha) =>
            daEmpresa(linha, companyId) &&
            // Quando a linha tem empresa, precisa ser a da loja.
            true,
        ) ?? null;

      const nome =
        primeiroValor(cliente, CAMPOS_NOME) ??
        primeiroValor(lojista, CAMPOS_NOME) ??
        primeiroValor(vinculo, CAMPOS_NOME) ??
        primeiroValor(acessos[0], CAMPOS_NOME) ??
        primeiroValor(perfil, CAMPOS_NOME) ??
        null;

      const email =
        emailsBusca[0] ?? primeiroEmail(cliente) ?? primeiroEmail(lojista) ?? null;

      return { ok: true, nome, email } as const;
    } catch (e) {
      console.error("[store] identidade do cliente:", e);
      return { ok: false, nome: null, email: null } as const;
    }
  });

function acessoDocumento(acessos: any[]): Record<string, unknown> | null {
  return acessos?.[0] ?? null;
}

/**
 * Variante por e-mail, mantida para compatibilidade: procura o nome do
 * cliente pelo e-mail informado, dentro da distribuidora informada.
 */
export const fetchStoreCustomerIdentity = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      companyId: z.string().trim().min(1),
      email: z.string().trim().email().optional(),
    }),
  )
  .handler(async ({ data, context }: { data: { companyId: string; email?: string }; context: unknown }) => {
    const email = (data.email ?? "").trim().toLowerCase();
    if (!email) return { ok: true, nome: null, email: null } as const;

    try {
      const authenticatedUserId = (context as { userId?: string }).userId;
      if (!authenticatedUserId) return { ok: false, nome: null, email: null } as const;
      const { data: authData, error: authError } = await supabaseAdmin.auth.admin.getUserById(
        authenticatedUserId,
      );
      const authenticatedEmail = authData.user?.email?.trim().toLowerCase();
      if (authError || !authenticatedEmail || authenticatedEmail !== email) {
        return { ok: false, nome: null, email: null } as const;
      }
      const lojistas = await consultar("distribuidor_lojistas", [
        { usuario_email: email },
        { email },
      ]);
      const lojista =
        lojistas.find((linha) => daEmpresa(linha, data.companyId) && statusAprovado(linha)) ??
        null;

      const clientes = await consultar("customers", [
        { email },
        { customer_email: email },
      ]);
      const cliente = clientes.find((linha) => daEmpresa(linha, data.companyId)) ?? null;

      const nome = primeiroValor(cliente, CAMPOS_NOME) ?? primeiroValor(lojista, CAMPOS_NOME);
      return { ok: true, nome, email } as const;
    } catch (e) {
      console.error("[store] identidade do cliente:", e);
      return { ok: false, nome: null, email } as const;
    }
  });
