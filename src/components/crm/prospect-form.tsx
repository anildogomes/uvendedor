import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Loader2, Search, UserCheck, X } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  createProspect,
  crmLoadErrorMessage,
  linkProspectCustomer,
  searchCustomers,
  updateProspect,
  type CustomerOption,
  type ProspectOverview,
  type Seller,
} from "@/lib/crm-commercial";
import { PROSPECT_ORIGIN_OPTIONS } from "@/lib/crm-commercial";

/**
 * Cadastro da prospecção (ETAPA 5 — §2).
 *
 * Três seções:
 *  1. Identificação — com pesquisa prévia na base de clientes para
 *     evitar duplicidade (o prospect passa a referenciar o cliente
 *     existente; nenhum segundo cadastro de cliente é criado);
 *  2. Origem — de onde veio a oportunidade;
 *  3. Responsabilidade comercial — vendedor responsável, tipo
 *     (interno/externo), data da prospecção e descrição da oportunidade.
 *
 * O registro é gravado pela RPC `crm_create_prospect`; o histórico da
 * prospecção é mantido pelo banco (nada é apagado).
 */

export type ProspectFormProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string;
  userId: string | null;
  sellers: Seller[];
  /** Gerentes podem definir o vendedor responsável de outro vendedor. */
  canAssignOthers: boolean;
  /** Prospecção em edição (o histórico "atualizado" é gravado pelo banco). */
  editing?: ProspectOverview | null;
  onSaved: (prospectId: string) => void;
};

type FormState = {
  companyName: string;
  contactName: string;
  document: string;
  phone: string;
  whatsapp: string;
  email: string;
  city: string;
  state: string;
  address: string;
  origin: string;
  ownerId: string;
  sellerType: string;
  prospectDate: string;
  opportunity: string;
  notes: string;
  customerId: string;
};

const EMPTY: FormState = {
  companyName: "",
  contactName: "",
  document: "",
  phone: "",
  whatsapp: "",
  email: "",
  city: "",
  state: "",
  address: "",
  origin: "visita_externa",
  ownerId: "",
  sellerType: "interno",
  prospectDate: "",
  opportunity: "",
  notes: "",
  customerId: "",
};

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <p className="mt-1 text-[11px] font-semibold uppercase tracking-wide text-[#94A3B8]">{children}</p>
  );
}

