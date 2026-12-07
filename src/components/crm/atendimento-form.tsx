import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Check, ChevronDown, Loader2, Search, UserRound, X } from "lucide-react";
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
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ATENDIMENTO_SUBJECTS,
  CHANNEL_OPTIONS,
  SELLER_TYPE_LABEL,
  VISIT_LOCATION_LABEL,
  createAppointment,
  crmLoadErrorMessage,
  localDate,
  localDateTimeParts,
  registerContact,
  rescheduleAppointment,
  searchCustomers,
  updateAppointment,
  cancelAppointment,
  zonedToUtc,
  type Appointment,
  type CustomerInteraction,
  type CustomerOption,
  type Prospect,
  type Seller,
} from "@/lib/crm-commercial";
import { cn } from "@/lib/utils";

/**
 * ETAPA 3 — formulário de cadastro/edição de atendimento.
 *
 * Gaveta lateral larga, organizada em seções (A–E), com coluna única no
 * mobile. O atendimento é gravado como histórico comercial independente:
 * o registro é criado em `service_interactions` com `record_kind = 'atendimento'`
 * e o retorno (quando solicitado) é criado na mesma transação, já vinculado
 * ao atendimento de origem.
 */

export type AtendimentoFormProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string;
  timeZone: string;
  userId: string | null;
  /** Gestor pode atribuir o atendimento a outro vendedor. */
  canAssignOthers: boolean;
  sellers: Seller[];
  prospects: Prospect[];
  resultOptions: { value: string; label: string }[];
  /** Atendimento em edição (null = novo registro). */
  editing: CustomerInteraction | null;
  /** Retorno já existente do atendimento em edição. */
  existingFollowUp: Appointment | null;
  /**
   * ETAPA 4 — §7: compromisso de origem. Quando informado, o formulário é
   * aberto para registrar o contato a partir do follow-up (cliente, vendedor,
   * tipo, canal, assunto e objetivo já vêm preenchidos).
   */
  originAppointment?: Appointment | null;
  /**
   * ETAPA 5 — §4: prospecção pré-vinculada. Abre o formulário de
   * atendimento já com o prospect selecionado, para registrar o contato
   * sem recadastrar nada.
   */
  defaultProspect?: {
    id: string;
    company_name: string;
    phone?: string | null;
    customer_id?: string | null;
    customer_name?: string | null;
  } | null;
  onSaved: (info: {
    id: string;
    followUpId: string | null;
    result?: string | null;
    notes?: string | null;
  }) => void;
};

type FormState = {
  customerId: string;
  customerLabel: string;
  customerSearch: string;
  tipoInteracao: "atendimento" | "prospeccao";
  prospectId: string;
  prospectName: string;
  prospectPhone: string;
  vendedorId: string;
  tipoVendedor: "interno" | "externo";
  canal: string;
  visitLocation: "" | "empresa" | "cliente";
  data: string;
  hora: string;
  assunto: string;
  descricao: string;
  resultado: string;
  observacoes: string;
  agendarRetorno: "sim" | "nao";
  retornoData: string;
  retornoHora: string;
  retornoCanal: string;
  retornoObjetivo: string;
  retornoObservacoes: string;
};

const EMPTY: FormState = {
  customerId: "",
  customerLabel: "",
  customerSearch: "",
  tipoInteracao: "atendimento",
  prospectId: "",
  prospectName: "",
  prospectPhone: "",
  vendedorId: "",
  tipoVendedor: "interno",
  canal: "whatsapp",
  visitLocation: "",
  data: "",
  hora: "09:00",
  assunto: "",
  descricao: "",
  resultado: "",
  observacoes: "",
  agendarRetorno: "nao",
  retornoData: "",
  retornoHora: "09:00",
  retornoCanal: "whatsapp",
  retornoObjetivo: "",
  retornoObservacoes: "",
};

function useDebounced<T>(value: T, delay = 350) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

function Section({
  id,
  title,
  description,
  open,
  onToggle,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={id}
        className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left"
      >
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-slate-900">{title}</span>
          {description ? (
            <span className="block truncate text-[11px] text-slate-500">{description}</span>
          ) : null}
        </span>
        <ChevronDown
          className={cn("h-4 w-4 shrink-0 text-slate-400 transition-transform", open && "rotate-180")}
        />
      </button>
      {open ? (
        <div id={id} className="space-y-3 border-t border-black/[0.06] px-3 py-3">
          {children}
        </div>
      ) : null}
    </section>
  );
}

