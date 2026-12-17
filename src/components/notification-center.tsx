import { useCallback, useEffect, useState } from "react";
import { Cake, Store, UserPlus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";

/** Destinos possíveis de uma notificação (rotas do app). */
export type NotificationTarget =
  | "/app/$slug/quotes"
  | "/app/$slug/customers"
  | "/app/$slug/storefront";

export type AppNotification = {
  id: string;
  kind: "pedido" | "aniversario" | "acesso";
  title: string;
  description?: string | null;
  at: string;
  to: NotificationTarget;
  /** Aba aberta ao clicar (ex.: "lojistas" na tela Personalizar loja). */
  hash?: string;
};

const SEEN_KEY = "uvendedor.notificationsSeenAt";
const DISMISSED_KEY = "uvendedor.notificationsDismissed";

/** Data local (AAAA-MM-DD) para diferenciar aniversários de um mesmo dia. */
function localDateKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Chave usada para guardar o aviso descartado. Aniversários valem só no dia. */
function dismissKey(item: AppNotification): string {
  return item.kind === "aniversario" ? `${item.id}@${localDateKey()}` : item.id;
}

function readDismissed(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(DISMISSED_KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    if (!Array.isArray(list)) return [];
    const today = localDateKey();
    return list
      .filter((key): key is string => typeof key === "string")
      // Aniversários de outros dias não precisam continuar guardados.
      .filter((key) => !key.includes("@") || key.endsWith(`@${today}`));
  } catch {
    return [];
  }
}

function writeDismissed(keys: string[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DISMISSED_KEY, JSON.stringify(keys.slice(-200)));
  } catch {
    /* sem armazenamento local: o descarte vale só nesta sessão */
  }
}

function isTodayISO(iso: string | null): boolean {
  if (!iso) return false;
  const d = new Date(iso + "T00:00:00");
  const now = new Date();
  return d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
}

function readSeenAt(): string {
  if (typeof window === "undefined") return "";
  return window.localStorage.getItem(SEEN_KEY) ?? "";
}

/**
 * Carrega os avisos do sistema:
 * - pedidos enviados pela loja virtual (registrados em audit_log com action = order.submit)
 * - aniversariantes do dia (clientes PF e contatos)
 */
export function useNotifications() {
  const { currentCompanyId } = useAuth();
  const [items, setItems] = useState<AppNotification[]>([]);
  const [seenAt, setSeenAt] = useState<string>(readSeenAt);
  const [dismissed, setDismissed] = useState<string[]>(readDismissed);

  const load = useCallback(async () => {
    if (!currentCompanyId) {
      setItems([]);
      return;
    }
    const nowIso = new Date().toISOString();
    const out: AppNotification[] = [];

    const [ordersRes, customersRes, contactsRes] = await Promise.all([
      supabase
        .from("audit_log")
        .select("id, action, entity_name, created_at, metadata")
        .eq("company_id", currentCompanyId)
        .in("action", ["order.submit", "store.access_request"])
        .order("created_at", { ascending: false })
        .limit(20),
      supabase
        .from("customers")
        .select("id, name, birth_date, customer_type")
        .eq("company_id", currentCompanyId)
        .eq("customer_type", "PF")
        .not("birth_date", "is", null),
      supabase
        .from("customer_contacts")
        .select("id, name, birth_date, customer:customers(name)")
        .eq("company_id", currentCompanyId)
        .not("birth_date", "is", null),
    ]);

    // Falha silenciosa: sem checar o erro, uma falha de rede/RLS deixava o
    // painel de avisos vazio sem qualquer diagnóstico no console.
    if (ordersRes.error) console.error("[notifications] audit_log:", ordersRes.error.message);
    if (customersRes.error) console.error("[notifications] customers:", customersRes.error.message);
    if (contactsRes.error) console.error("[notifications] customer_contacts:", contactsRes.error.message);

    for (const row of (ordersRes.data ?? []) as Array<Record<string, any>>) {
      const meta = (row.metadata ?? {}) as Record<string, any>;
      if (row.action === "store.access_request") {
        out.push({
          id: `access-${row.id}`,
          kind: "acesso",
          title: "Solicitação de acesso de lojista",
          description:
            [meta.customer, meta.cnpj, meta.telefone].filter(Boolean).join(" · ") ||
            row.entity_name ||
            null,
          at: row.created_at ?? nowIso,
          to: "/app/$slug/storefront",
          hash: "lojistas",
        });
        continue;
      }
      out.push({
        id: `order-${row.id}`,
        kind: "pedido",
        title: "Novo pedido da loja virtual",
        description: [meta.customer, row.entity_name].filter(Boolean).join(" · ") || null,
        at: row.created_at ?? nowIso,
        to: "/app/$slug/quotes",
      });
    }

    for (const c of (customersRes.data ?? []) as Array<Record<string, any>>) {
      if (!isTodayISO(c.birth_date)) continue;
      out.push({
        id: `customer-${c.id}`,
        kind: "aniversario",
        title: `Aniversário de ${c.name}`,
        description: "Aniversariante do dia",
        at: nowIso,
        to: "/app/$slug/customers",
      });
    }

    for (const ct of (contactsRes.data ?? []) as Array<Record<string, any>>) {
      if (!isTodayISO(ct.birth_date)) continue;
      const customer = ct.customer as { name?: string } | null;
      out.push({
        id: `contact-${ct.id}`,
        kind: "aniversario",
        title: `Aniversário de ${ct.name}`,
        description: customer?.name ? `Contato de ${customer.name}` : "Aniversariante do dia",
        at: nowIso,
        to: "/app/$slug/customers",
      });
    }

    out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
    setItems(out);
  }, [currentCompanyId]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 60_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const visible = items.filter((item) => !dismissed.includes(dismissKey(item)));

  const unread = visible.filter((item) => {
    if (!seenAt) return true;
    return new Date(item.at).getTime() > new Date(seenAt).getTime();
  }).length;

  const markAllRead = useCallback(() => {
    const now = new Date().toISOString();
    setSeenAt(now);
    if (typeof window !== "undefined") window.localStorage.setItem(SEEN_KEY, now);
  }, []);

  /** Descarta um aviso (some do painel e do contador de não lidos). */
  const dismiss = useCallback((id: string) => {
    setDismissed((prev) => {
      const current = items.find((item) => item.id === id);
      const key = current ? dismissKey(current) : id;
      if (prev.includes(key)) return prev;
      const next = [...prev, key];
      writeDismissed(next);
      return next;
    });
  }, [items]);

  /** Apaga todos os avisos visíveis e marca como lidos. */
  const dismissAll = useCallback(() => {
    const keys = items.map(dismissKey);
    setDismissed((prev) => {
      const next = Array.from(new Set([...prev, ...keys]));
      writeDismissed(next);
      return next;
    });
    markAllRead();
  }, [items, markAllRead]);

  return { items: visible, unread, markAllRead, dismiss, dismissAll, reload: load };
}

/** Bolinha vermelha de não lidos (estilo app da loja). */
export function NotificationDot({ count }: { count: number }) {
  if (!count) return null;
  return (
    <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] font-semibold leading-none text-destructive-foreground ring-2 ring-background">
      {count > 9 ? "9+" : count}
    </span>
  );
}

export function NotificationIcon({ kind }: { kind: AppNotification["kind"] }) {
  if (kind === "pedido") return <Store className="h-4 w-4 text-primary" />;
  if (kind === "acesso") return <UserPlus className="h-4 w-4 text-primary" />;
  return <Cake className="h-4 w-4 text-primary" />;
}
