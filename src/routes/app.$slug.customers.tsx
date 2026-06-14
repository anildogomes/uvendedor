import { createFileRoute, useParams } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import * as XLSX from "xlsx";
import { Plus, Upload, Loader2, Users, Trash2, FileSpreadsheet, Search } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/app/$slug/customers")({
  head: () => ({ meta: [{ title: "Clientes — Uvendedor" }] }),
  component: CustomersPage,
});

type Customer = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  document: string | null;
  city: string | null;
  state: string | null;
  neighborhood: string | null;
  seller_name: string | null;
};

const EMPTY = { name: "", email: "", phone: "", document: "", address: "", neighborhood: "", city: "", state: "", seller_name: "", notes: "" };

function CustomersPage() {
  useParams({ from: "/app/$slug/customers" });
  const { currentCompanyId } = useAuth();
  const [items, setItems] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(false);
  const [openForm, setOpenForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [importing, setImporting] = useState(false);
  const [search, setSearch] = useState("");
  const [searched, setSearched] = useState(false);
  const [pendingImport, setPendingImport] = useState<null | {
    rows: Array<{ company_id: string; name: string; email: string | null; phone: string | null; document: string | null; address: string | null; neighborhood: string | null; city: string | null; state: string | null; seller_name: string | null; notes: string | null }>;
    fileName: string;
  }>(null);
  const fileRef = useRef<HTMLInputElement>(null);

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
    const like = `%${q.replace(/[%_]/g, (m) => `\\${m}`)}%`;
    const fields = ["name", "email", "phone", "document", "address", "neighborhood", "city", "state", "seller_name", "notes"];
    const orExpr = fields.map((f) => `${f}.ilike.${like}`).join(",");
    const { data, error } = await supabase
      .from("customers")
      .select("id, name, email, phone, document, city, state, neighborhood, seller_name")
      .eq("company_id", currentCompanyId)
      .or(orExpr)
      .order("name")
      .range(0, 49999);
    if (error) toast.error(error.message);
    else setItems(data ?? []);
    setLoading(false);
  }

  useEffect(() => {
    void runSearch(debounced);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced, currentCompanyId]);

  async function saveManual(e: React.FormEvent) {
    e.preventDefault();
    if (!currentCompanyId) return;
    if (!form.name.trim()) return toast.error("Nome é obrigatório");
    setSaving(true);
    const { error } = await supabase.from("customers").insert({
      company_id: currentCompanyId,
      name: form.name.trim(),
      email: form.email.trim() || null,
      phone: form.phone.trim() || null,
      document: form.document.trim() || null,
      address: form.address.trim() || null,
      neighborhood: form.neighborhood.trim() || null,
      city: form.city.trim() || null,
      state: form.state.trim() || null,
      seller_name: form.seller_name.trim() || null,
      notes: form.notes.trim() || null,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success("Cliente cadastrado");
    setForm(EMPTY);
    setOpenForm(false);
    void runSearch(search);
  }

  function downloadTemplate() {
    const ws = XLSX.utils.aoa_to_sheet([
      ["name", "email", "phone", "document", "address", "neighborhood", "city", "state", "seller_name", "notes"],
      ["Cliente Exemplo", "cliente@email.com", "(11) 99999-9999", "000.000.000-00", "Rua X, 123", "Centro", "São Paulo", "SP", "João Vendedor", ""],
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
      const wb = XLSX.read(buf);
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: "", raw: false });
      const norm = (s: string) =>
        s.toString().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
      const ALIASES: Record<string, string[]> = {
        name: ["name", "nome", "cliente", "razaosocial", "nomefantasia", "fantasia", "razao"],
        email: ["email", "emailcliente", "mail", "ecorreio"],
        phone: ["phone", "telefone", "fone", "celular", "whatsapp", "tel", "contato"],
        document: ["document", "documento", "cpf", "cnpj", "cpfcnpj", "cnpjcpf"],
        address: ["address", "endereco", "logradouro", "rua"],
        neighborhood: ["neighborhood", "bairro", "distrito"],
        city: ["city", "cidade", "municipio"],
        state: ["state", "estado", "uf"],
        seller_name: ["sellername", "vendedor", "vendedorresponsavel", "responsavel", "seller", "representante"],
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
          return {
            company_id: currentCompanyId,
            name,
            email: pick("email") || null,
            phone: pick("phone") || null,
            document: pick("document") || null,
            address: pick("address") || null,
            neighborhood: pick("neighborhood") || null,
            city: pick("city") || null,
            state: pick("state") || null,
            seller_name: pick("seller_name") || null,
            notes: pick("notes") || null,
          };
        })
        .filter(Boolean) as NonNullable<typeof pendingImport>["rows"];
      if (!parsed.length) {
        const cols = Object.keys(rows[0] ?? {}).join(", ") || "nenhuma";
        toast.error(`Nenhuma linha válida. Inclua uma coluna de nome. Colunas detectadas: ${cols}`);
        return;
      }
      // dedup dentro do arquivo
      const seen = new Map<string, typeof parsed[number]>();
      for (const r of parsed) seen.set(dedupKey(r), r);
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
        // mesclar: buscar existentes e remover duplicados do payload (mantém os do banco)
        const docs = rows.map((r) => (r.document ?? "").replace(/\D/g, "")).filter(Boolean);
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
        // também busca por nome para itens sem documento
        const noDoc = rows.filter((r) => !(r.document ?? "").replace(/\D/g, "")).map((r) => r.name);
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
        const filtered = rows.filter((r) => !existing.has(dedupKey(r)));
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
        const { error } = await supabase.from("customers").insert(slice);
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
    if (!confirm("Excluir este cliente?")) return;
    const { error } = await supabase.from("customers").delete().eq("id", id);
    if (error) return toast.error(error.message);
    setItems((p) => p.filter((c) => c.id !== id));
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
            <Users className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-semibold">Clientes</h1>
            <p className="text-sm text-muted-foreground">Gerencie sua base de clientes.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={downloadTemplate}>
            <FileSpreadsheet className="mr-2 h-4 w-4" /> Modelo
          </Button>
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
          <Button size="sm" onClick={() => setOpenForm(true)}>
            <Plus className="mr-2 h-4 w-4" /> Novo cliente
          </Button>
        </div>
      </div>

      <div className="mb-4 relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por nome, CNPJ/CPF, telefone, vendedor, bairro, cidade, endereço..."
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
                <div className="min-w-0">
                  <p className="truncate font-medium">{c.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {[c.document, c.phone, c.email, [c.neighborhood, c.city, c.state].filter(Boolean).join(" - "), c.seller_name && `Vend.: ${c.seller_name}`]
                      .filter(Boolean).join(" · ") || "—"}
                  </p>
                </div>
                <Button size="icon" variant="ghost" onClick={() => remove(c.id)}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <Dialog open={openForm} onOpenChange={setOpenForm}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Novo cliente</DialogTitle>
            <DialogDescription>Cadastro manual de cliente.</DialogDescription>
          </DialogHeader>
          <form onSubmit={saveManual} className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="name">Nome *</Label>
              <Input id="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={120} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="email">E-mail</Label>
                <Input id="email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} maxLength={150} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="phone">Telefone</Label>
                <Input id="phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} maxLength={30} />
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="document">CPF / CNPJ</Label>
              <Input id="document" value={form.document} onChange={(e) => setForm({ ...form, document: e.target.value })} maxLength={20} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="address">Endereço</Label>
              <Input id="address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} maxLength={200} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="neighborhood">Bairro</Label>
                <Input id="neighborhood" value={form.neighborhood} onChange={(e) => setForm({ ...form, neighborhood: e.target.value })} maxLength={80} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="seller_name">Vendedor</Label>
                <Input id="seller_name" value={form.seller_name} onChange={(e) => setForm({ ...form, seller_name: e.target.value })} maxLength={120} />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-[1fr_120px]">
              <div className="grid gap-1.5">
                <Label htmlFor="city">Cidade</Label>
                <Input id="city" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} maxLength={80} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="state">UF</Label>
                <Input id="state" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} maxLength={2} />
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="notes">Observações</Label>
              <Textarea id="notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} maxLength={500} rows={2} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpenForm(false)}>Cancelar</Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Salvar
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

function useDebounced<T>(value: T, delay = 350): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return v;
}
