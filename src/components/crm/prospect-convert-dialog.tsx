import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Loader2, Search, UserCheck } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  convertProspectToCustomer,
  crmLoadErrorMessage,
  searchCustomers,
  type CustomerOption,
  type ProspectOverview,
} from "@/lib/crm-commercial";

/**
 * Conversão do prospect em cliente (ETAPA 5 — §5).
 *
 * Regras respeitadas:
 *  - primeiro se procura um cliente já cadastrado — a conversão apenas
 *    o vincula (nenhum cadastro duplicado);
 *  - se for realmente um cliente novo, o cadastro usa o mesmo fluxo da
 *    tela de clientes e só grava os dados reais informados (nada
 *    fictício, nada incompleto);
 *  - atendimentos, agendamentos e histórico do prospect são preservados;
 *    depois da conversão o prospect continua consultável.
 */
export function ProspectConvertDialog({
  open,
  onOpenChange,
  companyId,
  prospect,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string;
  prospect: ProspectOverview | null;
  onDone: (customerId: string) => void;
}) {
  const [mode, setMode] = useState<"vincular" | "novo">("vincular");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CustomerOption[]>([]);
  const [selected, setSelected] = useState<CustomerOption | null>(null);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState("");
  const [document, setDocument] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [address, setAddress] = useState("");

  useEffect(() => {
    if (!open || !prospect) return;
    setMode("vincular");
    setQuery("");
    setResults([]);
    setSelected(null);
    /* Pré-preenche apenas com o que já existe no cadastro do prospect. */
    setName(prospect.company_name ?? "");
    setDocument(prospect.document ?? prospect.customer_document ?? "");
    setPhone(prospect.phone ?? prospect.customer_phone ?? "");
    setEmail(prospect.email ?? "");
    setCity(prospect.city ?? prospect.customer_city ?? "");
    setState(prospect.state ?? "");
    setAddress(prospect.address ?? "");
  }, [open, prospect]);

  const term = useMemo(() => query.trim(), [query]);

  useEffect(() => {
    if (!open || mode !== "vincular") return;
    if (term.length < 2) {
      setResults([]);
      return;
    }
    let active = true;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      const rows = await searchCustomers(companyId, term, 12);
      if (!active) return;
      setResults(rows);
      setSearching(false);
    }, 300);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [term, companyId, open, mode]);

  async function convert() {
    if (!prospect) return;
    setSaving(true);
    try {
      const customerId = await convertProspectToCustomer({
        prospectId: prospect.id,
        customerId: mode === "vincular" ? selected?.id ?? null : null,
        customer:
          mode === "novo"
            ? {
                name: name.trim(),
                document: document.trim() || null,
                phone: phone.trim() || null,
                email: email.trim() || null,
                city: city.trim() || null,
                state: state.trim() || null,
                address: address.trim() || null,
              }
            : null,
      });
      toast.success("Prospecção convertida em cliente.");
      onDone(customerId);
      onOpenChange(false);
    } catch (err) {
      toast.error(crmLoadErrorMessage(err, "Não foi possível converter a prospecção."));
    } finally {
      setSaving(false);
    }
  }

  const canConfirm =
    mode === "vincular" ? !!selected : name.trim().length > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Converter em cliente</DialogTitle>
          <DialogDescription>
            {prospect
              ? `${prospect.company_name} — o histórico, os atendimentos e os agendamentos são preservados.`
              : "Selecione o cliente da prospecção."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="flex gap-2">
            <Button
              type="button"
              variant={mode === "vincular" ? "default" : "outline"}
              size="sm"
              onClick={() => setMode("vincular")}
            >
              Vincular cliente existente
            </Button>
            <Button
              type="button"
              variant={mode === "novo" ? "default" : "outline"}
              size="sm"
              onClick={() => setMode("novo")}
            >
              Cadastrar cliente novo
            </Button>
          </div>

          {mode === "vincular" ? (
            <div className="space-y-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]" />
                <Input
                  className="pl-8"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar por nome, CNPJ ou telefone"
                  aria-label="Buscar cliente existente"
                />
                {searching ? (
                  <Loader2 className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-[#94A3B8]" />
                ) : null}
              </div>

              {selected ? (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2">
                  <span className="flex min-w-0 items-center gap-2">
                    <UserCheck className="h-4 w-4 shrink-0 text-emerald-700" />
                    <span className="truncate text-[13px] font-medium text-emerald-900">
                      {selected.name}
                    </span>
                  </span>
                  <Badge variant="outline" className="shrink-0 text-[10px]">
                    Vinculado
                  </Badge>
                </div>
              ) : null}

              {results.length ? (
                <div className="max-h-48 overflow-y-auto rounded-lg border border-black/[0.06] bg-white">
                  {results.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => setSelected(option)}
                      className="flex w-full flex-col items-start gap-0 border-b border-black/[0.04] px-3 py-2 text-left last:border-b-0 hover:bg-[#F8FAFC]"
                    >
                      <span className="truncate text-[12px] font-medium">{option.name}</span>
                      <span className="truncate text-[11px] text-[#64748B]">
                        {option.document || option.phone || "Sem documento/telefone"}
                        {option.city ? ` — ${option.city}` : ""}
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}

              {prospect?.customer_id ? (
                <p className="text-[11px] text-[#64748B]">
                  Esta prospecção já está vinculada a um cliente
                  {prospect.customer_name ? ` (${prospect.customer_name})` : ""}.
                </p>
              ) : null}
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-[11px] text-[#64748B]">
                Só são gravados os dados informados abaixo — nenhum cadastro fictício é criado.
              </p>
              <div className="space-y-1">
                <Label htmlFor="crm-convert-nome" className="text-[11px] font-medium text-slate-600">
                  Nome / razão social *
                </Label>
                <Input
                  id="crm-convert-nome"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="crm-convert-doc" className="text-[11px] font-medium text-slate-600">
                    CNPJ / CPF
                  </Label>
                  <Input
                    id="crm-convert-doc"
                    value={document}
                    onChange={(e) => setDocument(e.target.value)}
                    inputMode="numeric"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="crm-convert-tel" className="text-[11px] font-medium text-slate-600">
                    Telefone
                  </Label>
                  <Input
                    id="crm-convert-tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    inputMode="tel"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="crm-convert-email" className="text-[11px] font-medium text-slate-600">
                    E-mail
                  </Label>
                  <Input
                    id="crm-convert-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="crm-convert-cidade" className="text-[11px] font-medium text-slate-600">
                    Cidade
                  </Label>
                  <Input
                    id="crm-convert-cidade"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="crm-convert-uf" className="text-[11px] font-medium text-slate-600">
                    Estado
                  </Label>
                  <Input
                    id="crm-convert-uf"
                    value={state}
                    onChange={(e) => setState(e.target.value.toUpperCase().slice(0, 2))}
                    maxLength={2}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="crm-convert-endereco" className="text-[11px] font-medium text-slate-600">
                    Endereço
                  </Label>
                  <Input
                    id="crm-convert-endereco"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button type="button" onClick={() => void convert()} disabled={saving || !canConfirm}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Confirmar conversão
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
