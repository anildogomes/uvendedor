import { useEffect, useMemo, useState } from "react";
import { History, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CommercialTimeline } from "@/components/crm/commercial-timeline";
import {
  CHANNEL_OPTIONS,
  PERIODO_OPTIONS,
  RESULT_OPTIONS,
  fetchCommercialTimeline,
  localPeriodBounds,
  type PeriodoFilter,
  type Seller,
  type TimelineEvent,
} from "@/lib/crm-commercial";

/**
 * Histórico individual do cliente (ETAPA 5 — §9).
 *
 * Abre a partir da listagem de clientes, dos atendimentos, da agenda ou
 * do cadastro de prospecção. Os filtros (período, vendedor, canal,
 * assunto e resultado) são aplicados no banco, e o vendedor autenticado
 * só enxerga a própria carteira quando não tem permissão de gestão.
 */
export function CustomerHistoryDialog({
  open,
  onOpenChange,
  companyId,
  customerId,
  customerName,
  timeZone,
  sellers,
  currentUserId,
  canViewAllSellers,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string;
  customerId: string | null;
  customerName: string | null;
  timeZone: string;
  sellers: Seller[];
  currentUserId: string | null;
  canViewAllSellers: boolean;
}) {
  const [periodo, setPeriodo] = useState<PeriodoFilter>("todos");
  const [vendedor, setVendedor] = useState("todos");
  const [canal, setCanal] = useState("todos");
  const [resultado, setResultado] = useState("todos");
  const [assunto, setAssunto] = useState("");
  const [events, setEvents] = useState<TimelineEvent[]>([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(false);

  /* Sem permissão de gestão, o filtro de vendedor fica preso ao próprio
     calendário (§9 e §12). */
  useEffect(() => {
    if (!open) return;
    setVendedor(canViewAllSellers ? "todos" : (currentUserId ?? "todos"));
  }, [open, canViewAllSellers, currentUserId]);

  const window = useMemo(() => {
    if (periodo === "todos") return null;
    return localPeriodBounds(
      timeZone,
      periodo === "hoje" ? "dia" : periodo === "semana" ? "semana" : "mes",
    );
  }, [periodo, timeZone]);

  useEffect(() => {
    if (!open || !customerId) return;
    let active = true;
    setLoading(true);
    void (async () => {
      try {
        const { rows, count: total } = await fetchCommercialTimeline({
          companyId,
          customerId,
          vendedor,
          canal,
          resultado,
          assunto: assunto.trim() || undefined,
          window,
          limit: 100,
          count: true,
          order: "desc",
        });
        if (!active) return;
        setEvents(rows);
        setCount(total);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [open, companyId, customerId, vendedor, canal, resultado, assunto, window]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-semibold">
            <History className="h-4 w-4 text-emerald-700" />
            Histórico comercial — {customerName ?? "cliente"}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Atendimentos, contatos, retornos, prospecções, conversões e cancelamentos do cliente.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="space-y-1">
            <Label htmlFor="hist-periodo" className="text-[11px] font-medium text-slate-600">
              Período
            </Label>
            <Select value={periodo} onValueChange={(v) => setPeriodo(v as PeriodoFilter)}>
              <SelectTrigger id="hist-periodo" className="h-9 text-[13px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PERIODO_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label htmlFor="hist-vendedor" className="text-[11px] font-medium text-slate-600">
              Vendedor
            </Label>
            <Select
              value={vendedor}
              onValueChange={setVendedor}
              disabled={!canViewAllSellers}
            >
              <SelectTrigger id="hist-vendedor" className="h-9 text-[13px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {canViewAllSellers ? <SelectItem value="todos">Todos os vendedores</SelectItem> : null}
                {sellers.map((seller) => (
                  <SelectItem key={seller.user_id} value={seller.user_id}>
                    {seller.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label htmlFor="hist-canal" className="text-[11px] font-medium text-slate-600">
              Canal
            </Label>
            <Select value={canal} onValueChange={setCanal}>
              <SelectTrigger id="hist-canal" className="h-9 text-[13px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos</SelectItem>
                {CHANNEL_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label htmlFor="hist-resultado" className="text-[11px] font-medium text-slate-600">
              Resultado
            </Label>
            <Select value={resultado} onValueChange={setResultado}>
              <SelectTrigger id="hist-resultado" className="h-9 text-[13px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos</SelectItem>
                {RESULT_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label htmlFor="hist-assunto" className="text-[11px] font-medium text-slate-600">
              Assunto
            </Label>
            <Input
              id="hist-assunto"
              value={assunto}
              onChange={(e) => setAssunto(e.target.value)}
              placeholder="Contém..."
            />
          </div>
        </div>

        <div className="max-h-[60vh] overflow-y-auto pr-1">
          <p className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
            {loading ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando...
              </>
            ) : (
              `${count} registro(s) no histórico`
            )}
          </p>
          <CommercialTimeline
            events={events}
            timeZone={timeZone}
            loading={loading}
            emptyMessage="Nenhum registro encontrado para os filtros selecionados."
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
