import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export type StoreOrderInput = {
  slug: string;
  customer: { name: string; phone?: string | null; company?: string | null; notes?: string | null };
  /**
   * `price` é apenas informativo: o servidor SEMPRE recalcula o valor a
   * partir do catálogo da loja (ou do preço protegido do lojista aprovado).
   * `null` significa "sob consulta" (a distribuidora não publica o preço).
   */
  items: { product_id: string; name: string; sku?: string | null; price?: number | null; qty: number }[];
  /** Condições de pagamento pretendidas pelo lojista. */
  payment?: { installments: number; interval_days: number } | null;
};

const orderSchema = z.object({
  slug: z.string().trim().min(1).max(120),
  customer: z.object({
    name: z.string().trim().min(1, "Nome obrigatório").max(150),
    phone: z.string().trim().max(40).nullish(),
    company: z.string().trim().max(150).nullish(),
    notes: z.string().trim().max(2000).nullish(),
  }),
  items: z
    .array(
      z.object({
        product_id: z.string().uuid(),
        name: z.string().max(500),
        sku: z.string().max(200).nullish(),
        price: z.number().nullable().optional(),
        qty: z.number().int().min(1).max(100000),
      }),
    )
    .min(1, "Carrinho vazio")
    .max(500),
  payment: z
    .object({
      installments: z.number().int().min(1).max(120),
      interval_days: z.number().int().min(0).max(3650),
    })
    .nullish(),
});

/**
 * Identifica o usuário autenticado a partir do token da requisição.
 * O ID NUNCA vem do corpo da requisição: é sempre lido do JWT validado
 * pelo Supabase Auth (auth.uid()).
 */
async function resolveAuthenticatedUserId(): Promise<string | null> {
  try {
    const { getRequest } = await import("@tanstack/react-start/server");
    const { createClient } = await import("@supabase/supabase-js");

    const request = getRequest();
    const header = request?.headers?.get("authorization");
    if (!header?.startsWith("Bearer ")) return null;
    const token = header.slice("Bearer ".length).trim();
    if (!token) return null;

    const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
    const key =
      process.env.SUPABASE_PUBLISHABLE_KEY ??
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
      process.env.SUPABASE_ANON_KEY ??
      process.env.VITE_SUPABASE_ANON_KEY;
    if (!url || !key) return null;

    const client = createClient(url, key, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
    });

    const { data, error } = await client.auth.getClaims(token);
    if (error || !data?.claims?.sub) return null;
    return data.claims.sub;
  } catch {
    return null;
  }
}

type BuyerContext = {
  userId: string;
  profileId: string | null;
  profileStatus: string | null;
  relationship: string | null;
  linkedCustomerId: string | null;
  profileName: string | null;
};

/**
 * Resolve (no banco) o contexto de compra do solicitante:
 * perfil global de lojista e vínculo com a distribuidora.
 */
async function resolveBuyer(
  supabaseAdmin: any,
  userId: string,
  companyId: string,
): Promise<BuyerContext> {
  const { data: profile } = await supabaseAdmin
    .from("customer_profiles")
    .select("id, status, name")
    .eq("user_id", userId)
    .maybeSingle();

  const context: BuyerContext = {
    userId,
    profileId: profile?.id ?? null,
    profileStatus: profile?.status ?? null,
    relationship: null,
    linkedCustomerId: null,
    profileName: profile?.name ?? null,
  };

  const { data: link } = profile?.id
    ? await supabaseAdmin
    .from("distributor_customers")
    .select("status, linked_customer_id")
    .eq("company_id", companyId)
        .eq("customer_id", profile.id)
        .maybeSingle()
    : { data: null };

  if (link) {
    context.relationship = String(link.status ?? "").toLowerCase();
    context.linkedCustomerId = link.linked_customer_id ?? null;
  } else {
    // Vínculo atual da aba Lojistas; o usuário vem da sessão validada.
    const { data: storeLink } = await supabaseAdmin
      .from("distribuidor_lojistas")
      .select("status")
      .eq("distribuidor_id", companyId)
      .eq("usuario_id", userId)
      .maybeSingle();
    const status = String(storeLink?.status ?? "").toLowerCase();
    context.relationship =
      status === "aprovado"
        ? "approved"
        : status === "pendente"
          ? "pending"
          : status === "bloqueado" || status === "recusado"
            ? "blocked"
            : null;
  }

  return context;
}