export function ProspectForm({
  open,
  onOpenChange,
  companyId,
  userId,
  sellers,
  canAssignOthers,
  editing,
  onSaved,
}: ProspectFormProps) {
  const [form, setForm] = useState<FormState>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [customerQuery, setCustomerQuery] = useState("");
  const [customerResults, setCustomerResults] = useState<CustomerOption[]>([]);
  const [searching, setSearching] = useState(false);
  const [linkedCustomer, setLinkedCustomer] = useState<CustomerOption | null>(null);

  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);

  /* Carrega o registro em edição (ou limpa o formulário). */
  useEffect(() => {
    if (!open) return;
    if (editing) {
      setForm({
        companyName: editing.company_name ?? "",
        contactName: editing.contact_name ?? "",
        document: editing.document ?? "",
        phone: editing.phone ?? "",
        whatsapp: editing.whatsapp ?? "",
        email: editing.email ?? "",
        city: editing.city ?? "",
        state: editing.state ?? "",
        address: editing.address ?? "",
        origin: editing.origin ?? "visita_externa",
        ownerId: editing.owner_id ?? "",
        sellerType: editing.seller_type_resolved ?? editing.seller_type ?? "interno",
        prospectDate: (editing.prospect_date ?? editing.created_at ?? "").slice(0, 10),
        opportunity: editing.opportunity ?? "",
        notes: editing.notes ?? "",
        customerId: editing.customer_id ?? "",
      });
      setLinkedCustomer(
        editing.customer_id
          ? {
              id: editing.customer_id,
              name: editing.customer_name ?? editing.company_name,
              trade_name: null,
              document: editing.customer_document,
              phone: editing.customer_phone,
              city: editing.customer_city,
            }
          : null,
      );
    } else {
      setForm({ ...EMPTY, ownerId: userId ?? "", prospectDate: today });
      setLinkedCustomer(null);
    }
    setCustomerQuery("");
    setCustomerResults([]);
  }, [open, editing, userId, today]);

  /* Pesquisa prévia na base de clientes (§2). */
  useEffect(() => {
    if (!open) return;
    const term = customerQuery.trim();
    if (term.length < 2) {
      setCustomerResults([]);
      return;
    }
    let active = true;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      const rows = await searchCustomers(companyId, term, 12);
      if (!active) return;
      setCustomerResults(rows);
      setSearching(false);
    }, 300);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [customerQuery, companyId, open]);

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function linkCustomer(option: CustomerOption) {
    setLinkedCustomer(option);
    setForm((prev) => ({
      ...prev,
      customerId: option.id,
      companyName: option.name,
      document: option.document ?? prev.document,
      phone: option.phone ?? prev.phone,
      city: option.city ?? prev.city,
    }));
    setCustomerQuery("");
    setCustomerResults([]);
  }

  function unlinkCustomer() {
    setLinkedCustomer(null);
    setForm((prev) => ({ ...prev, customerId: "" }));
  }

  async function save() {
    if (!form.companyName.trim()) {
      toast.error("Informe o nome da empresa do prospect.");
      return;
    }
    if (saving) return;
    setSaving(true);
    const payload = {
      company_name: form.companyName.trim(),
      contact_name: form.contactName.trim() || null,
      document: form.document.trim() || null,
      phone: form.phone.trim() || null,
      whatsapp: form.whatsapp.trim() || null,
      email: form.email.trim() || null,
      city: form.city.trim() || null,
      state: form.state.trim() || null,
      address: form.address.trim() || null,
      origin: form.origin || null,
      seller_type: form.sellerType || null,
      prospect_date: form.prospectDate ? new Date(`${form.prospectDate}T12:00:00`).toISOString() : null,
      opportunity: form.opportunity.trim() || null,
      notes: form.notes.trim() || null,
      owner_id: form.ownerId || userId || null,
      customer_id: form.customerId || null,
    };
    try {
      if (editing) {
        await updateProspect(editing.id, payload);
        /* Vínculo com cliente já cadastrado (§2/§5): usa o fluxo de vínculo,
           que preserva atendimentos, agendamentos e histórico. */
        if (form.customerId && form.customerId !== editing.customer_id) {
          await linkProspectCustomer(editing.id, form.customerId);
        }
        toast.success("Prospecção atualizada.");
        onSaved(editing.id);
      } else {
        const id = await createProspect(companyId, { ...payload, status: "novo" });
        toast.success("Prospecção cadastrada.");
        onSaved(id);
      }
      onOpenChange(false);
    } catch (err) {
      toast.error(crmLoadErrorMessage(err, "Não foi possível salvar a prospecção."));
    } finally {
      setSaving(false);
    }
  }

  const sellerList = canAssignOthers ? sellers : sellers.filter((s) => s.user_id === userId);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-lg">
        <SheetHeader className="border-b border-black/[0.06] px-4 py-4 text-left">
          <SheetTitle className="text-base font-semibold">
            {editing ? "Editar prospecção" : "Nova prospecção"}
          </SheetTitle>
          <SheetDescription className="text-xs text-muted-foreground">
            Cadastro único do prospect — nenhum cliente é duplicado.
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-4 px-4 py-4">
          {/* ---------- SEÇÃO 1 — Identificação ---------- */}
          <SectionTitle>Identificação</SectionTitle>

          <div className="space-y-1">
            <Label htmlFor="crm-prospect-empresa" className="text-[11px] font-medium text-slate-600">
              Nome da empresa *
            </Label>
            <Input
              id="crm-prospect-empresa"
              value={form.companyName}
              onChange={(e) => set("companyName", e.target.value)}
              placeholder="Nome da empresa"
            />
          </div>

          {/* Pesquisa prévia na base de clientes (evita duplicidade). */}
          <div className="space-y-1">
            <Label htmlFor="crm-prospect-busca" className="text-[11px] font-medium text-slate-600">
              Pesquisa na base de clientes
            </Label>
            {linkedCustomer ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  <UserCheck className="h-4 w-4 shrink-0 text-emerald-700" />
                  <div className="min-w-0">
                    <p className="truncate text-[12px] font-semibold text-emerald-900">
                      {linkedCustomer.name}
                    </p>
                    <p className="truncate text-[11px] text-emerald-800/80">
                      Cliente já cadastrado — vinculado, sem novo cadastro.
                    </p>
                  </div>
                </div>
                {!editing ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 shrink-0 text-emerald-800"
                    onClick={unlinkCustomer}
                    aria-label="Desvincular cliente"
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                ) : null}
              </div>
            ) : (
              <>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]" />
                  <Input
                    id="crm-prospect-busca"
                    className="pl-8"
                    value={customerQuery}
                    onChange={(e) => setCustomerQuery(e.target.value)}
                    placeholder="Nome, CNPJ ou telefone do cliente"
                  />
                  {searching ? (
                    <Loader2 className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-[#94A3B8]" />
                  ) : null}
                </div>
                {customerResults.length > 0 ? (
                  <div className="max-h-40 overflow-y-auto rounded-lg border border-black/[0.06] bg-white">
                    {customerResults.map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        className="flex w-full items-center justify-between gap-2 border-b border-black/[0.04] px-3 py-2 text-left last:border-b-0 hover:bg-[#F8FAFC]"
                        onClick={() => linkCustomer(option)}
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-[12px] font-medium">{option.name}</span>
                          <span className="block truncate text-[11px] text-[#64748B]">
                            {option.document || option.phone || "Sem documento/telefone"}
                            {option.city ? ` — ${option.city}` : ""}
                          </span>
                        </span>
                        <Badge variant="outline" className="shrink-0 text-[10px]">
                          Vincular
                        </Badge>
                      </button>
                    ))}
                  </div>
                ) : null}
              </>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="crm-prospect-contato" className="text-[11px] font-medium text-slate-600">
                Responsável
              </Label>
              <Input
                id="crm-prospect-contato"
                value={form.contactName}
                onChange={(e) => set("contactName", e.target.value)}
                placeholder="Nome do contato"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="crm-prospect-doc" className="text-[11px] font-medium text-slate-600">
                CNPJ / CPF
              </Label>
              <Input
                id="crm-prospect-doc"
                value={form.document}
                onChange={(e) => set("document", e.target.value)}
                inputMode="numeric"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="crm-prospect-tel" className="text-[11px] font-medium text-slate-600">
                Telefone
              </Label>
              <Input
                id="crm-prospect-tel"
                value={form.phone}
                onChange={(e) => set("phone", e.target.value)}
                inputMode="tel"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="crm-prospect-wpp" className="text-[11px] font-medium text-slate-600">
                WhatsApp
              </Label>
              <Input
                id="crm-prospect-wpp"
                value={form.whatsapp}
                onChange={(e) => set("whatsapp", e.target.value)}
                inputMode="tel"
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="crm-prospect-email" className="text-[11px] font-medium text-slate-600">
              E-mail
            </Label>
            <Input
              id="crm-prospect-email"
              type="email"
              value={form.email}
              onChange={(e) => set("email", e.target.value)}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="crm-prospect-cidade" className="text-[11px] font-medium text-slate-600">
                Cidade
              </Label>
              <Input
                id="crm-prospect-cidade"
                value={form.city}
                onChange={(e) => set("city", e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="crm-prospect-uf" className="text-[11px] font-medium text-slate-600">
                Estado
              </Label>
              <Input
                id="crm-prospect-uf"
                value={form.state}
                onChange={(e) => set("state", e.target.value.toUpperCase().slice(0, 2))}
                maxLength={2}
                placeholder="CE"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="crm-prospect-endereco" className="text-[11px] font-medium text-slate-600">
                Endereço
              </Label>
              <Input
                id="crm-prospect-endereco"
                value={form.address}
                onChange={(e) => set("address", e.target.value)}
              />
            </div>
          </div>

          {/* ---------- SEÇÃO 2 — Origem ---------- */}
          <SectionTitle>Origem</SectionTitle>
          <div className="space-y-1">
            <Label htmlFor="crm-prospect-origem" className="text-[11px] font-medium text-slate-600">
              Como conheceu a oportunidade
            </Label>
            <Select value={form.origin} onValueChange={(v) => set("origin", v)}>
              <SelectTrigger id="crm-prospect-origem" className="h-9 text-[13px]">
                <SelectValue placeholder="Selecione a origem" />
              </SelectTrigger>
              <SelectContent>
                {PROSPECT_ORIGIN_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* ---------- SEÇÃO 3 — Responsabilidade comercial ---------- */}
          <SectionTitle>Responsabilidade comercial</SectionTitle>

          <div className="space-y-1">
            <Label htmlFor="crm-prospect-vendedor" className="text-[11px] font-medium text-slate-600">
              Vendedor responsável
            </Label>
            <Select
              value={form.ownerId || "todos"}
              onValueChange={(v) => set("ownerId", v === "todos" ? "" : v)}
              disabled={!canAssignOthers}
            >
              <SelectTrigger id="crm-prospect-vendedor" className="h-9 text-[13px]">
                <SelectValue placeholder="Selecione o vendedor" />
              </SelectTrigger>
              <SelectContent>
                {sellerList.map((seller) => (
                  <SelectItem key={seller.user_id} value={seller.user_id}>
                    {seller.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {!canAssignOthers ? (
              <p className="text-[11px] text-[#94A3B8]">
                Você é o responsável por esta prospecção.
              </p>
            ) : null}
          </div>

          <div className="space-y-1">
            <Label htmlFor="crm-prospect-tipo" className="text-[11px] font-medium text-slate-600">
              Tipo do vendedor
            </Label>
            <Select value={form.sellerType} onValueChange={(v) => set("sellerType", v)}>
              <SelectTrigger id="crm-prospect-tipo" className="h-9 text-[13px]">
                <SelectValue placeholder="Selecione" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="interno">Vendedor interno</SelectItem>
                <SelectItem value="externo">Vendedor externo</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label htmlFor="crm-prospect-data" className="text-[11px] font-medium text-slate-600">
              Data da prospecção
            </Label>
            <Input
              id="crm-prospect-data"
              type="date"
              value={form.prospectDate}
              onChange={(e) => set("prospectDate", e.target.value)}
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="crm-prospect-oportunidade" className="text-[11px] font-medium text-slate-600">
              Descrição da oportunidade
            </Label>
            <Textarea
              id="crm-prospect-oportunidade"
              value={form.opportunity}
              onChange={(e) => set("opportunity", e.target.value)}
              rows={3}
              placeholder="Ex.: linha de bebidas para o mercado do Jaguaré"
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="crm-prospect-notas" className="text-[11px] font-medium text-slate-600">
              Observações
            </Label>
            <Textarea
              id="crm-prospect-notas"
              value={form.notes}
              onChange={(e) => set("notes", e.target.value)}
              rows={3}
            />
          </div>
        </div>

        <SheetFooter className="flex-col gap-2 border-t border-black/[0.06] bg-white px-4 py-3 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button type="button" onClick={() => void save()} disabled={saving}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            {editing ? "Salvar alterações" : "Salvar prospecção"}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
