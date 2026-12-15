import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Plus, Upload, Loader2, Users, Trash2, Search, Pencil, ArrowLeft, History } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { PERMISSIONS, usePermission } from "@/hooks/use-permission";
import { CustomerHistoryDialog } from "@/components/crm/customer-history-dialog";
import { fetchCompany, fetchSellers, type Seller } from "@/lib/crm-commercial";
import {
  consumeOpenNewCustomerRequest,
  setCustomerFormOpen,
  subscribeOpenNewCustomer,
} from "@/lib/customer-form-bridge";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";

export const Route = createFileRoute("/app/$slug/customers")({
  head: () => ({ meta: [
    { title: "Clientes — Uvendedor" },
    { name: "description", content: "Gerencie seus clientes e acompanhe atendimentos, contatos e visitas no CRM Uvendedor." },
    { property: "og:title", content: "Clientes — Uvendedor" },
    { property: "og:description", content: "Gestão de clientes e atendimentos no CRM Uvendedor." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: CustomersPage,
});

type Customer = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  document: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  neighborhood: string | null;
  seller_name: string | null;
  notes: string | null;
  customer_type: string;
  trade_name: string | null;
  state_registration: string | null;
  zip_code: string | null;
  address_number: string | null;
  address_complement: string | null;
  contact_person: string | null;
  birth_date: string | null;
  status: string;
  price_list_id: string | null;
  created_at: string;
  updated_at: string;
};

type FormState = {
  customer_type: string;
  name: string;
  trade_name: string;
  email: string;
  phone: string;
  document: string;
  state_registration: string;
  contact_person: string;
  birth_date: string;
  zip_code: string;
  address: string;
  address_number: string;
  address_complement: string;
  neighborhood: string;
  city: string;
  state: string;
  seller_name: string;
  status: string;
  notes: string;
  price_list_id: string;
};

const EMPTY: FormState = {
  customer_type: "PF",
  name: "",
  trade_name: "",
  email: "",
  phone: "",
  document: "",
  state_registration: "",
  contact_person: "",
  birth_date: "",
  zip_code: "",
  address: "",
  address_number: "",
  address_complement: "",
  neighborhood: "",
  city: "",
  state: "",
  seller_name: "",
  status: "active",
  notes: "",
  price_list_id: "",
};

const SELECT_COLS =
  "id, name, email, phone, document, address, city, state, neighborhood, seller_name, notes, customer_type, trade_name, state_registration, zip_code, address_number, address_complement, contact_person, birth_date, status, price_list_id, created_at, updated_at";

type CustomerContact = {
  id: string;
  customer_id: string;
  name: string;
  role: string | null;
  birth_date: string | null;
  whatsapp: string | null;
};
type ContactForm = { name: string; role: string; birth_date: string; whatsapp: string };
const EMPTY_CONTACT: ContactForm = { name: "", role: "", birth_date: "", whatsapp: "" };

function CustomersPage() {
  const { slug } = useParams({ from: "/app/$slug/customers" });
  const { currentCompanyId, isOwner, user } = useAuth();
  const { allowed: canManageCrm } = usePermission(PERMISSIONS.MANAGE_CRM);
  const [timeZone, setTimeZone] = useState("America/Fortaleza");
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [historyCustomer, setHistoryCustomer] = useState<{ id: string; name: string } | null>(null);
  const [contacts, setContacts] = useState<CustomerContact[]>([]);
  const [contactForm, setContactForm] = useState<ContactForm>(EMPTY_CONTACT);
  const [contactEditingId, setContactEditingId] = useState<string | null>(null);
  const [savingContact, setSavingContact] = useState(false);
  const [priceLists, setPriceLists] = useState<{ id: string; name: string; is_default: boolean }[]>([]);
  useEffect(() => {
    if (!currentCompanyId) return;
    if (isOwner) supabase
      .from("price_lists")
      .select("id, name, is_default")
      .eq("company_id", currentCompanyId)
      .order("is_default", { ascending: false })
      .order("name")
      .then(({ data, error }) => {
        if (error) {
          console.error("[customers] falha ao carregar as listas de preços:", error.message);
          return;
        }
        if (data) setPriceLists(data as any);
      });
    /* Fuso e vendedores alimentam o histórico comercial do cliente (ETAPA 5 — §9). */
    void fetchCompany(currentCompanyId).then((company) => setTimeZone(company.timezone));
    void fetchSellers(currentCompanyId).then((rows) => setSellers(rows));
  }, [currentCompanyId, isOwner]);
  const [items, setItems] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(false);
  const [openForm, setOpenForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [viewing, setViewing] = useState<Customer | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [importing, setImporting] = useState(false);
  const [search, setSearch] = useState("");
  const [searched, setSearched] = useState(false);
  const [pendingImport, setPendingImport] = useState<null | {
    rows: Array<Record<string, unknown>>;
    fileName: string;
  }>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // Sequência das buscas: evita que respostas obsoletas sobrescrevam a lista.
  const searchSeqRef = useRef(0);

  const debounced = useDebounced(search, 350);

  function dedupKey(r: { document: string | null; name: string; phone: string | null }) {
    const doc = (r.document ?? "").replace(/\D/g, "");
    if (doc) return `d:${doc}`;
    const ph = (r.phone ?? "").replace(/\D/g, "");
    return `n:${r.name.trim().toLowerCase()}|${ph}`;
  }

  async function runSearch(term: string) {
    if (!currentCompanyId) return;
    const q = term.trim();
    if (!q) {
      setItems([]);
      setSearched(false);
      return;
    }
    setLoading(true);
    setSearched(true);
    searchSeqRef.current += 1;
    const seq = searchSeqRef.current;
    const like = `%${q.replace(/[%_]/g, (m) => `\\${m}`)}%`;
    const fields = ["name", "trade_name", "email", "phone", "document", "address", "neighborhood", "city", "state", "seller_name", "contact_person", "notes"];
    const orExpr = fields.map((f) => `${f}.ilike.${like}`).join(",");
    const { data, error } = await supabase
      .from("customers")
      .select(SELECT_COLS)
      .eq("company_id", currentCompanyId)
      .or(orExpr)
      .order("name")
      .range(0, 199);
    // Respostas de buscas anteriores podem chegar depois: ignoramos as
    // obsoletas para não sobrescrever os resultados do termo atual.
    if (seq !== searchSeqRef.current) return;
    if (error) toast.error(error.message);
    else setItems((data ?? []) as Customer[]);
    setLoading(false);
  }

  useEffect(() => {
    void runSearch(debounced);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced, currentCompanyId]);

  function openCreate() {
    setEditingId(null);
    setForm(EMPTY);
    setContacts([]);
    setContactForm(EMPTY_CONTACT);
    setContactEditingId(null);
    setOpenForm(true);
  }

  // Atalho "Criar cliente" do cabeçalho: pede a abertura do formulário. Pode chegar
  // antes da página montar (usuário veio de outra tela) ou com a página já aberta.
  useEffect(() => {
    if (consumeOpenNewCustomerRequest()) openCreate();
    return subscribeOpenNewCustomer(() => {
      consumeOpenNewCustomerRequest();
      openCreate();
    });
  }, []);

  // Mantém o indicador verde do botão "Criar" do cabeçalho enquanto o formulário está aberto.
  useEffect(() => {
    setCustomerFormOpen(openForm);
    return () => setCustomerFormOpen(false);
  }, [openForm]);

  function closeForm() {
    setOpenForm(false);
    setEditingId(null);
    setForm(EMPTY);
  }

  async function loadContacts(customerId: string) {
    const { data, error } = await supabase
      .from("customer_contacts")
      .select("id, customer_id, name, role, birth_date, whatsapp")
      .eq("customer_id", customerId)
      .order("name");
    if (error) { toast.error(error.message); return; }
    setContacts((data ?? []) as CustomerContact[]);
  }

  async function saveContact() {
    if (!currentCompanyId || !editingId) return;
    if (!contactForm.name.trim()) return toast.error("Nome do atendente é obrigatório");
    setSavingContact(true);
    const payload = {
      company_id: currentCompanyId,
      customer_id: editingId,
      name: contactForm.name.trim(),
      role: contactForm.role.trim() || null,
      birth_date: contactForm.birth_date || null,
      whatsapp: contactForm.whatsapp.trim() || null,
    };
    const { error } = contactEditingId
      ? await supabase.from("customer_contacts").update(payload).eq("id", contactEditingId)
      : await supabase.from("customer_contacts").insert(payload);
    setSavingContact(false);
    if (error) return toast.error(error.message);
    setContactForm(EMPTY_CONTACT);
    setContactEditingId(null);
    await loadContacts(editingId);
  }

  async function removeContact(id: string) {
    if (!isOwner) return toast.error("Somente o gestor pode excluir atendentes");
    if (!confirm("Excluir este atendente?")) return;
    const { error } = await supabase.from("customer_contacts").delete().eq("id", id);
    if (error) return toast.error(error.message);
    if (editingId) await loadContacts(editingId);
  }

  function openEdit(c: Customer) {
    setEditingId(c.id);
    setViewing(null);
    setContactForm(EMPTY_CONTACT);
    setContactEditingId(null);
    void loadContacts(c.id);
    setForm({
      customer_type: c.customer_type || "PF",
      name: c.name,
      trade_name: c.trade_name ?? "",
      email: c.email ?? "",
      phone: c.phone ?? "",
      document: c.document ?? "",
      state_registration: c.state_registration ?? "",
      contact_person: c.contact_person ?? "",
      birth_date: c.birth_date ?? "",
      zip_code: c.zip_code ?? "",
      address: c.address ?? "",
      address_number: c.address_number ?? "",
      address_complement: c.address_complement ?? "",
      neighborhood: c.neighborhood ?? "",
      city: c.city ?? "",
      state: c.state ?? "",
      seller_name: c.seller_name ?? "",
      status: c.status || "active",
      notes: c.notes ?? "",
      price_list_id: c.price_list_id ?? "",
    });
    setOpenForm(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!currentCompanyId) return;
    if (!form.name.trim()) return toast.error("Nome é obrigatório");
    setSaving(true);
    const payload = {
      company_id: currentCompanyId,
      customer_type: form.customer_type,
      name: form.name.trim(),
      trade_name: form.trade_name.trim() || null,
      email: form.email.trim() || null,
      phone: form.phone.trim() || null,
      document: form.document.trim() || null,
      state_registration: form.state_registration.trim() || null,
      contact_person: form.contact_person.trim() || null,
      birth_date: form.birth_date || null,
      zip_code: form.zip_code.trim() || null,
      address: form.address.trim() || null,
      address_number: form.address_number.trim() || null,
      address_complement: form.address_complement.trim() || null,
      neighborhood: form.neighborhood.trim() || null,
      city: form.city.trim() || null,
      state: form.state.trim() || null,
      seller_name: form.seller_name.trim() || null,
      status: form.status,
      notes: form.notes.trim() || null,
      ...(isOwner ? { price_list_id: form.price_list_id || null } : {}),
    };
    const { error } = editingId
      ? await supabase.from("customers").update(payload).eq("id", editingId)
      : await supabase.from("customers").insert(payload);
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(editingId ? "Cliente atualizado" : "Cliente cadastrado");
    closeForm();
    void runSearch(search);
  }

  async function downloadTemplate() {
    // A biblioteca de planilhas é grande e só é carregada quando necessária.
    const XLSX = await import("xlsx");
    const ws = XLSX.utils.aoa_to_sheet([
      ["customer_type", "name", "trade_name", "email", "phone", "document", "state_registration", "contact_person", "zip_code", "address", "address_number", "address_complement", "neighborhood", "city", "state", "seller_name", "notes"],
      ["PJ", "Empresa Exemplo LTDA", "Exemplo", "contato@exemplo.com", "(11) 99999-9999", "00.000.000/0001-00", "ISENTO", "João Silva", "01000-000", "Av. Paulista", "1000", "Sala 10", "Bela Vista", "São Paulo", "SP", "Maria Vendedora", ""],
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Clientes");
    XLSX.writeFile(wb, "modelo-clientes.xlsx");
  }

  async function handleImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !currentCompanyId) return;
    try {
      const buf = await file.arrayBuffer();
      const XLSX = await import("xlsx");
      const wb = XLSX.read(buf);
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: "", raw: false });
      const norm = (s: string) =>
        s.toString().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
      const ALIASES: Record<string, string[]> = {
        customer_type: ["customertype", "tipo", "tipocliente", "pfpj"],
        name: ["name", "nome", "cliente", "razaosocial", "razao"],
        trade_name: ["tradename", "nomefantasia", "fantasia"],
        email: ["email", "emailcliente", "mail"],
        phone: ["phone", "telefone", "fone", "celular", "whatsapp", "tel", "contato"],
        document: ["document", "documento", "cpf", "cnpj", "cpfcnpj", "cnpjcpf"],
        state_registration: ["stateregistration", "inscricaoestadual", "ie", "rg"],
        contact_person: ["contactperson", "pessoacontato", "responsavelcontato"],
        zip_code: ["zipcode", "cep"],
        address: ["address", "endereco", "logradouro", "rua"],
        address_number: ["addressnumber", "numero", "num"],
        address_complement: ["addresscomplement", "complemento", "compl"],
        neighborhood: ["neighborhood", "bairro", "distrito"],
        city: ["city", "cidade", "municipio"],
        state: ["state", "estado", "uf"],
        seller_name: ["sellername", "vendedor", "responsavel", "seller", "representante"],
        notes: ["notes", "observacoes", "obs", "observacao", "comentarios"],
      };
      const parsed = rows
        .map((r) => {
          const map: Record<string, string> = {};
          for (const k of Object.keys(r)) map[norm(k)] = String(r[k] ?? "").trim();
          const pick = (field: string) => {
            for (const a of ALIASES[field]) if (map[a]) return map[a];
            return "";
          };
          const name = pick("name");
          if (!name) return null;
          const ct = pick("customer_type").toUpperCase();
          return {
            company_id: currentCompanyId,
            customer_type: ct === "PJ" ? "PJ" : "PF",
            name,
            trade_name: pick("trade_name") || null,
            email: pick("email") || null,
            phone: pick("phone") || null,
            document: pick("document") || null,
            state_registration: pick("state_registration") || null,
            contact_person: pick("contact_person") || null,
            zip_code: pick("zip_code") || null,
            address: pick("address") || null,
            address_number: pick("address_number") || null,
            address_complement: pick("address_complement") || null,
            neighborhood: pick("neighborhood") || null,
            city: pick("city") || null,
            state: pick("state") || null,
            seller_name: pick("seller_name") || null,
            notes: pick("notes") || null,
            status: "active",
          };
        })
        .filter(Boolean) as Array<Record<string, unknown>>;
      if (!parsed.length) {
        const cols = Object.keys(rows[0] ?? {}).join(", ") || "nenhuma";
        toast.error(`Nenhuma linha válida. Inclua uma coluna de nome. Colunas detectadas: ${cols}`);
        return;
      }
      const seen = new Map<string, Record<string, unknown>>();
      for (const r of parsed) seen.set(dedupKey(r as { document: string | null; name: string; phone: string | null }), r);
      const unique = Array.from(seen.values());
      setPendingImport({ rows: unique, fileName: file.name });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao ler arquivo");
    }
  }

  async function executeImport(mode: "replace" | "merge") {
    if (!pendingImport || !currentCompanyId) return;
    const { rows } = pendingImport;
    setPendingImport(null);
    setImporting(true);
    try {
      if (mode === "replace") {
        const { error: delErr } = await supabase.from("customers").delete().eq("company_id", currentCompanyId);
        if (delErr) throw delErr;
      } else {
        const docs = rows.map((r) => String(r.document ?? "").replace(/\D/g, "")).filter(Boolean);
        const existing = new Set<string>();
        const CHUNK_Q = 200;
        for (let i = 0; i < docs.length; i += CHUNK_Q) {
          const slice = docs.slice(i, i + CHUNK_Q);
          const { data, error } = await supabase
            .from("customers")
            .select("name, phone, document")
            .eq("company_id", currentCompanyId)
            .in("document", slice);
          if (error) throw error;
          for (const e of data ?? []) existing.add(dedupKey(e as { document: string | null; name: string; phone: string | null }));
        }
        const noDoc = rows.filter((r) => !String(r.document ?? "").replace(/\D/g, "")).map((r) => String(r.name));
        for (let i = 0; i < noDoc.length; i += CHUNK_Q) {
          const slice = noDoc.slice(i, i + CHUNK_Q);
          const { data, error } = await supabase
            .from("customers")
            .select("name, phone, document")
            .eq("company_id", currentCompanyId)
            .in("name", slice);
          if (error) throw error;
          for (const e of data ?? []) existing.add(dedupKey(e as { document: string | null; name: string; phone: string | null }));
        }
        const filtered = rows.filter((r) => !existing.has(dedupKey(r as { document: string | null; name: string; phone: string | null })));
        if (!filtered.length) {
          toast.message("Nada a importar — todos os registros já existem.");
          setImporting(false);
          return;
        }
        rows.length = 0;
        rows.push(...filtered);
      }

      const CHUNK = 500;
      let inserted = 0;
      for (let i = 0; i < rows.length; i += CHUNK) {
        const slice = rows.slice(i, i + CHUNK);
        const { error } = await supabase.from("customers").insert(slice as never);
        if (error) throw error;
        inserted += slice.length;
        toast.message(`Importando... ${inserted}/${rows.length}`);
      }
      toast.success(`${inserted} cliente(s) importado(s)`);
      void runSearch(search);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao importar");
    } finally {
      setImporting(false);
    }
  }

  async function remove(id: string) {
    if (!isOwner) return toast.error("Somente o gestor pode excluir clientes");
    if (!confirm("Excluir este cliente?")) return;
    const { error } = await supabase.from("customers").delete().eq("id", id);
    if (error) return toast.error(error.message);
    setItems((p) => p.filter((c) => c.id !== id));
    if (viewing?.id === id) setViewing(null);
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <div className="mb-5 flex items-center gap-3 lg:hidden">
        <Link
          to="/app/$slug/orders"
          params={{ slug }}
          aria-label="Voltar"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#0a84ff] text-white shadow-lg shadow-[#0a84ff]/30 transition active:scale-95 active:bg-[#0070e0]"
        >
          <ArrowLeft className="h-6 w-6" strokeWidth={2.5} />
        </Link>
        <h1 className="text-2xl font-bold tracking-tight">Clientes</h1>
      </div>
      <Link
        to="/app/$slug/orders"
        params={{ slug }}
        aria-label="Voltar para Vendas"
        className="mb-3 hidden items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground lg:inline-flex"
      >
        <ArrowLeft className="h-4 w-4" /> Vendas
      </Link>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="hidden items-center gap-3 lg:flex">
          <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
            <Users className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-semibold">Clientes</h1>
            <p className="text-sm text-muted-foreground">Gerencie sua base de clientes.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={importing}>
            {importing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
            Importar Excel
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={handleImport}
          />
          <Button size="sm" onClick={openCreate}>
            <Plus className="mr-2 h-4 w-4" /> Novo cliente
          </Button>
        </div>
      </div>

      <div className="mb-4 relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por nome, fantasia, CNPJ/CPF, telefone, vendedor, contato, bairro, cidade, endereço..."
          className="pl-9"
        />
      </div>

      <div className="rounded-xl border bg-card">
        {loading ? (
          <div className="p-8 text-center text-sm text-muted-foreground">Buscando...</div>
        ) : !searched ? (
          <div className="p-8 text-center text-sm text-muted-foreground">
            Digite no campo acima para buscar clientes.
          </div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground">
            Nenhum cliente encontrado para "{search}".
          </div>
        ) : (
          <ul className="divide-y">
            {items.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 p-3">
                <button
                  type="button"
                  onClick={() => setViewing(c)}
                  className="min-w-0 flex-1 text-left hover:opacity-80"
                >
                  <div className="flex items-center gap-2">
                    <p className="truncate font-medium">{c.name}</p>
                    <Badge variant="outline" className="text-[10px]">{c.customer_type}</Badge>
                    {c.status === "inactive" && <Badge variant="secondary" className="text-[10px]">Inativo</Badge>}
                  </div>
                  <p className="truncate text-xs text-muted-foreground">
                    {[c.document, c.phone, c.email, [c.neighborhood, c.city, c.state].filter(Boolean).join(" - "), c.seller_name && `Vend.: ${c.seller_name}`]
                      .filter(Boolean).join(" · ") || "—"}
                  </p>
                </button>
                <Button size="icon" variant="ghost" onClick={() => openEdit(c)} title="Editar">
                  <Pencil className="h-4 w-4" />
                </Button>
                {isOwner && (
                  <Button size="icon" variant="ghost" onClick={() => remove(c.id)} title="Excluir">
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Detalhes */}
      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {viewing?.name}
              {viewing && <Badge variant="outline">{viewing.customer_type}</Badge>}
              {viewing?.status === "inactive" && <Badge variant="secondary">Inativo</Badge>}
            </DialogTitle>
            {viewing?.trade_name && <DialogDescription>{viewing.trade_name}</DialogDescription>}
          </DialogHeader>
          {viewing && (
            <div className="grid gap-2 text-sm">
              <Field label={viewing.customer_type === "PJ" ? "CNPJ" : "CPF"} value={viewing.document} />
              {viewing.customer_type === "PJ" && <Field label="Inscrição Estadual" value={viewing.state_registration} />}
              <Field label="E-mail" value={viewing.email} />
              <Field label="Telefone" value={viewing.phone} />
              <Field label="Pessoa de contato" value={viewing.contact_person} />
              {viewing.birth_date && <Field label={viewing.customer_type === "PJ" ? "Data de abertura" : "Data de nascimento"} value={new Date(viewing.birth_date).toLocaleDateString("pt-BR")} />}
              <Field label="CEP" value={viewing.zip_code} />
              <Field
                label="Endereço"
                value={[viewing.address, viewing.address_number, viewing.address_complement].filter(Boolean).join(", ") || null}
              />
              <Field label="Bairro" value={viewing.neighborhood} />
              <Field label="Cidade / UF" value={[viewing.city, viewing.state].filter(Boolean).join(" - ") || null} />
              <Field label="Vendedor" value={viewing.seller_name} />
              <Field label="Observações" value={viewing.notes} />
              <p className="text-xs text-muted-foreground pt-2">
                Cadastrado em {new Date(viewing.created_at).toLocaleDateString("pt-BR")} ·
                Atualizado em {new Date(viewing.updated_at).toLocaleDateString("pt-BR")}
              </p>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setViewing(null)}>Fechar</Button>
            {viewing && (
              <Button
                variant="outline"
                onClick={() => setHistoryCustomer({ id: viewing.id, name: viewing.name })}
              >
                <History className="mr-2 h-4 w-4" /> Histórico comercial
              </Button>
            )}
            {viewing && <Button onClick={() => openEdit(viewing)}><Pencil className="mr-2 h-4 w-4" /> Editar</Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Histórico individual do cliente (ETAPA 5 — §9) */}
      <CustomerHistoryDialog
        open={!!historyCustomer}
        onOpenChange={(open) => {
          if (!open) setHistoryCustomer(null);
        }}
        companyId={currentCompanyId ?? ""}
        customerId={historyCustomer?.id ?? null}
        customerName={historyCustomer?.name ?? null}
        timeZone={timeZone}
        sellers={sellers}
        currentUserId={user?.id ?? null}
        canViewAllSellers={canManageCrm || isOwner}
      />

      {/* Formulário (criar/editar) */}
      <Dialog open={openForm} onOpenChange={(o) => { setOpenForm(o); if (!o) closeForm(); }}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingId ? "Editar cliente" : "Novo cliente"}</DialogTitle>
            <DialogDescription>
              {editingId ? "Atualize as informações do cliente." : "Cadastro completo de cliente."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={save} className="grid gap-3">
            <div className="grid gap-3 sm:grid-cols-[160px_1fr_140px]">
              <div className="grid gap-1.5">
                <Label>Tipo *</Label>
                <Select value={form.customer_type} onValueChange={(v) => setForm({ ...form, customer_type: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PF">Pessoa Física</SelectItem>
                    <SelectItem value="PJ">Pessoa Jurídica</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="name">{form.customer_type === "PJ" ? "Razão Social *" : "Nome completo *"}</Label>
                <Input id="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={120} />
              </div>
              <div className="grid gap-1.5">
                <Label>Situação</Label>
                <Select value={form.status} onValueChange={(v) => setForm({ ...form, status: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">Ativo</SelectItem>
                    <SelectItem value="inactive">Inativo</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {form.customer_type === "PJ" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="trade_name">Nome fantasia</Label>
                  <Input id="trade_name" value={form.trade_name} onChange={(e) => setForm({ ...form, trade_name: e.target.value })} maxLength={120} />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="state_registration">Inscrição Estadual</Label>
                  <Input id="state_registration" value={form.state_registration} onChange={(e) => setForm({ ...form, state_registration: e.target.value })} maxLength={30} />
                </div>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="document">{form.customer_type === "PJ" ? "CNPJ" : "CPF"}</Label>
                <Input id="document" value={form.document} onChange={(e) => setForm({ ...form, document: e.target.value })} maxLength={20} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="birth_date">{form.customer_type === "PJ" ? "Data de abertura" : "Data de nascimento"}</Label>
                <Input id="birth_date" type="date" value={form.birth_date} onChange={(e) => setForm({ ...form, birth_date: e.target.value })} />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="email">E-mail</Label>
                <Input id="email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} maxLength={150} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="phone">Telefone / WhatsApp</Label>
                <Input id="phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} maxLength={30} />
              </div>
            </div>

            {form.customer_type === "PJ" && (
              <div className="grid gap-1.5">
                <Label htmlFor="contact_person">Pessoa de contato</Label>
                <Input id="contact_person" value={form.contact_person} onChange={(e) => setForm({ ...form, contact_person: e.target.value })} maxLength={120} />
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-[140px_1fr_140px]">
              <div className="grid gap-1.5">
                <Label htmlFor="zip_code">CEP</Label>
                <Input id="zip_code" value={form.zip_code} onChange={(e) => setForm({ ...form, zip_code: e.target.value })} maxLength={10} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="address">Endereço</Label>
                <Input id="address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} maxLength={200} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="address_number">Número</Label>
                <Input id="address_number" value={form.address_number} onChange={(e) => setForm({ ...form, address_number: e.target.value })} maxLength={20} />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="address_complement">Complemento</Label>
                <Input id="address_complement" value={form.address_complement} onChange={(e) => setForm({ ...form, address_complement: e.target.value })} maxLength={80} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="neighborhood">Bairro</Label>
                <Input id="neighborhood" value={form.neighborhood} onChange={(e) => setForm({ ...form, neighborhood: e.target.value })} maxLength={80} />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-[1fr_120px]">
              <div className="grid gap-1.5">
                <Label htmlFor="city">Cidade</Label>
                <Input id="city" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} maxLength={80} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="state">UF</Label>
                <Input id="state" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value.toUpperCase() })} maxLength={2} />
              </div>
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="seller_name">Vendedor responsável</Label>
              <Input id="seller_name" value={form.seller_name} onChange={(e) => setForm({ ...form, seller_name: e.target.value })} maxLength={120} />
            </div>

            <div className="grid gap-1.5">
              <Label>Lista de preço</Label>
              <Select
                value={form.price_list_id || "__default"}
                onValueChange={(v) => setForm({ ...form, price_list_id: v === "__default" ? "" : v })}
                disabled={!isOwner}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__default">Padrão</SelectItem>
                  {priceLists
                    .filter((pl) => pl.name.toLowerCase() !== "padrão")
                    .map((pl) => (
                      <SelectItem key={pl.id} value={pl.id}>{pl.name}</SelectItem>
                    ))}
                </SelectContent>
              </Select>
              {!isOwner && (
                <p className="text-xs text-muted-foreground">
                  Somente o gestor pode alterar a lista de preço do cliente.
                </p>
              )}
            </div>



            <div className="grid gap-1.5">
              <Label htmlFor="notes">Observações</Label>
              <Textarea id="notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} maxLength={500} rows={2} />
            </div>

            {editingId && (
              <div className="grid gap-2 rounded-lg border p-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-medium">Atendentes</h3>
                  <span className="text-xs text-muted-foreground">{contacts.length}</span>
                </div>
                {contacts.length > 0 && (
                  <ul className="divide-y rounded-md border bg-card">
                    {contacts.map((ct) => (
                      <li key={ct.id} className="flex items-center justify-between gap-2 p-2 text-sm">
                        <div className="min-w-0">
                          <p className="truncate font-medium">{ct.name}{ct.role ? ` — ${ct.role}` : ""}</p>
                          <p className="truncate text-xs text-muted-foreground">
                            {[ct.whatsapp, ct.birth_date && `Nasc.: ${new Date(ct.birth_date).toLocaleDateString("pt-BR")}`].filter(Boolean).join(" · ") || "—"}
                          </p>
                        </div>
                        <div className="flex shrink-0 gap-1">
                          <Button type="button" size="icon" variant="ghost" onClick={() => { setContactEditingId(ct.id); setContactForm({ name: ct.name, role: ct.role ?? "", birth_date: ct.birth_date ?? "", whatsapp: ct.whatsapp ?? "" }); }} title="Editar">
                            <Pencil className="h-4 w-4" />
                          </Button>
                          {isOwner && (
                            <Button type="button" size="icon" variant="ghost" onClick={() => removeContact(ct.id)} title="Excluir">
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input placeholder="Nome *" value={contactForm.name} onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })} maxLength={120} />
                  <Input placeholder="Função" value={contactForm.role} onChange={(e) => setContactForm({ ...contactForm, role: e.target.value })} maxLength={80} />
                  <Input type="date" value={contactForm.birth_date} onChange={(e) => setContactForm({ ...contactForm, birth_date: e.target.value })} />
                  <Input placeholder="WhatsApp" value={contactForm.whatsapp} onChange={(e) => setContactForm({ ...contactForm, whatsapp: e.target.value })} maxLength={30} />
                </div>
                <div className="flex justify-end gap-2">
                  {contactEditingId && (
                    <Button type="button" variant="ghost" size="sm" onClick={() => { setContactEditingId(null); setContactForm(EMPTY_CONTACT); }}>Cancelar</Button>
                  )}
                  <Button type="button" size="sm" variant="outline" onClick={saveContact} disabled={savingContact}>
                    {savingContact && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    {contactEditingId ? "Salvar atendente" : "Adicionar atendente"}
                  </Button>
                </div>
              </div>
            )}


            <DialogFooter>
              <Button type="button" variant="outline" onClick={closeForm}>Cancelar</Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {editingId ? "Salvar alterações" : "Cadastrar"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!pendingImport} onOpenChange={(o) => !o && setPendingImport(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Importar clientes</DialogTitle>
            <DialogDescription>
              Arquivo: <strong>{pendingImport?.fileName}</strong> — {pendingImport?.rows.length ?? 0} registro(s) únicos.
              Como deseja proceder? Duplicados (mesmo CPF/CNPJ ou mesmo nome+telefone) nunca serão criados.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-md border bg-muted/30 p-3 text-sm text-muted-foreground">
            <p><strong>Substituir:</strong> apaga todos os clientes atuais e importa os do arquivo.</p>
            <p className="mt-1"><strong>Mesclar:</strong> mantém os existentes e adiciona apenas os que ainda não estão cadastrados.</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingImport(null)} disabled={importing}>Cancelar</Button>
            <Button variant="destructive" onClick={() => executeImport("replace")} disabled={importing}>
              {importing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Substituir
            </Button>
            <Button onClick={() => executeImport("merge")} disabled={importing}>
              {importing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Mesclar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null;
  return (
    <div className="grid grid-cols-[140px_1fr] gap-2">
      <span className="text-muted-foreground">{label}</span>
      <span className="break-words">{value}</span>
    </div>
  );
}

function useDebounced<T>(value: T, delay = 350): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return v;
}