export const submitStoreOrder = createServerFn({ method: "POST" })
  .inputValidator((data: StoreOrderInput) => orderSchema.parse(data))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: company, error: cErr } = await supabaseAdmin
      .from("companies")
      .select("id, name, store_enabled, access_blocked")
      .eq("slug", data.slug)
      .maybeSingle();
    if (cErr) throw new Error("Não foi possível enviar o pedido.");
    if (!company || !company.store_enabled || company.access_blocked) throw new Error("Loja não encontrada");

    // ---------------------------------------------------------------------
    // 1) Identidade: o lojista é o dono da sessão (auth.uid()), nunca um id
    //    enviado pelo navegador.
    // ---------------------------------------------------------------------
    const userId = await resolveAuthenticatedUserId();
    const buyer = userId ? await resolveBuyer(supabaseAdmin, userId, company.id) : null;

    // Modo de acesso da loja (tolerante: se a coluna ainda não existir no
    // banco, vale o padrão "public" — acesso livre).
    let storeAccessMode = "public";
    try {
      const { data: modeRow } = await supabaseAdmin
        .from("companies")
        .select("store_access_mode")
        .eq("id", company.id)
        .maybeSingle();
      const raw = String((modeRow as any)?.store_access_mode ?? "").trim().toLowerCase();
      if (raw === "approval") storeAccessMode = "approval";
    } catch {
      storeAccessMode = "public";
    }
    const requiresApproval = storeAccessMode === "approval";

    if (requiresApproval && buyer?.profileStatus === "blocked") {
      throw new Error("Seu acesso está bloqueado. Fale com o suporte da distribuidora.");
    }

    if (requiresApproval && buyer?.relationship === "pending") {
      throw new Error("Sua solicitação de acesso ainda está em análise. A compra é liberada após a aprovação.");
    }
    if (requiresApproval && buyer?.relationship === "rejected") {
      throw new Error("Seu acesso a esta distribuidora não foi aprovado.");
    }
    if (requiresApproval && buyer?.relationship === "blocked") {
      throw new Error("Seu acesso a esta distribuidora está bloqueado.");
    }
    const hasApprovedStoreAccess =
      Boolean(buyer) && buyer?.profileStatus !== "blocked" && buyer?.relationship === "approved";
    if (requiresApproval && !hasApprovedStoreAccess) {
      throw new Error("Entre com uma conta aprovada pela distribuidora antes de enviar o pedido.");
    }

    // Só o lojista ativo com vínculo aprovado tem preço protegido e pedido
    // vinculado ao próprio perfil.
    const isApprovedBuyer = hasApprovedStoreAccess && !!buyer?.profileId;
    // Perfil global do lojista (derivado de auth.uid() no servidor).
    const buyerProfileId: string | null = isApprovedBuyer ? buyer?.profileId ?? null : null;
    // Cliente da distribuidora vinculado ao perfil (tabela `customers`).
    const buyerLinkedCustomerId: string | null = isApprovedBuyer ? buyer?.linkedCustomerId ?? null : null;

    // ---------------------------------------------------------------------
    // 2) Preços: recalculados no servidor (o navegador nunca define valor).
    // ---------------------------------------------------------------------
    const ids = [...new Set(data.items.map((i) => i.product_id))];
    const { data: products, error: pErr } = await supabaseAdmin
      .from("products")
      .select("id, name, sku, price")
      .eq("company_id", company.id)
      .eq("hidden", false)
      .in("id", ids);
    if (pErr) throw new Error("Não foi possível enviar o pedido.");
    const byId = new Map((products ?? []).map((p) => [p.id as string, p]));
    if (byId.size !== ids.length) throw new Error("Alguns produtos não estão mais disponíveis.");

    const lines = await Promise.all(
      data.items.map(async (l) => {
        const p = byId.get(l.product_id)!;
        let unitPrice = Number(p.price ?? 0);

        if (isApprovedBuyer && buyerProfileId) {
          // Preço protegido (negociado) calculado no banco.
          const { data: effective, error: effErr } = await supabaseAdmin.rpc("b2b_effective_price", {
            p_company_id: company.id,
            p_customer_profile_id: buyerProfileId,
            p_product_id: l.product_id,
          });
          if (effErr) throw new Error("Não foi possível enviar o pedido.");
          unitPrice = Number(effective ?? p.price ?? 0);
        }

        return {
          product_id: l.product_id,
          name: p.name as string,
          sku: (p.sku as string | null) ?? null,
          price: unitPrice,
          qty: l.qty,
          unpriced: p.price == null,
        };
      }),
    );

    const total = lines.reduce((s, l) => s + l.price * l.qty, 0);

    // Valor mínimo do pedido e condições de pagamento conforme a regra padrão
    // da distribuidora (Financeiro → Regras de Pagamento). Itens sem preço
    // publicado não permitem aferir o total, então não bloqueiam o envio.
    let paymentRules: {
      min_installment_value: number | string | null;
      max_term_days: number | string | null;
      single_payment_max_days: number | string | null;
      max_interval_days?: number | string | null;
    } | null = null;
    try {
      const { data: rules } = await supabaseAdmin
        .from("payment_rules")
        .select("min_installment_value, max_term_days, single_payment_max_days, max_interval_days")
        .eq("company_id", company.id)
        .maybeSingle();
      paymentRules = rules ?? null;
    } catch {
      paymentRules = null;
    }
    const minOrderValue = Number(paymentRules?.min_installment_value) || 0;
    const hasUnpricedLines = lines.some((l) => l.unpriced) && !isApprovedBuyer;
    if (minOrderValue > 0 && !hasUnpricedLines && total < minOrderValue) {
      const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
      const missing = minOrderValue - total;
      throw new Error(
        `O valor mínimo do pedido é ${brl.format(minOrderValue)}. O total do seu pedido é ${brl.format(total)}; faltam ${brl.format(missing)} em produtos para concluir.`,
      );
    }

    // Condições de pagamento pretendidas (parcelas e intervalo), validadas
    // contra as regras da distribuidora.
    const { validatePayment, describePaymentRequest } = await import("@/lib/payment-rules");
    const installments = Math.max(1, Math.floor(Number(data.payment?.installments) || 1));
    const intervalDays = Math.max(0, Math.floor(Number(data.payment?.interval_days) || 0));
    if (paymentRules) {
      const payError = validatePayment(paymentRules, {
        total: hasUnpricedLines ? 0 : total,
        installments,
        interval_days: intervalDays,
      });
      if (payError) throw new Error(payError);
    }
    const paymentLine = describePaymentRequest(
      { total, installments, interval_days: intervalDays },
      hasUnpricedLines ? null : total,
    );

    const notesParts = [
      "Pedido da loja virtual",
      `Cliente: ${data.customer.name}`,
      data.customer.phone ? `Telefone: ${data.customer.phone}` : null,
      data.customer.company ? `Empresa: ${data.customer.company}` : null,
      data.customer.notes ? `Observações: ${data.customer.notes}` : null,
      paymentLine,
      isApprovedBuyer ? "Lojista com acesso aprovado (preço protegido aplicado no servidor)." : null,
    ].filter(Boolean);

    const { data: numRow } = await supabaseAdmin.rpc("next_quote_number", { _company: company.id });
    const number = (numRow as number) ?? null;

    // O vínculo com o perfil do lojista só é enviado quando existe. Em bancos
    // onde a coluna `buyer_customer_profile_id` ainda não foi aplicada (ou em
    // pedidos de visitante da loja pública) mandar o campo quebra o insert.
    const quoteBase: Record<string, unknown> = {
      company_id: company.id,
      customer_id: buyerLinkedCustomerId,
      customer_name: data.customer.name,
      customer_company: data.customer.company ?? null,
      total,
      status: "SENT",
      number,
      installments,
      interval_days: intervalDays,
      notes: notesParts.join("\n"),
      origin: "STORE",
    };
    if (buyerProfileId) quoteBase.buyer_customer_profile_id = buyerProfileId;

    let quoteInsert = await supabaseAdmin
      .from("quotes")
      .insert(quoteBase as any)
      .select("id, number")
      .single();

    // Compatibilidade: se a coluna do perfil não existir no banco, refaz o
    // pedido sem ela para não impedir a conclusão da compra.
    if (
      quoteInsert.error &&
      buyerProfileId &&
      /buyer_customer_profile_id/i.test(quoteInsert.error.message ?? "")
    ) {
      const { buyer_customer_profile_id: _omit, ...withoutProfile } = quoteBase;
      quoteInsert = await supabaseAdmin
        .from("quotes")
        .insert(withoutProfile as any)
        .select("id, number")
        .single();
    }

    const { data: quote, error: qErr } = quoteInsert;
    if (qErr) {
      console.error("[submitStoreOrder] insert quotes:", qErr.message);
      throw new Error("Não foi possível enviar o pedido. Tente novamente.");
    }

    const itemsPayload = lines.map((l) => ({
      quote_id: quote.id,
      product_id: l.product_id,
      product_name: l.name,
      product_sku: l.sku ?? null,
      quantity: l.qty,
      price: l.price,
    }));
    const { error: iErr } = await supabaseAdmin.from("quote_items").insert(itemsPayload);
    if (iErr) {
      console.error("[submitStoreOrder] insert quote_items:", iErr.message);
      // Desfaz o pedido sem itens para não deixar registro inconsistente.
      try {
        await supabaseAdmin.from("quotes").delete().eq("id", quote.id);
      } catch {
        // Falha ao limpar não deve mascarar o erro original.
      }
      throw new Error("Não foi possível enviar o pedido. Tente novamente.");
    }

    // Audit log - registro de pedido da loja virtual
    try {
      await supabaseAdmin.from("audit_log").insert({
        company_id: company.id,
        user_id: userId ?? null,
        user_name: `Loja Virtual – ${data.customer.name}`,
        action: "order.submit",
        entity_type: "quote",
        entity_id: quote.id,
        entity_name: `Pedido #${quote.number ?? quote.id}`,
        metadata: {
          customer: data.customer.name,
          total,
          item_count: lines.length,
          approved_buyer: isApprovedBuyer,
          buyer_customer_profile_id: buyerProfileId,
        },
      });
    } catch (auditErr) {
      console.error("[submitStoreOrder] Falha ao registrar audit_log:", auditErr);
    }

    return { ok: true, quote_id: quote.id, number: quote.number };
  });

