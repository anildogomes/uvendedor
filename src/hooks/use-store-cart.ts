import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { storeCart, storeCartCache, type StoreCartLine } from "@/lib/cart-storage";
import { fetchStoreCartPrices, submitStoreOrder } from "@/lib/store-order.functions";
import { describePaymentRequest, validatePayment } from "@/lib/payment-rules";
import { getStorePaymentRules } from "@/lib/store-payment-rules.functions";

/**
 * ETAPA 5 — Carrinho persistente por distribuidora.
 *
 * Regras:
 *  - O carrinho do lojista fica no SUPABASE (tabelas `buyer_carts` /
 *    `buyer_cart_items`) e é recuperado pelo usuário autenticado + distribuidora
 *    acessada. O localStorage é apenas cache auxiliar (pintura imediata) e só
 *    é o armazenamento PRINCIPAL para o visitante sem conta, que não tem
 *    perfil de lojista no banco.
 *  - Cada distribuidora tem o seu próprio carrinho: nada é misturado.
 *  - Os preços vêm do BACKEND (`b2b_cart_get` / `b2b_effective_price`) e são
 *    revalidados na finalização (`b2b_create_order`). O navegador nunca
 *    define valor financeiro oficial.
 *  - Toda operação passa pelas RPCs SECURITY DEFINER, que exigem vínculo
 *    comercial aprovado na distribuidora.
 */

export type StoreCartItem = {
  product_id: string;
  name: string;
  sku: string | null;
  image_url: string | null;
  /** Miniatura WebP (até 400px) — é o que o carrinho pinta na tela. */
  image_thumbnail_url?: string | null;
  /** Preço unitário unitário (informativo) resolvido no servidor. */
  price: number | null;
  qty: number;
  stock: number | null;
  /** Produto despublicado pela distribuidora — não pode ser finalizado. */
  unavailable: boolean;
};

export type StoreCartMode = "loading" | "server" | "local";

export type StoreCartProduct = {
  id: string;
  name: string;
  sku?: string | null;
  image_url?: string | null;
  image_thumbnail_url?: string | null;
  price?: number | null;
};

export type StoreCartCustomer = {
  name?: string;
  phone?: string | null;
  company?: string | null;
  notes?: string | null;
  /** Parcelas pretendidas pelo lojista (1 = pagamento único). */
  installments?: number | null;
  /** Intervalo entre parcelas em dias (para 1x, o vencimento em dias). */
  interval_days?: number | null;
};

export type StoreCartCheckoutResult = {
  ok: boolean;
  number?: number | null;
  quote_id?: string | null;
};

export type StoreCartApi = {
  items: StoreCartItem[];
  /** Contador de itens (soma das quantidades). */
  count: number;
  /** Total estimado (somente itens com preço vigente). */
  total: number;
  hasUnpriced: boolean;
  mode: StoreCartMode;
  loading: boolean;
  busy: boolean;
  add: (product: StoreCartProduct, qty: number) => Promise<boolean>;
  setQty: (productId: string, qty: number) => Promise<void>;
  remove: (productId: string) => Promise<void>;
  checkout: (customer?: StoreCartCustomer) => Promise<StoreCartCheckoutResult>;
  refresh: () => Promise<void>;
};

function toItem(line: StoreCartLine): StoreCartItem {
  return {
    product_id: line.product_id,
    name: line.name,
    sku: line.sku ?? null,
    image_url: line.image_url ?? null,
    image_thumbnail_url: line.image_thumbnail_url ?? null,
    price: line.price == null ? null : Number(line.price),
    qty: Number(line.qty ?? 0),
    stock: null,
    unavailable: false,
  };
}

function toLine(item: StoreCartItem): StoreCartLine {
  return {
    product_id: item.product_id,
    name: item.name,
    sku: item.sku,
    price: item.price,
    image_url: item.image_url,
    image_thumbnail_url: item.image_thumbnail_url ?? null,
    qty: item.qty,
  };
}