function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={htmlFor} className="text-[11px] font-medium text-slate-600">
        {label}
      </Label>
      {children}
      {hint ? <p className="text-[10px] text-slate-400">{hint}</p> : null}
    </div>
  );
}

export function AtendimentoForm({
  open,
  onOpenChange,
  companyId,
  timeZone,
  userId,
  canAssignOthers,
  sellers,
  prospects,
  resultOptions,
  editing,
  existingFollowUp,
  originAppointment = null,
  defaultProspect = null,
  onSaved,
}: AtendimentoFormProps) {
  const [form, setForm] = useState<FormState>(EMPTY);
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    a: true,
    b: true,
    c: true,
    d: true,
    e: true,
  });
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [searching, setSearching] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submittingRef = useRef(false);
  const dirtyRef = useRef(false);
  const initKeyRef = useRef<string | null>(null);
  const debouncedSearch = useDebounced(form.customerSearch);

  const seller = useMemo(
    () => sellers.find((s) => s.user_id === form.vendedorId) ?? null,
    [sellers, form.vendedorId],
  );

  /* ---------- Inicialização ---------- */
  useEffect(() => {
    if (!open) {
      initKeyRef.current = null;
      return;
    }
    const initKey = editing?.id ?? originAppointment?.id ?? defaultProspect?.id ?? "novo";
    if (initKeyRef.current === initKey) return;
    initKeyRef.current = initKey;
    dirtyRef.current = false;
    setError(null);
    if (editing) {
      const parts = localDateTimeParts(timeZone, editing.scheduled_at);
      const follow = existingFollowUp;
      const followParts = follow ? localDateTimeParts(timeZone, follow.scheduled_at) : { date: "", time: "" };
      setForm({
        ...EMPTY,
        customerId: editing.customer_id ?? "",
        customerLabel: editing.customer_name ?? "",
        tipoInteracao: editing.interaction_type === "prospeccao" ? "prospeccao" : "atendimento",
        prospectId: editing.prospect_id ?? "",
        prospectName: editing.prospect_company_name ?? "",
        prospectPhone: "",
        vendedorId: editing.seller_id ?? userId ?? "",
        tipoVendedor: (editing.seller_type === "externo" ? "externo" : "interno") as "interno" | "externo",
        canal: editing.channel ?? "whatsapp",
        data: parts.date,
        hora: parts.time || "09:00",
        assunto: editing.subject ?? "",
        descricao: editing.description ?? "",
        resultado: editing.result ?? "",
        observacoes: editing.result_notes ?? "",
        agendarRetorno: follow ? "sim" : "nao",
        retornoData: followParts.date,
        retornoHora: followParts.time || "09:00",
        retornoCanal: follow?.channel ?? editing.channel ?? "whatsapp",
        retornoObjetivo: follow?.objective ?? "",
        retornoObservacoes: follow?.description ?? "",
      });
      return;
    }

    /* ---------- Registro de contato a partir do compromisso (ETAPA 4 — §7) ---------- */
    if (originAppointment) {
      const today = localDate(timeZone);
      const now = localDateTimeParts(timeZone, new Date().toISOString());
      const isProspect = !!originAppointment.prospect_id;
      const origem =
        !canAssignOthers &&
        originAppointment.assigned_to &&
        originAppointment.assigned_to !== userId
          ? (userId ?? "")
          : (originAppointment.assigned_to ?? userId ?? "");
      setForm({
        ...EMPTY,
        customerId: originAppointment.customer_id ?? "",
        customerLabel: originAppointment.customer_name ?? "",
        tipoInteracao: isProspect ? "prospeccao" : "atendimento",
        prospectId: originAppointment.prospect_id ?? "",
        prospectName:
          originAppointment.prospect_company_name ?? originAppointment.prospect_name ?? "",
        prospectPhone: originAppointment.prospect_phone ?? "",
        vendedorId: origem,
        tipoVendedor: (originAppointment.seller_type === "externo"
          ? "externo"
          : "interno") as "interno" | "externo",
        canal: originAppointment.channel ?? "whatsapp",
        visitLocation: (originAppointment.visit_location ?? "") as "" | "empresa" | "cliente",
        data: today,
        hora: now.time || "09:00",
        assunto: originAppointment.subject ?? "",
        descricao: originAppointment.description ?? "",
        retornoData: today,
        retornoHora: now.time || "09:00",
        retornoCanal: originAppointment.channel ?? "whatsapp",
        retornoObjetivo: originAppointment.objective ?? "",
      });
      return;
    }

    const today = localDate(timeZone);
    const now = localDateTimeParts(timeZone, new Date().toISOString());
    const me = sellers.find((s) => s.user_id === userId);
    setForm({
      ...EMPTY,
      /* ETAPA 5 — §4: contato já vinculado à prospecção. */
      tipoInteracao: defaultProspect ? "prospeccao" : "atendimento",
      customerId: defaultProspect?.customer_id ?? "",
      customerLabel: defaultProspect?.customer_name ?? "",
      prospectId: defaultProspect?.id ?? "",
      prospectName: defaultProspect?.company_name ?? "",
      prospectPhone: defaultProspect?.phone ?? "",
      vendedorId: userId ?? "",
      tipoVendedor: (me?.seller_type === "externo" ? "externo" : "interno") as "interno" | "externo",
      data: today,
      hora: now.time || "09:00",
      retornoData: today,
      retornoHora: now.time || "09:00",
    });
  }, [open, editing, existingFollowUp, originAppointment, defaultProspect, timeZone, userId, sellers, canAssignOthers]);

  /* Tipo de vendedor do usuário autenticado (perfil carregado do banco). */
  useEffect(() => {
    if (!open || editing || originAppointment || dirtyRef.current) return;
    const me = sellers.find((s) => s.user_id === userId);
    if (!me?.seller_type) return;
    setForm((prev) =>
      prev.vendedorId === (userId ?? "")
        ? { ...prev, tipoVendedor: me.seller_type === "externo" ? "externo" : "interno" }
        : prev,
    );
  }, [open, editing, originAppointment, sellers, userId]);

  /* ---------- Busca de clientes ---------- */
  useEffect(() => {
    if (!open) return;
    if (!debouncedSearch.trim()) {
      setCustomers([]);
      return;
    }
    let disposed = false;
    setSearching(true);
    void searchCustomers(companyId, debouncedSearch, 12).then((rows) => {
      if (disposed) return;
      setCustomers(rows);
      setSearching(false);
    });
    return () => {
      disposed = true;
    };
  }, [open, companyId, debouncedSearch]);

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    dirtyRef.current = true;
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function toggleSection(key: string) {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function chooseCustomer(option: CustomerOption) {
    setForm((prev) => ({
      ...prev,
      customerId: option.id,
      customerLabel: option.name,
      customerSearch: "",
    }));
    setCustomers([]);
  }

  function clearCustomer() {
    setForm((prev) => ({ ...prev, customerId: "", customerLabel: "", customerSearch: "" }));
  }

  function resetForm() {
    setForm(EMPTY);
    setError(null);
  }

  /* ---------- Validação ---------- */
  function validate(withReturn: boolean): string | null {
    if (!form.customerId && form.tipoInteracao !== "prospeccao") {
      return "Selecione o cliente do atendimento.";
    }
    if (form.tipoInteracao === "prospeccao" && !form.prospectId && !form.prospectName.trim()) {
      return "Selecione uma prospecção existente ou informe o nome do prospect.";
    }
    if (!form.vendedorId) return "Informe o vendedor responsável.";
    if (!form.tipoVendedor) return "Informe o tipo de vendedor.";
    if (!form.canal) return "Informe o canal do atendimento.";
    if (!form.data) return "Informe a data do atendimento.";
    if (!form.hora) return "Informe a hora do atendimento.";
    if (!form.assunto.trim()) return "Informe o assunto do atendimento.";
    if (!form.resultado) return "Informe o resultado do contato.";
    if (form.canal === "presencial" && !form.visitLocation) {
      return "Informe o local do atendimento presencial.";
    }
    if (withReturn) {
      if (!form.retornoData) return "Informe a data do próximo contato.";
      if (!form.retornoHora) return "Informe a hora do próximo contato.";
    }
    return null;
  }

  /* ---------- Gravação ---------- */
  function buildNextContact() {
    return {
      scheduled_at: zonedToUtc(form.retornoData, form.retornoHora, timeZone),
      channel: form.retornoCanal,
      objective: form.retornoObjetivo.trim() || "Retorno comercial",
      notes: form.retornoObservacoes.trim() || null,
      visit_location: form.retornoCanal === "presencial" ? form.visitLocation || null : null,
    };
  }

  async function save(withReturn: boolean) {
    if (submittingRef.current) return;
    /* O botão “Salvar e agendar retorno” força o retorno; o botão “Salvar
       atendimento” respeita a escolha da seção E (Sim/Não). */
    const wantsReturn = withReturn || form.agendarRetorno === "sim";
    const message = validate(wantsReturn);
    if (message) {
      setError(message);
      toast.error(message);
      return;
    }
    if (withReturn && form.agendarRetorno === "nao") {
      setForm((prev) => ({ ...prev, agendarRetorno: "sim" }));
    }

    submittingRef.current = true;
    setSubmitting(true);
    setError(null);
    try {
      const scheduledAt = zonedToUtc(form.data, form.hora, timeZone);
      const isProspect = form.tipoInteracao === "prospeccao";
      const prospectId = isProspect && form.prospectId && form.prospectId !== "novo" ? form.prospectId : null;

      if (!editing) {
        const result = await createAppointment(companyId, {
          record_kind: "atendimento",
          origin_interaction_id: originAppointment?.id ?? null,
          assigned_to: form.vendedorId,
          customer_id: form.customerId || null,
          prospect_id: prospectId,
          prospect_name: isProspect ? form.prospectName.trim() || null : null,
          prospect_phone: isProspect ? form.prospectPhone.trim() || null : null,
          type: form.tipoInteracao,
          channel: form.canal,
          seller_type: form.tipoVendedor,
          visit_location: form.canal === "presencial" ? form.visitLocation : null,
          subject: form.assunto.trim(),
          description: form.descricao.trim() || null,
          scheduled_at: scheduledAt,
          result: form.resultado,
          result_notes: form.observacoes.trim() || null,
          status: "concluido",
          next_contact: wantsReturn ? buildNextContact() : null,
        });
        toast.success(
          wantsReturn
            ? "Atendimento registrado e retorno agendado."
            : originAppointment
              ? "Contato registrado a partir do compromisso."
              : "Atendimento registrado.",
        );
        onSaved({
          id: result.id,
          followUpId: result.follow_up_id,
          result: form.resultado,
          notes: form.observacoes.trim() || null,
        });
        resetForm();
        onOpenChange(false);
        return;
      }

      /* ---------- Edição (nada é apagado; o histórico é preservado) ---------- */
      const id = editing.id;
      await updateAppointment(id, {
        customer_id: form.customerId || null,
        prospect_name: isProspect ? form.prospectName.trim() || null : null,
        prospect_phone: isProspect ? form.prospectPhone.trim() || null : null,
        type: form.tipoInteracao,
        channel: form.canal,
        seller_type: form.tipoVendedor,
        visit_location: form.canal === "presencial" ? form.visitLocation : null,
        subject: form.assunto.trim(),
        description: form.descricao.trim() || null,
      });

      const previousIso = editing.scheduled_at;
      const mudouHorario =
        !previousIso ||
        Number.isNaN(Date.parse(previousIso)) ||
        Date.parse(previousIso) !== Date.parse(scheduledAt);
      if (mudouHorario) {
        await rescheduleAppointment(id, scheduledAt, "Data e hora do atendimento ajustadas.");
      }

      let followUpId: string | null = existingFollowUp?.id ?? null;
      if (wantsReturn && !existingFollowUp) {
        const registered = await registerContact({
          interactionId: id,
          result: form.resultado,
          notes: form.observacoes.trim() || null,
          next: buildNextContact(),
          close: false,
        });
        followUpId = registered.follow_up_id;
      } else {
        await registerContact({
          interactionId: id,
          result: form.resultado,
          notes: form.observacoes.trim() || null,
          next: null,
          close: false,
        });

        if (wantsReturn && existingFollowUp) {
          const nextIso = buildNextContact().scheduled_at;
          const retornoMudou =
            !existingFollowUp.scheduled_at ||
            Number.isNaN(Date.parse(existingFollowUp.scheduled_at)) ||
            Date.parse(existingFollowUp.scheduled_at) !== Date.parse(nextIso);
          if (retornoMudou) {
            await rescheduleAppointment(
              existingFollowUp.id,
              nextIso,
              "Retorno reagendado durante a edição do atendimento.",
            );
          }
          await updateAppointment(existingFollowUp.id, {
            channel: form.retornoCanal,
            objective: form.retornoObjetivo.trim() || "Retorno comercial",
            description: form.retornoObservacoes.trim() || null,
            visit_location: form.retornoCanal === "presencial" ? form.visitLocation || null : null,
          });
        } else if (!wantsReturn && existingFollowUp) {
          await cancelAppointment(
            existingFollowUp.id,
            "Retorno cancelado durante a edição do atendimento.",
          );
          followUpId = null;
        }
      }

      toast.success(
        wantsReturn
          ? "Atendimento atualizado e retorno sincronizado."
          : "Atendimento atualizado.",
      );
      onSaved({
        id,
        followUpId,
        result: form.resultado,
        notes: form.observacoes.trim() || null,
      });
      resetForm();
      onOpenChange(false);
    } catch (err) {
      const message = crmLoadErrorMessage(err, "Não foi possível salvar o atendimento.");
      setError(message);
      toast.error(message);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  const disabled = submitting;
  const canEditSeller = canAssignOthers && !editing;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-2xl lg:max-w-3xl">
        <SheetHeader className="border-b border-black/[0.06] px-4 py-4 text-left">
          <SheetTitle className="text-base font-semibold">
            {editing
              ? "Editar atendimento"
              : originAppointment
                ? "Registrar contato do compromisso"
                : "Novo atendimento"}
          </SheetTitle>
          <SheetDescription className="text-xs text-muted-foreground">
            {editing
              ? "As alterações são registradas no histórico do atendimento."
              : originAppointment
                ? `Compromisso de origem: ${originAppointment.subject ?? originAppointment.customer_name ?? "—"} · o contato fica vinculado a ele.`
                : "Registre o contato comercial realizado e, se quiser, o próximo contato."}
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-3 px-4 py-4">
          {error ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          ) : null}

          {/* ---------- SEÇÃO A — IDENTIFICAÇÃO ---------- */}
          <Section
            id="crm-secao-a"
            title="A · Identificação"
            description="Cliente, vendedor responsável e tipo de interação"
            open={openSections.a}
            onToggle={() => toggleSection("a")}
          >
            <Field label="Cliente" htmlFor="crm-cliente-busca" hint="Busque por nome, razão social, telefone ou CNPJ.">
              {form.customerId ? (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2">
                  <span className="flex min-w-0 items-center gap-2">
                    <UserRound className="h-4 w-4 shrink-0 text-emerald-700" />
                    <span className="truncate text-sm font-medium text-emerald-900">{form.customerLabel}</span>
                  </span>
                  <button
                    type="button"
                    onClick={clearCustomer}
                    aria-label="Trocar cliente"
                    className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-emerald-700 transition hover:bg-emerald-100"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <>
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <Input
                      id="crm-cliente-busca"
                      value={form.customerSearch}
                      onChange={(e) => set("customerSearch", e.target.value)}
                      placeholder="Nome, razão social, telefone ou CNPJ"
                      className="pl-9"
                      autoComplete="off"
                    />
                  </div>
                  {searching ? (
                    <p className="flex items-center gap-2 text-[11px] text-slate-400">
                      <Loader2 className="h-3 w-3 animate-spin" /> Buscando clientes...
                    </p>
                  ) : null}
                  {debouncedSearch.trim() && !searching && customers.length ? (
                    <ul className="max-h-56 overflow-y-auto rounded-lg border border-black/[0.06]">
                      {customers.map((option) => (
                        <li key={option.id}>
                          <button
                            type="button"
                            onClick={() => chooseCustomer(option)}
                            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm transition hover:bg-black/[0.03]"
                          >
                            <span className="min-w-0">
                              <span className="block truncate font-medium">{option.name}</span>
                              <span className="block truncate text-[11px] text-slate-500">
                                {[option.trade_name, option.document, option.phone, option.city]
                                  .filter(Boolean)
                                  .join(" · ") || "—"}
                              </span>
                            </span>
                            <Check className="h-4 w-4 shrink-0 text-emerald-700" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {debouncedSearch.trim() && !searching && !customers.length ? (
                    <p className="text-[11px] text-slate-400">
                      Nenhum cliente encontrado. O atendimento pode ser registrado sem cliente vinculado.
                    </p>
                  ) : null}
                </>
              )}
            </Field>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Tipo de interação" htmlFor="crm-tipo-interacao">
                <Select
                  value={form.tipoInteracao}
                  onValueChange={(value) => set("tipoInteracao", value as "atendimento" | "prospeccao")}
                >
                  <SelectTrigger id="crm-tipo-interacao">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="atendimento">Atendimento a cliente</SelectItem>
                    <SelectItem value="prospeccao">Prospecção</SelectItem>
                  </SelectContent>
                </Select>
              </Field>

              <Field
                label="Vendedor responsável"
                htmlFor="crm-vendedor"
                hint={
                  canAssignOthers
                    ? "Gestor: pode atribuir a qualquer vendedor da empresa."
                    : "O responsável é preenchido com o usuário autenticado."
                }
              >
                <Select
                  value={form.vendedorId}
                  onValueChange={(value) => {
                    set("vendedorId", value);
                    const chosen = sellers.find((s) => s.user_id === value);
                    if (chosen?.seller_type) set("tipoVendedor", chosen.seller_type);
                  }}
                  disabled={!canEditSeller}
                >
                  <SelectTrigger id="crm-vendedor">
                    <SelectValue placeholder="Selecione o vendedor" />
                  </SelectTrigger>
                  <SelectContent>
                    {sellers.map((s) => (
                      <SelectItem key={s.user_id} value={s.user_id}>
                        {s.name}
                        {s.seller_type ? ` · ${SELLER_TYPE_LABEL[s.seller_type]}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Tipo de vendedor" htmlFor="crm-tipo-vendedor">
                <Select
                  value={form.tipoVendedor}
                  onValueChange={(value) => set("tipoVendedor", value as "interno" | "externo")}
                >
                  <SelectTrigger id="crm-tipo-vendedor">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="interno">{SELLER_TYPE_LABEL.interno}</SelectItem>
                    <SelectItem value="externo">{SELLER_TYPE_LABEL.externo}</SelectItem>
                  </SelectContent>
                </Select>
              </Field>

              {form.tipoInteracao === "prospeccao" ? (
                <Field label="Prospecção" htmlFor="crm-prospect">
                  <Select
                    value={form.prospectId || "novo"}
                    onValueChange={(value) => {
                      set("prospectId", value);
                      const found = prospects.find((p) => p.id === value);
                      if (found) {
                        set("prospectName", found.company_name);
                        set("prospectPhone", found.phone ?? "");
                      }
                    }}
                    disabled={!!editing}
                  >
                    <SelectTrigger id="crm-prospect">
                      <SelectValue placeholder="Selecione a prospecção" />
                    </SelectTrigger>
                    <SelectContent>
                      {prospects.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.company_name}
                          {p.contact_name ? ` · ${p.contact_name}` : ""}
                        </SelectItem>
                      ))}
                      <SelectItem value="novo">Informar novo contato</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
              ) : null}
            </div>

            {form.tipoInteracao === "prospeccao" && !form.prospectId ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Nome do prospect" htmlFor="crm-prospect-nome">
                  <Input
                    id="crm-prospect-nome"
                    value={form.prospectName}
                    onChange={(e) => set("prospectName", e.target.value)}
                    placeholder="Empresa ou contato prospect"
                  />
                </Field>
                <Field label="Telefone do prospect" htmlFor="crm-prospect-telefone">
                  <Input
                    id="crm-prospect-telefone"
                    value={form.prospectPhone}
                    onChange={(e) => set("prospectPhone", e.target.value)}
                    placeholder="(00) 00000-0000"
                    inputMode="tel"
                  />
                </Field>
              </div>
            ) : null}
          </Section>

          {/* ---------- SEÇÃO B — CANAL ---------- */}
          <Section
            id="crm-secao-b"
            title="B · Canal"
            description="Como o contato foi realizado"
            open={openSections.b}
            onToggle={() => toggleSection("b")}
          >
            <Field
              label="Canal de atendimento"
              htmlFor="crm-canal"
              hint="O canal é independente do tipo de vendedor."
            >
              <Select value={form.canal} onValueChange={(value) => set("canal", value)}>
                <SelectTrigger id="crm-canal">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CHANNEL_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            {form.canal === "presencial" ? (
              <Field label="Local do atendimento" htmlFor="crm-local">
                <div className="grid gap-2 sm:grid-cols-2">
                  {(["empresa", "cliente"] as const).map((value) => {
                    const active = form.visitLocation === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => set("visitLocation", value)}
                        className={cn(
                          "rounded-lg border px-3 py-2 text-left text-xs font-medium transition",
                          active
                            ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                            : "border-black/[0.08] bg-white text-slate-600 hover:bg-black/[0.02]",
                        )}
                      >
                        {VISIT_LOCATION_LABEL[value]}
                      </button>
                    );
                  })}
                </div>
              </Field>
            ) : null}
          </Section>

          {/* ---------- SEÇÃO C — INFORMAÇÕES ---------- */}
          <Section
            id="crm-secao-c"
            title="C · Informações"
            description="Data, hora, assunto e descrição do contato"
            open={openSections.c}
            onToggle={() => toggleSection("c")}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Data" htmlFor="crm-data">
                <Input
                  id="crm-data"
                  type="date"
                  value={form.data}
                  onChange={(e) => set("data", e.target.value)}
                />
              </Field>
              <Field label="Hora" htmlFor="crm-hora">
                <Input
                  id="crm-hora"
                  type="time"
                  value={form.hora}
                  onChange={(e) => set("hora", e.target.value)}
                />
              </Field>
            </div>

            <Field label="Assunto" htmlFor="crm-assunto">
              <Input
                id="crm-assunto"
                list="crm-assuntos"
                value={form.assunto}
                onChange={(e) => set("assunto", e.target.value)}
                placeholder="Ex.: Cotação de produtos"
              />
              <datalist id="crm-assuntos">
                {ATENDIMENTO_SUBJECTS.map((subject) => (
                  <option key={subject} value={subject} />
                ))}
              </datalist>
              <div className="flex flex-wrap gap-1 pt-1">
                {ATENDIMENTO_SUBJECTS.slice(0, 6).map((subject) => (
                  <button
                    key={subject}
                    type="button"
                    onClick={() => set("assunto", subject)}
                    className="rounded-full border border-black/[0.08] px-2 py-0.5 text-[10px] text-slate-600 transition hover:border-emerald-600 hover:text-emerald-700"
                  >
                    {subject}
                  </button>
                ))}
              </div>
            </Field>

            <Field label="Descrição" htmlFor="crm-descricao">
              <Textarea
                id="crm-descricao"
                value={form.descricao}
                onChange={(e) => set("descricao", e.target.value)}
                rows={3}
                placeholder="Detalhes do que foi tratado no contato"
              />
            </Field>
          </Section>

          {/* ---------- SEÇÃO D — RESULTADO ---------- */}
          <Section
            id="crm-secao-d"
            title="D · Resultado do contato"
            description="Desfecho registrado e observações"
            open={openSections.d}
            onToggle={() => toggleSection("d")}
          >
            <Field label="Resultado" htmlFor="crm-resultado">
              <Select value={form.resultado} onValueChange={(value) => set("resultado", value)}>
                <SelectTrigger id="crm-resultado">
                  <SelectValue placeholder="Selecione o resultado" />
                </SelectTrigger>
                <SelectContent>
                  {resultOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field label="Observações" htmlFor="crm-observacoes">
              <Textarea
                id="crm-observacoes"
                value={form.observacoes}
                onChange={(e) => set("observacoes", e.target.value)}
                rows={2}
                placeholder="Complementos sobre o resultado do contato"
              />
            </Field>
          </Section>

          {/* ---------- SEÇÃO E — PRÓXIMO CONTATO ---------- */}
          {originAppointment ? null : (
          <Section
            id="crm-secao-e"
            title="E · Próximo contato (follow-up)"
            description="Agendar o retorno gerado a partir deste atendimento"
            open={openSections.e}
            onToggle={() => toggleSection("e")}
          >
            <Field label="Deseja agendar um novo contato?">
              <div className="grid gap-2 sm:grid-cols-2">
                {(["sim", "nao"] as const).map((value) => {
                  const active = form.agendarRetorno === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        set("agendarRetorno", value);
                        if (value === "sim" && !form.retornoData) {
                          set("retornoData", form.data);
                          set("retornoHora", form.hora);
                        }
                      }}
                      className={cn(
                        "rounded-lg border px-3 py-2 text-left text-xs font-medium transition",
                        active
                          ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                          : "border-black/[0.08] bg-white text-slate-600 hover:bg-black/[0.02]",
                      )}
                    >
                      {value === "sim" ? "Sim" : "Não"}
                    </button>
                  );
                })}
              </div>
            </Field>

            {form.agendarRetorno === "sim" ? (
              <div className="space-y-3 rounded-lg bg-black/[0.02] p-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Data do retorno" htmlFor="crm-retorno-data">
                    <Input
                      id="crm-retorno-data"
                      type="date"
                      value={form.retornoData}
                      onChange={(e) => set("retornoData", e.target.value)}
                    />
                  </Field>
                  <Field label="Hora do retorno" htmlFor="crm-retorno-hora">
                    <Input
                      id="crm-retorno-hora"
                      type="time"
                      value={form.retornoHora}
                      onChange={(e) => set("retornoHora", e.target.value)}
                    />
                  </Field>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Canal previsto" htmlFor="crm-retorno-canal">
                    <Select value={form.retornoCanal} onValueChange={(value) => set("retornoCanal", value)}>
                      <SelectTrigger id="crm-retorno-canal">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {CHANNEL_OPTIONS.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label="Objetivo do retorno" htmlFor="crm-retorno-objetivo">
                    <Input
                      id="crm-retorno-objetivo"
                      value={form.retornoObjetivo}
                      onChange={(e) => set("retornoObjetivo", e.target.value)}
                      placeholder="Ex.: enviar cotação"
                    />
                  </Field>
                </div>

                <Field label="Observações do retorno" htmlFor="crm-retorno-observacoes">
                  <Textarea
                    id="crm-retorno-observacoes"
                    value={form.retornoObservacoes}
                    onChange={(e) => set("retornoObservacoes", e.target.value)}
                    rows={2}
                  />
                </Field>
              </div>
            ) : null}

            {editing && existingFollowUp ? (
              <p className="text-[11px] text-slate-500">
                Este atendimento já possui um retorno agendado. Editar atualiza o mesmo compromisso — nenhum
                duplicado é criado. Marque “Não” para cancelar o retorno (o atendimento é preservado).
              </p>
            ) : null}
          </Section>
          )}

          {seller ? (
            <p className="flex items-center gap-2 text-[11px] text-slate-500">
              <Badge variant="outline" className="text-[10px]">
                {SELLER_TYPE_LABEL[seller.seller_type ?? "interno"]}
              </Badge>
              Responsável: {seller.name}
            </p>
          ) : null}
        </div>

        <SheetFooter className="sticky bottom-0 flex-col gap-2 border-t border-black/[0.06] bg-white px-4 py-3 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              resetForm();
              onOpenChange(false);
            }}
            disabled={disabled}
            className="w-full sm:w-auto"
          >
            Cancelar
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => void save(false)}
            disabled={disabled}
            className="w-full sm:w-auto"
          >
            {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            {originAppointment ? "Registrar contato" : "Salvar atendimento"}
          </Button>
          {originAppointment ? null : (
          <Button
            type="button"
            onClick={() => void save(true)}
            disabled={disabled}
            className="w-full sm:w-auto"
          >
            {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Salvar e agendar retorno
          </Button>
          )}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
