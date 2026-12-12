import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { Tag, ArrowLeft, ChevronRight, Plus, Trash2, TrendingUp, TrendingDown, Save, Pencil, X } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { AccessDenied } from "@/components/access-denied";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/app/$slug/finance/price-lists")({
  head: () => ({ meta: [{ title: "Lista de preços — Uvendedor" }] }),
  component: PriceListsPage,
});

type AdjType = "INCREASE" | "DECREASE";
interface PriceList {
  id: string;
  name: string;
  adjustment_type: AdjType;
  adjustment_percent: number;
  is_default: boolean;
}

function PriceListsPage() {
  const { slug } = useParams({ from: "/app/$slug/finance/price-lists" });
  const { currentCompanyId, currentMembership, isOwner } = useAuth();
  const [lists, setLists] = useState<PriceList[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [type, setType] = useState<AdjType>("INCREASE");
  const [percent, setPercent] = useState("");
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!currentCompanyId) return;
    if (!isOwner) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const { data, error } = await supabase
      .from("price_lists")
      .select("id,name,adjustment_type,adjustment_percent,is_default")
      .eq("company_id", currentCompanyId)
      .order("is_default", { ascending: false })
      .order("name");
    if (error) toast.error(error.message);
    else setLists((data ?? []) as PriceList[]);
    setLoading(false);
  }, [currentCompanyId, isOwner]);

  useEffect(() => { void load(); }, [load]);

  if (currentMembership && !isOwner) return <AccessDenied />;

  const resetForm = () => {
    setEditingId(null);
    setName("");
    setType("INCREASE");
    setPercent("");
  };

  const handleSave = async () => {
    if (!currentCompanyId) return;
    const trimmed = name.trim();
    if (!trimmed) { toast.error("Informe o nome da lista."); return; }
    const pct = Number(percent);
    if (Number.isNaN(pct) || pct < 0 || pct === 0) { toast.error("Informe uma porcentagem válida maior que zero."); return; }
    setSaving(true);
    const payload = {
      company_id: currentCompanyId,
      name: trimmed,
      adjustment_type: type,
      adjustment_percent: pct,
    };
    const { error } = editingId
      ? await supabase.from("price_lists").update(payload).eq("id", editingId)
      : await supabase.from("price_lists").insert(payload);
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    toast.success(editingId ? "Lista atualizada." : "Lista criada.");
    resetForm();
    load();
  };

  const handleEdit = (l: PriceList) => {
    setEditingId(l.id);
    setName(l.name);
    setType(l.adjustment_type);
    setPercent(String(l.adjustment_percent));
  };

  const handleDelete = async (l: PriceList) => {
    if (l.is_default) { toast.error("Não é possível excluir a lista padrão."); return; }
    if (!confirm(`Excluir a lista "${l.name}"?`)) return;
    const { error } = await supabase.from("price_lists").delete().eq("id", l.id);
    if (error) toast.error(error.message);
    else { toast.success("Lista excluída."); load(); }
  };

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
        <h2 className="text-[26px] font-bold leading-tight tracking-[-0.04em]">Listas de preços</h2>
      </div>
      <Link to="/app/$slug/finance" params={{ slug }} className="mb-4 hidden items-center gap-1 text-sm text-muted-foreground hover:text-foreground xl:inline-flex">
        <ArrowLeft className="h-4 w-4" /> Financeiro
      </Link>
      <div className="mb-6 hidden items-center gap-3 xl:flex">
        <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
          <Tag className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-xl font-semibold">Lista de preços</h1>
          <p className="text-sm text-muted-foreground">
            Crie listas que serão exibidas nas buscas de produtos.
          </p>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-background p-4">
        <p className="mb-3 text-sm font-medium">
          {editingId ? "Editar lista" : "Nova lista de preços"}
        </p>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto_auto]">
          <div>
            <Label htmlFor="pl-name" className="text-xs text-muted-foreground">Nome da lista</Label>
            <Input
              id="pl-name"
              placeholder="Ex.: Queima de estoque"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">Ajuste</Label>
            <div className="flex h-10 rounded-md border border-input bg-background p-0.5">
              <button
                type="button"
                onClick={() => setType("DECREASE")}
                className={cn(
                  "flex items-center gap-1 rounded px-3 text-sm transition",
                  type === "DECREASE" ? "bg-emerald-500/15 text-emerald-700" : "text-muted-foreground hover:text-foreground"
                )}
              >
                <TrendingDown className="h-4 w-4" /> Reduzir
              </button>
              <button
                type="button"
                onClick={() => setType("INCREASE")}
                className={cn(
                  "flex items-center gap-1 rounded px-3 text-sm transition",
                  type === "INCREASE" ? "bg-rose-500/15 text-rose-700" : "text-muted-foreground hover:text-foreground"
                )}
              >
                <TrendingUp className="h-4 w-4" /> Aumentar
              </button>
            </div>
          </div>
          <div>
            <Label htmlFor="pl-pct" className="text-xs text-muted-foreground">Porcentagem</Label>
            <div className="flex items-center gap-1">
              <Input
                id="pl-pct"
                type="text"
                step="0.01"
                min="0"
                inputMode="decimal"
                value={percent}
                onChange={(e) => setPercent(e.target.value)}
                placeholder="0"
                className="w-28"
              />
              <span className="text-sm text-muted-foreground">%</span>
            </div>
          </div>
          <div className="flex items-end gap-2">
            <Button onClick={handleSave} disabled={saving}>
              {editingId ? <Save className="mr-2 h-4 w-4" /> : <Plus className="mr-2 h-4 w-4" />}
              {saving ? "Salvando..." : editingId ? "Salvar" : "Adicionar"}
            </Button>
            {editingId && (
              <Button variant="outline" onClick={resetForm}>
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>
        </div>
      </div>

      <div className="mt-6">
        {loading ? (
          <div className="rounded-xl border border-dashed border-border bg-background p-10 text-center text-sm text-muted-foreground">
            Carregando...
          </div>
        ) : lists.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-background p-10 text-center text-sm text-muted-foreground">
            Nenhuma lista de preços cadastrada.
          </div>
        ) : (
          <div className="space-y-2">
            {lists.map((l) => {
              const isIncrease = l.adjustment_type === "INCREASE";
              return (
                <div key={l.id} className="flex items-center justify-between rounded-xl border border-border bg-background p-4">
                  <div className="flex items-center gap-3">
                    <div className={cn(
                      "grid h-10 w-10 place-items-center rounded-lg",
                      isIncrease ? "bg-rose-500/10 text-rose-700" : "bg-emerald-500/10 text-emerald-700"
                    )}>
                      {isIncrease ? <TrendingUp className="h-5 w-5" /> : <TrendingDown className="h-5 w-5" />}
                    </div>
                    <div>
                      <p className="font-medium">
                        {l.name}
                        {l.is_default && (
                          <span className="ml-2 rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                            Padrão
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {isIncrease ? "Aumentar" : "Reduzir"} {Number(l.adjustment_percent).toFixed(2)}%
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button variant="ghost" size="icon" onClick={() => handleEdit(l)} aria-label="Editar">
                      <Pencil className="h-4 w-4" />
                    </Button>
                    {!l.is_default && (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDelete(l)}
                        aria-label="Excluir"
                        className="text-destructive hover:text-destructive"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
