import { useEffect, useState } from "react";
import { Bell, Cake } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Badge } from "@/components/ui/badge";

type Birthday = {
  id: string;
  name: string;
  kind: "Cliente" | "Atendente";
  whatsapp: string | null;
  customer_name?: string | null;
};

function isTodayISO(iso: string | null): boolean {
  if (!iso) return false;
  const d = new Date(iso + "T00:00:00");
  const now = new Date();
  return d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
}

function waLink(num: string | null): string | null {
  if (!num) return null;
  const digits = num.replace(/\D/g, "");
  if (!digits) return null;
  return `https://wa.me/${digits.length <= 11 ? "55" + digits : digits}`;
}

export function BirthdayBell({ companyId }: { companyId: string | null }) {
  const [items, setItems] = useState<Birthday[]>([]);

  useEffect(() => {
    if (!companyId) { setItems([]); return; }
    let cancelled = false;
    (async () => {
      const [customersRes, contactsRes] = await Promise.all([
        supabase
          .from("customers")
          .select("id, name, phone, birth_date, customer_type")
          .eq("company_id", companyId)
          .eq("customer_type", "PF")
          .not("birth_date", "is", null),
        supabase
          .from("customer_contacts")
          .select("id, name, whatsapp, birth_date, customer:customers(name)")
          .eq("company_id", companyId)
          .not("birth_date", "is", null),
      ]);
      if (cancelled) return;
      const out: Birthday[] = [];
      for (const c of customersRes.data ?? []) {
        if (isTodayISO((c as { birth_date: string | null }).birth_date)) {
          out.push({
            id: `c-${(c as { id: string }).id}`,
            name: (c as { name: string }).name,
            kind: "Cliente",
            whatsapp: (c as { phone: string | null }).phone,
          });
        }
      }
      for (const ct of contactsRes.data ?? []) {
        const row = ct as { id: string; name: string; whatsapp: string | null; birth_date: string | null; customer: { name: string } | null };
        if (isTodayISO(row.birth_date)) {
          out.push({
            id: `a-${row.id}`,
            name: row.name,
            kind: "Atendente",
            whatsapp: row.whatsapp,
            customer_name: row.customer?.name ?? null,
          });
        }
      }
      setItems(out);
    })();
    return () => { cancelled = true; };
  }, [companyId]);

  const count = items.length;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          className="relative grid h-9 w-9 place-items-center rounded-md text-muted-foreground transition hover:bg-accent hover:text-foreground"
          aria-label="Aniversariantes do dia"
          title="Aniversariantes do dia"
        >
          <Bell className="h-5 w-5" />
          {count > 0 && (
            <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-none text-primary-foreground">
              {count}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="flex items-center gap-2 border-b px-3 py-2">
          <Cake className="h-4 w-4 text-primary" />
          <p className="text-sm font-medium">Aniversariantes do dia</p>
        </div>
        {count === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-muted-foreground">Nenhum aniversariante hoje.</p>
        ) : (
          <ul className="max-h-80 divide-y overflow-y-auto">
            {items.map((b) => {
              const link = waLink(b.whatsapp);
              return (
                <li key={b.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="truncate font-medium">{b.name}</p>
                      <Badge variant="outline" className="text-[10px]">{b.kind}</Badge>
                    </div>
                    {b.customer_name && (
                      <p className="truncate text-xs text-muted-foreground">{b.customer_name}</p>
                    )}
                  </div>
                  {link && (
                    <a href={link} target="_blank" rel="noreferrer" className="shrink-0 text-xs font-medium text-primary hover:underline">
                      WhatsApp
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
