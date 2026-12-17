import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Receipt, ArrowLeft, DollarSign, CalendarDays, CalendarClock, CalendarRange, Save } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { AccessDenied } from "@/components/access-denied";

export const Route = createFileRoute("/app/$slug/finance/payment-rules")({
  head: () => ({ meta: [{ title: "Regras de Pagamento — Uvendedor" }] }),
  component: PaymentRulesPage,
});

interface RulesForm {
  min_installment_value: string;
  max_term_days: string;
  single_payment_max_days: string;
  max_interval_days: string;
}

function PaymentRulesPage() {
  const { slug } = useParams({ from: "/app/$slug/finance/payment-rules" });
  const { currentCompanyId, currentMembership, isOwner } = useAuth();
  const [form, setForm] = useState<RulesForm>({
    min_installment_value: "",
    max_term_days: "",
    single_payment_max_days: "",
    max_interval_days: "",
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!currentCompanyId) return;
    if (!isOwner) {
      setLoading(false);
      return;
    }
    setLoading(true);
    supabase
      .from("payment_rules")
      .select("min_installment_value, max_term_days, single_payment_max_days, max_interval_days")
      .eq("company_id", currentCompanyId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (error) {
          console.error("[finance] falha ao carregar as regras de pagamento:", error.message);
          toast.error("Não foi possível carregar as regras de pagamento.");
          setLoading(false);
          return;
        }
        if (data) {
          setForm({
            min_installment_value: String(data.min_installment_value ?? ""),
            max_term_days: String(data.max_term_days ?? ""),
            single_payment_max_days: String(data.single_payment_max_days ?? ""),
            max_interval_days: String(data.max_interval_days ?? ""),
          });
        }
        setLoading(false);
      });
  }, [currentCompanyId, isOwner]);

  if (currentMembership && !isOwner) {
    return <AccessDenied />;
  }

  const handleSave = async () => {
    if (!currentCompanyId) return;
    setSaving(true);
    const payload = {
      company_id: currentCompanyId,
      min_installment_value: Number(form.min_installment_value) || 0,
      max_term_days: Number(form.max_term_days) || 0,
      single_payment_max_days: Number(form.single_payment_max_days) || 0,
      max_interval_days: Number(form.max_interval_days) || 0,
    };
    const { error } = await supabase
      .from("payment_rules")
      .upsert(payload, { onConflict: "company_id" });
    setSaving(false);
    if (error) toast.error(error.message);
    else toast.success("Regras de pagamento salvas.");
  };

  const cards = [
    {
      key: "min_installment_value" as const,
      icon: DollarSign,
      title: "Valor mínimo por parcela",
      desc: "Define o menor valor aceito em cada parcela do pedido.",
      prefix: "R$",
      step: "0.01",
    },
    {
      key: "max_term_days" as const,
      icon: CalendarDays,
      title: "Prazo máximo parcelamentos",
      desc: "Máximo de dias entre o pedido e a última parcela.",
      suffix: "dias",
      step: "1",
    },
    {
      key: "single_payment_max_days" as const,
      icon: CalendarClock,
      title: "Pagamento 1x",
      desc: "Dia máximo para gerar boleto em pagamento único.",
      suffix: "dias",
      step: "1",
    },
    {
      key: "max_interval_days" as const,
      icon: CalendarRange,
      title: "Limite máximo de intervalos",
      desc: "Máximo de dias entre parcelas em pagamentos acima de 1x.",
      suffix: "dias",
      step: "1",
    },
  ];

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <div className="mb-5 flex items-center gap-3 xl:hidden">
        <Link
          to="/app/$slug/finance"
          params={{ slug }}
          aria-label="Voltar para Financeiro"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#0a84ff] text-white shadow-[0_6px_16px_rgba(10,132,255,0.4)] transition active:scale-95 active:bg-[#0071e3]"
        >
          <ArrowLeft className="h-6 w-6 stroke-[2.5]" />
        </Link>
        <h2 className="text-[26px] font-bold leading-tight tracking-[-0.04em]">Regras de Pagamento</h2>
      </div>
      <Link
        to="/app/$slug/finance"
        params={{ slug }}
        className="mb-4 hidden items-center gap-1 text-sm text-muted-foreground hover:text-foreground xl:inline-flex"
      >
        <ArrowLeft className="h-4 w-4" /> Financeiro
      </Link>
      <div className="mb-6 hidden items-center gap-3 xl:flex">
        <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
          <Receipt className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-xl font-semibold">Regras de Pagamento</h1>
          <p className="text-sm text-muted-foreground">
            Configure os limites que serão aplicados aos pedidos.
          </p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map(({ key, icon: Icon, title, desc, prefix, suffix, step }) => (
          <div key={key} className="rounded-xl border border-border bg-background p-4">
            <div className="mb-3 flex items-center gap-3">
              <div className="grid h-9 w-9 place-items-center rounded-lg bg-primary/10 text-primary">
                <Icon className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-medium">{title}</p>
                <p className="text-xs text-muted-foreground">{desc}</p>
              </div>
            </div>
            <Label htmlFor={key} className="sr-only">{title}</Label>
            <div className="flex items-center gap-2">
              {prefix && <span className="text-sm text-muted-foreground">{prefix}</span>}
              <Input
                id={key}
                type="text"
                inputMode="decimal"
                step={step}
                min="0"
                disabled={loading}
                value={form[key]}
                onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                placeholder="0"
              />
              {suffix && <span className="text-sm text-muted-foreground">{suffix}</span>}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-6 flex justify-end">
        <Button onClick={handleSave} disabled={saving || loading}>
          <Save className="mr-2 h-4 w-4" />
          {saving ? "Salvando..." : "Salvar regras"}
        </Button>
      </div>

    </div>
  );
}