export function useStoreCart(options: { companyId: string; slug: string }): StoreCartApi {
  const { companyId, slug } = options;
  const [items, setItems] = useState<StoreCartItem[]>([]);
  const [mode, setMode] = useState<StoreCartMode>("loading");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const userIdRef = useRef<string | null>(null);
  // Modo atual em ref (síncrono para os handlers) e detecção em andamento.
  // Sem isso, um clique durante o carregamento caía no carrinho local e o item
  // era perdido quando a detecção concluía e recarregava o carrinho do servidor.
  const modeRef = useRef<StoreCartMode>("loading");
  const pendingDetectionRef = useRef<Promise<StoreCartMode> | null>(null);
  const submitStoreOrderFn = useServerFn(submitStoreOrder);
  const fetchStoreCartPricesFn = useServerFn(fetchStoreCartPrices);

  const readLocalItems = useCallback((): StoreCartItem[] => storeCart.get(slug).map(toItem), [slug]);

  /** Lê o carrinho oficial no Supabase (com preço, imagem e estoque). */
  const readServerItems = useCallback(async (): Promise<StoreCartItem[]> => {
    const { data, error } = await supabase.rpc("b2b_cart_get", { p_company_id: companyId });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
      product_id: String(row.product_id),
      name: String(row.name ?? ""),
      sku: (row.sku as string | null) ?? null,
      image_url: (row.image_url as string | null) ?? null,
      image_thumbnail_url: (row.image_thumbnail_url as string | null) ?? null,
      price: row.unit_price == null ? null : Number(row.unit_price),
      qty: Number(row.quantity ?? 0),
      stock: row.stock == null ? null : Number(row.stock),
      unavailable: row.hidden === true,
    }));
  }, [companyId]);

  /** Reprojeta o carrinho do servidor na tela e atualiza o cache auxiliar. */
  const syncFromServer = useCallback(async () => {
    try {
      const serverItems = await readServerItems();
      setItems(serverItems);
      const userId = userIdRef.current;
      if (userId) storeCartCache.set(slug, userId, serverItems.map(toLine));
    } catch (e: any) {
      toast.error(e?.message ?? "Não foi possível atualizar o carrinho.");
    }
  }, [readServerItems, slug]);

  /**
   * Define o modo do carrinho:
   *  - "server": lojista autenticado com vínculo APROVADO na distribuidora.
   *  - "local": visitante (sem perfil de lojista) — fluxo já existente.
   */
  const detectMode = useCallback((): Promise<StoreCartMode> => {
    // Uma detecção por vez: chamadas concorrentes reaproveitam a mesma promise
    // (evita RPCs duplicadas e corrida entre respostas).
    if (pendingDetectionRef.current) return pendingDetectionRef.current;
    const run = (async (): Promise<StoreCartMode> => {
      setLoading(true);
      let next: StoreCartMode = "local";
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const userId = sessionData?.session?.user?.id ?? null;
        userIdRef.current = userId;

        if (!userId) {
          next = "local";
          setMode("local");
          setItems(readLocalItems());
          return next;
        }

        // Cache auxiliar: pintura imediata enquanto o servidor responde.
        const cached = storeCartCache.get(slug, userId);
        if (cached.length) setItems(cached.map(toItem));

        const { data: status, error } = await supabase.rpc("b2b_relationship_status", {
          p_company_id: companyId,
        });
        if (error || String(status ?? "").toLowerCase() !== "approved") {
          next = "local";
          setMode("local");
          setItems(readLocalItems());
          return next;
        }

        next = "server";
        setMode("server");
        await syncFromServer();
        return next;
      } catch {
        next = "local";
        setMode("local");
        setItems(readLocalItems());
        return next;
      } finally {
        modeRef.current = next;
        pendingDetectionRef.current = null;
        setLoading(false);
      }
    })();
    pendingDetectionRef.current = run;
    return run;
  }, [companyId, readLocalItems, slug, syncFromServer]);

  /** Espera a detecção terminar antes de decidir entre carrinho local e do servidor. */
  const ensureMode = useCallback(async (): Promise<StoreCartMode> => {
    if (pendingDetectionRef.current) return pendingDetectionRef.current;
    if (modeRef.current !== "loading") return modeRef.current;
    return detectMode();
  }, [detectMode]);

  useEffect(() => {
    void detectMode();
  }, [detectMode]);

  // Recuperação do carrinho após logout/login: o modo é reavaliado e o
  // carrinho do servidor volta a ser carregado. TOKEN_REFRESHED é ignorado de
  // propósito: a renovação periódica do token não muda o vínculo do usuário e
  // gerava consultas duplicadas.
  useEffect(() => {
    const { data: subscription } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN" || event === "SIGNED_OUT") {
        void detectMode();
      }
    });
    return () => subscription.subscription.unsubscribe();
  }, [detectMode]);

  // Modo local: mantém a interface sincronizada com o storage do navegador.
  useEffect(() => {
    if (mode !== "local") return;
    const refresh = () => setItems(readLocalItems());
    window.addEventListener("uv:cart-changed", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("uv:cart-changed", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, [mode, readLocalItems]);

  const add = useCallback(
    async (product: StoreCartProduct, qty: number): Promise<boolean> => {
      const quantity = Math.max(1, Math.floor(qty || 1));
      const activeMode = await ensureMode();
      if (activeMode === "server") {
        setBusy(true);
        try {
          const { error } = await supabase.rpc("b2b_cart_add_item", {
            p_company_id: companyId,
            p_product_id: product.id,
            p_quantity: quantity,
          });
          if (error) {
            toast.error(error.message);
            return false;
          }
          await syncFromServer();
          return true;
        } finally {
          setBusy(false);
        }
      }
      storeCart.add(slug, {
        product_id: product.id,
        name: product.name,
        sku: product.sku ?? null,
        price: product.price ?? null,
        image_url: product.image_url ?? null,
        image_thumbnail_url: product.image_thumbnail_url ?? null,
        qty: quantity,
      });
      setItems(readLocalItems());
      return true;
    },
    [companyId, ensureMode, readLocalItems, slug, syncFromServer],
  );

  const setQty = useCallback(
    async (productId: string, qty: number) => {
      const next = Math.max(0, Math.floor(qty || 0));
      const activeMode = await ensureMode();
      if (activeMode === "server") {
        setBusy(true);
        try {
          const { error } = await supabase.rpc("b2b_cart_set_item_qty", {
            p_company_id: companyId,
            p_product_id: productId,
            p_quantity: next,
          });
          if (error) {
            toast.error(error.message);
            return;
          }
          await syncFromServer();
        } finally {
          setBusy(false);
        }
        return;
      }
      storeCart.setQty(slug, productId, next);
      setItems(readLocalItems());
    },
    [companyId, ensureMode, readLocalItems, slug, syncFromServer],
  );

  const remove = useCallback(
    async (productId: string) => {
      const activeMode = await ensureMode();
      if (activeMode === "server") {
        setBusy(true);
        try {
          const { error } = await supabase.rpc("b2b_cart_remove_item", {
            p_company_id: companyId,
            p_product_id: productId,
          });
          if (error) {
            toast.error(error.message);
            return;
          }
          await syncFromServer();
        } finally {
          setBusy(false);
        }
        return;
      }
      storeCart.remove(slug, productId);
      setItems(readLocalItems());
    },
    [companyId, ensureMode, readLocalItems, slug, syncFromServer],
  );

  /**
   * Revalida os preços do carrinho local contra o catálogo atual.
   *
   * O carrinho do visitante guarda o preço da época em que o produto foi
   * adicionado; se a distribuidora alterou o valor depois, a tela mostrava um
   * total e o servidor calculava outro (e o envio do pedido era barrado com um
   * valor de diferença sem explicação). Aqui o carrinho é atualizado para o
   * preço vigente e, quando houve mudança, o envio é interrompido uma vez para
   * o usuário conferir o novo total antes de concluir.
   */
  const revalidateLocalPrices = useCallback(
    async (lines: StoreCartItem[]): Promise<{ changed: boolean; message: string }> => {
      if (!lines.length) return { changed: false, message: "" };
      try {
        const res = await fetchStoreCartPricesFn({
          data: { slug, product_ids: lines.map((l) => l.product_id) },
        });
        const prices = ((res?.prices ?? {}) as Record<string, number | null>) || {};
        let changed = false;
        const next: StoreCartLine[] = lines.map((line) => {
          const fresh = prices[line.product_id];
          const current = line.price == null ? null : Number(line.price);
          // Sem preço vigente (produto oculto, preço não publicado ou ainda
          // "sob consulta"): mantém o valor atual do carrinho.
          if (fresh == null || current == null) return toLine(line);
          if (Math.abs(current - Number(fresh)) > 0.005) changed = true;
          return { ...toLine(line), price: Number(fresh) };
        });
        if (!changed) return { changed: false, message: "" };
        storeCart.setAll(slug, next);
        setItems(readLocalItems());
        const newTotal = next.reduce(
          (sum, l) => sum + (l.price == null ? 0 : Number(l.price) * l.qty),
          0,
        );
        const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
        return {
          changed: true,
          message: `Os preços de alguns produtos do seu carrinho foram atualizados pela distribuidora. O novo total é ${brl.format(newTotal)}. Confira os valores e clique em concluir pedido novamente.`,
        };
      } catch {
        // Se a revalidação falhar, o servidor ainda recalcula no envio.
        return { changed: false, message: "" };
      }
    },
    [fetchStoreCartPricesFn, readLocalItems, slug],
  );

  /**
   * Finalização do pedido.
   *  - Modo servidor: `b2b_create_order` (transacional, idempotente) recalcula
   *    preço e estoque, grava o pedido e cria um novo carrinho vazio.
   *  - Modo local: fluxo de solicitação já existente (visitante).
   */
  const checkout = useCallback(
    async (customer?: StoreCartCustomer): Promise<StoreCartCheckoutResult> => {
      setBusy(true);
      try {
        const activeMode = await ensureMode();
        const installments = Math.max(1, Math.floor(Number(customer?.installments) || 1));
        const intervalDays = Math.max(0, Math.floor(Number(customer?.interval_days) || 0));

        if (activeMode === "server") {
          // Valor mínimo do pedido e condições de pagamento conforme a regra
          // padrão da distribuidora. A checagem usa os preços oficiais do
          // carrinho do servidor.
          const rules = await getStorePaymentRules({ data: { slug } }).catch(() => null);
          const minOrderValue = rules?.min_installment_value ?? 0;
          const current = await readServerItems();
          const hasUnpriced = current.some((item) => item.price == null);
          const currentTotal = current.reduce(
            (sum, item) => sum + (item.price == null ? 0 : item.price * item.qty),
            0,
          );
          if (minOrderValue > 0 && !hasUnpriced && currentTotal < minOrderValue) {
            const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
            throw new Error(
              `O valor mínimo do pedido é ${brl.format(minOrderValue)}. Faltam ${brl.format(
                minOrderValue - currentTotal,
              )} em produtos para concluir.`,
            );
          }
          if (rules) {
            const payError = validatePayment(rules, {
              total: hasUnpriced ? 0 : currentTotal,
              installments,
              interval_days: intervalDays,
            });
            if (payError) throw new Error(payError);
          }
          const paymentLine = describePaymentRequest(
            { total: currentTotal, installments, interval_days: intervalDays },
            hasUnpriced ? null : currentTotal,
          );
          const notes = [customer?.notes?.trim() || null, paymentLine].filter(Boolean).join("\n");
          const { data, error } = await supabase.rpc("b2b_create_order", {
            p_company_id: companyId,
            p_notes: notes || null,
          });
          if (error) throw new Error(error.message);
          const row = ((data ?? []) as Array<Record<string, unknown>>)[0];
          if (!row) throw new Error("Não foi possível finalizar o pedido.");
          await syncFromServer();
          const userId = userIdRef.current;
          if (userId) storeCartCache.clear(slug, userId);
          return {
            ok: true,
            number: row.number == null ? null : Number(row.number),
            quote_id: String(row.quote_id ?? ""),
          };
        }

        const local = readLocalItems();
        if (!local.length) throw new Error("Carrinho vazio");
        if (!customer?.name?.trim()) throw new Error("Informe seu nome");

        // Antes de enviar, atualiza os preços do carrinho local contra o
        // catálogo: o usuário passa a ver o mesmo total que o servidor vai
        // considerar (e o valor mínimo é conferido sobre o preço real).
        const revalidated = await revalidateLocalPrices(local);
        if (revalidated.changed) throw new Error(revalidated.message);

        const res = await submitStoreOrderFn({
          data: {
            slug,
            customer: {
              name: customer.name.trim(),
              phone: customer.phone ?? null,
              company: customer.company ?? null,
              notes: customer.notes ?? null,
            },
            items: local.map((line) => ({
              product_id: line.product_id,
              name: line.name,
              sku: line.sku,
              price: line.price,
              qty: line.qty,
            })),
            payment: { installments, interval_days: intervalDays },
          },
        });
        storeCart.clear(slug);
        setItems([]);
        return { ok: true, number: res.number ?? null, quote_id: res.quote_id ?? null };
      } catch (e: any) {
        toast.error(e?.message ?? "Falha ao finalizar o pedido.");
        return { ok: false };
      } finally {
        setBusy(false);
      }
    },
    [
      companyId,
      ensureMode,
      readLocalItems,
      readServerItems,
      revalidateLocalPrices,
      slug,
      submitStoreOrderFn,
      syncFromServer,
    ],
  );

  const refresh = useCallback(async () => {
    const activeMode = await ensureMode();
    if (activeMode === "server") {
      await syncFromServer();
      return;
    }
    setItems(readLocalItems());
  }, [ensureMode, readLocalItems, syncFromServer]);

  const count = useMemo(() => items.reduce((sum, item) => sum + item.qty, 0), [items]);
  const total = useMemo(
    () => items.reduce((sum, item) => sum + (item.price == null ? 0 : item.price * item.qty), 0),
    [items],
  );
  const hasUnpriced = useMemo(() => items.some((item) => item.price == null), [items]);

  return useMemo(
    () => ({ items, count, total, hasUnpriced, mode, loading, busy, add, setQty, remove, checkout, refresh }),
    [items, count, total, hasUnpriced, mode, loading, busy, add, setQty, remove, checkout, refresh],
  );
}
