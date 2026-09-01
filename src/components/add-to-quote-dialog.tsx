import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { FilePlus2, FileText, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { quoteDraft, type CartLine } from "@/lib/cart-storage";

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  companyId: string | null;
  slug: string;
  line: CartLine | null;
}

interface DraftQuote {
  id: string;
  number: number | null;
  customer_name: string | null;
  total: number | string | null;
}

export function AddToQuoteDialog({ open, onOpenChange, companyId, slug, line }: Props) {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"choose" | "existing">("choose");
  const [drafts, setDrafts] = useState<DraftQuote[]>([]);
  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);

  useEffect(() => {
    if (open) setMode("choose");
  }, [open]);

  useEffect(() => {
    if (mode !== "existing" || !companyId) return;
    setLoading(true);
    supabase
      .from("quotes")
      .select("id, number, customer_name, total")
      .eq("company_id", companyId)
      .eq("status", "DRAFT")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(50)
      .then(({ data }) => {
        setDrafts((data as DraftQuote[]) ?? []);
        setLoading(false);
      });
  }, [mode, companyId]);

  if (!line) return null;

  const handleNew = () => {
    if (!companyId) return;
    quoteDraft.add(companyId, line);
    onOpenChange(false);
    navigate({ to: "/app/$slug/orders/new", params: { slug } });
  };

  const handleAddToExisting = async (q: DraftQuote) => {
    if (!companyId) return;
    setAdding(q.id);
    const subtotal = line.price * line.qty;
    const { error } = await supabase.from("quote_items").insert({
      quote_id: q.id,
      product_id: line.product_id,
      product_name: line.name,
      product_sku: line.sku ?? null,
      quantity: line.qty,
      price: line.price,
    });
    if (error) {
      setAdding(null);
      return toast.error(error.message);
    }
    await supabase
      .from("quotes")
      .update({ total: Number(q.total ?? 0) + subtotal })
      .eq("id", q.id);
    setAdding(null);
    onOpenChange(false);
    toast.success(`Adicionado ao orçamento #${q.number ?? "—"}`);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Adicionar "{line.name}"</DialogTitle>
          <DialogDescription>
            {line.qty}x · Escolha onde adicionar este produto.
          </DialogDescription>
        </DialogHeader>

        {mode === "choose" ? (
          <div className="grid gap-2">
            <button
              onClick={handleNew}
              className="flex items-start gap-3 rounded-lg border border-border p-3 text-left transition hover:border-primary/50 hover:bg-accent/40"
            >
              <div className="grid h-9 w-9 place-items-center rounded-md bg-primary/10 text-primary">
                <FilePlus2 className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-medium">Novo orçamento</p>
                <p className="text-xs text-muted-foreground">Inicia o assistente já com este item.</p>
              </div>
            </button>
            <button
              onClick={() => setMode("existing")}
              className="flex items-start gap-3 rounded-lg border border-border p-3 text-left transition hover:border-primary/50 hover:bg-accent/40"
            >
              <div className="grid h-9 w-9 place-items-center rounded-md bg-primary/10 text-primary">
                <FileText className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-medium">Adicionar a orçamento existente</p>
                <p className="text-xs text-muted-foreground">Escolha um rascunho aberto.</p>
              </div>
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <Button variant="ghost" size="sm" onClick={() => setMode("choose")}>← Voltar</Button>
            {loading ? (
              <p className="py-4 text-center text-sm text-muted-foreground">Carregando...</p>
            ) : drafts.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                Nenhum orçamento em rascunho.
              </p>
            ) : (
              <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-lg border border-border">
                {drafts.map((q) => (
                  <li key={q.id}>
                    <button
                      disabled={adding !== null}
                      onClick={() => handleAddToExisting(q)}
                      className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-muted disabled:opacity-50"
                    >
                      <div className="min-w-0">
                        <p className="font-mono text-xs text-muted-foreground">#{q.number ?? "—"}</p>
                        <p className="truncate font-medium">{q.customer_name ?? "Sem cliente"}</p>
                      </div>
                      {adding === q.id && <Loader2 className="h-4 w-4 animate-spin" />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