/**
 * Revalidação dos preços do carrinho LOCAL (visitante da loja pública).
 *
 * O carrinho do visitante fica no navegador e guarda uma "foto" do preço da
 * época em que o produto foi adicionado; se a distribuidora alterar o valor
 * depois, a tela continua mostrando o preço antigo e o envio do pedido falha
 * com um total diferente do que o usuário vê.
 *
 * Esta função devolve o preço vigente de cada produto no catálogo público,
 * respeitando a visibilidade de preços da loja. Produtos ocultos ou sem preço
 * publicado voltam como `null` (o carrinho mantém o valor atual e o envio do
 * pedido continua validando disponibilidade).
 */
export const fetchStoreCartPrices = createServerFn({ method: "POST" })
  .inputValidator((data: { slug: string; product_ids: string[] }) =>
    z
      .object({
        slug: z.string().trim().min(1).max(120),
        product_ids: z.array(z.string().uuid()).max(500),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: company, error: cErr } = await supabaseAdmin
      .from("companies")
      .select("id, store_enabled, access_blocked")
      .eq("slug", data.slug)
      .maybeSingle();
    if (cErr || !company || !company.store_enabled || company.access_blocked) {
      return { prices: {} as Record<string, number | null> };
    }

    const ids = [...new Set(data.product_ids)];
    if (!ids.length) return { prices: {} as Record<string, number | null> };

    // Visibilidade do preço (tolerante: se a coluna não existir, o preço é
    // tratado como publicado).
    let showPrices = true;
    let privateStore = false;
    let privateVisibility = false;
    try {
      const { data: vis } = await supabaseAdmin
        .from("companies")
        .select("show_prices, store_type, visibilidade_precos")
        .eq("id", company.id)
        .maybeSingle();
      showPrices = (vis as any)?.show_prices !== false;
      privateStore = String((vis as any)?.store_type ?? "").trim().toLowerCase() === "private";
      privateVisibility = String((vis as any)?.visibilidade_precos ?? "").trim().toLowerCase() === "privada";
    } catch {
      showPrices = true;
      privateStore = false;
      privateVisibility = false;
    }
    const userId = await resolveAuthenticatedUserId();
    const buyer = userId ? await resolveBuyer(supabaseAdmin, userId, company.id) : null;
    const approvedBuyer =
      Boolean(buyer) && buyer?.profileStatus !== "blocked" && buyer?.relationship === "approved";

    let storeTeamAccess = false;
    if (userId && !approvedBuyer) {
      const [{ data: membership }, { data: profile }] = await Promise.all([
        supabaseAdmin
          .from("memberships")
          .select("id")
          .eq("company_id", company.id)
          .eq("user_id", userId)
          .eq("status", "ACTIVE")
          .maybeSingle(),
        supabaseAdmin
          .from("profiles")
          .select("role, suspended")
          .eq("id", userId)
          .maybeSingle(),
      ]);
      storeTeamAccess =
        Boolean(membership) || (profile?.role === "admin" && profile.suspended !== true);
    }

    const publicPrice = showPrices && !privateStore && !privateVisibility;
    const pricesVisible = publicPrice || approvedBuyer || storeTeamAccess;

    const { data: products, error: pErr } = await supabaseAdmin
      .from("products")
      .select("id, price, hidden")
      .eq("company_id", company.id)
      .in("id", ids);
    if (pErr) return { prices: {} as Record<string, number | null> };

    const prices: Record<string, number | null> = {};
    for (const p of (products ?? []) as Array<Record<string, unknown>>) {
      const hidden = p.hidden === true;
      const raw = p.price;
      prices[String(p.id)] = hidden || !pricesVisible || raw == null ? null : Number(raw);
    }
    return { prices };
  });
