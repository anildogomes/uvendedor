import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Save, Upload, X, Trash2, Loader2, AlertTriangle, Download, Database, RotateCcw } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { useServerFn } from "@tanstack/react-start";
import { deleteMyAccount } from "@/lib/account.functions";
import { exportEntityCsv } from "@/lib/backup-export.functions";
import {
  listCatalogSnapshots,
  getSnapshotDownloadUrl,
  deleteCatalogSnapshot,
  createCatalogSnapshot,
} from "@/lib/catalog-snapshot.functions";
import {
  previewCatalogSnapshot,
  restoreCatalogSnapshot,
  listCatalogRestoreLog,
  RESTORABLE_FIELDS,
  type RestorableField,
} from "@/lib/catalog-restore.functions";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { History } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { AuditLogSection } from "@/components/audit-log-section";

export const Route = createFileRoute("/app/$slug/settings")({
  head: () => ({ meta: [{ title: "Configurações — Uvendedor" }] }),
  component: SettingsPage,
});

const MAX_LOGO_BYTES = 600 * 1024;
const MAX_LOGO_DIM = 512;

const onlyDigits = (v: string) => v.replace(/\D/g, "");
const maskCPF = (v: string) => onlyDigits(v).slice(0, 11)
  .replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d{1,2})$/, "$1-$2");
const maskCNPJ = (v: string) => onlyDigits(v).slice(0, 14)
  .replace(/^(\d{2})(\d)/, "$1.$2").replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
  .replace(/\.(\d{3})(\d)/, ".$1/$2").replace(/(\d{4})(\d)/, "$1-$2");

function fileToResizedDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Imagem inválida"));
      img.onload = () => {
        const scale = Math.min(1, MAX_LOGO_DIM / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) return reject(new Error("Canvas indisponível"));
        ctx.drawImage(img, 0, 0, w, h);
        const mime = file.type === "image/png" ? "image/png" : "image/jpeg";
        resolve(canvas.toDataURL(mime, 0.9));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

type EntityType = "PF" | "PJ";

function SettingsPage() {
  const { slug } = useParams({ from: "/app/$slug/settings" });
  const navigate = useNavigate();
  const { currentCompanyId, isOwner, profile, user, refresh } = useAuth();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const avatarRef = useRef<HTMLInputElement>(null);

  const isGoogleUser =
    (user?.app_metadata as { provider?: string; providers?: string[] } | undefined)?.provider === "google" ||
    ((user?.app_metadata as { providers?: string[] } | undefined)?.providers ?? []).includes("google") ||
    user?.identities?.some((i) => i.provider === "google") === true;

  const [ownerName, setOwnerName] = useState("");
  const [form, setForm] = useState({
    name: "",
    slug: "",
    whatsapp_number: "",
    logo_url: "",
    entity_type: "PF" as EntityType,
    tax_id: "",
    legal_name: "",
  });

  useEffect(() => {
    if (!currentCompanyId) return;
    supabase
      .from("companies")
      .select("name, slug, whatsapp_number, logo_url, entity_type, tax_id, legal_name")
      .eq("id", currentCompanyId)
      .maybeSingle()
      .then(({ data }) => {
        if (data) {
          const et = (data.entity_type as EntityType | null) ?? "PF";
          setForm({
            name: data.name ?? "",
            slug: data.slug ?? "",
            whatsapp_number: data.whatsapp_number ?? "",
            logo_url: data.logo_url ?? "",
            entity_type: et,
            tax_id: data.tax_id ? (et === "PF" ? maskCPF(data.tax_id) : maskCNPJ(data.tax_id)) : "",
            legal_name: data.legal_name ?? "",
          });
        }
        setLoading(false);
      });
  }, [currentCompanyId]);

  useEffect(() => {
    setOwnerName(profile?.name ?? "");
  }, [profile?.name]);

  const update = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const onPickLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) return toast.error("Selecione uma imagem");
    setUploading(true);
    try {
      const dataUrl = await fileToResizedDataUrl(file);
      if (dataUrl.length > MAX_LOGO_BYTES * 1.4) {
        toast.error("Imagem muito grande. Tente uma menor.");
      } else {
        setForm((f) => ({ ...f, logo_url: dataUrl }));
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao processar imagem");
    } finally {
      setUploading(false);
    }
  };

  const onPickAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !profile) return;
    if (!file.type.startsWith("image/")) return toast.error("Selecione uma imagem");
    setAvatarBusy(true);
    try {
      const dataUrl = await fileToResizedDataUrl(file);
      const { error } = await supabase.from("profiles").update({ avatar_url: dataUrl }).eq("id", profile.id);
      if (error) throw error;
      await refresh();
      toast.success("Foto atualizada");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao atualizar foto");
    } finally {
      setAvatarBusy(false);
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentCompanyId || !profile) return;
    const digits = onlyDigits(form.tax_id);
    if (digits && (form.entity_type === "PF" ? digits.length !== 11 : digits.length !== 14)) {
      return toast.error(form.entity_type === "PF" ? "CPF inválido" : "CNPJ inválido");
    }
    if (form.entity_type === "PJ" && !form.legal_name.trim()) {
      return toast.error("Informe a razão social");
    }
    if (!ownerName.trim()) return toast.error("Informe o nome do proprietário");

    setBusy(true);
    const [{ error: pErr }, { error: cErr }] = await Promise.all([
      supabase.from("profiles").update({ name: ownerName.trim() }).eq("id", profile.id),
      supabase.from("companies").update({
        name: form.name,
        slug: form.slug,
        whatsapp_number: form.whatsapp_number || null,
        logo_url: form.logo_url || null,
        entity_type: form.entity_type,
        tax_id: digits || null,
        legal_name: form.entity_type === "PJ" ? form.legal_name.trim() : null,
      }).eq("id", currentCompanyId),
    ]);
    setBusy(false);
    if (pErr || cErr) return toast.error((pErr ?? cErr)!.message);
    toast.success("Alterações salvas");
    await refresh();
    if (form.slug && form.slug !== slug) {
      navigate({ to: "/app/$slug/settings", params: { slug: form.slug }, replace: true });
    }
  };

  if (!isOwner) {
    return <div className="px-6 py-10 text-muted-foreground">Apenas o proprietário pode acessar as configurações.</div>;
  }
  if (loading) return <div className="px-6 py-10 text-muted-foreground">Carregando...</div>;

  return (
    <div className="mx-auto w-full max-w-2xl px-6 py-10 space-y-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A]">Configurações</h1>
        <p className="mt-1 text-sm text-muted-foreground">Dados do proprietário e da empresa.</p>
      </header>

      <form onSubmit={save} className="space-y-8">
        {/* Proprietário */}
        <section className="space-y-6 rounded-2xl border border-border bg-background p-6 shadow-sm">
          <div>
            <h2 className="text-base font-semibold">Proprietário</h2>
            <p className="text-xs text-muted-foreground">Exibido como Gestor no menu lateral.</p>
          </div>

          {!isGoogleUser && (
            <Field label="Foto de perfil">
              <div className="flex items-center gap-4">
                <div className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-full border bg-muted/30">
                  {profile?.avatar_url ? (
                    <img src={profile.avatar_url} alt="Avatar" className="h-full w-full object-cover" />
                  ) : (
                    <span className="text-xs text-muted-foreground">Sem foto</span>
                  )}
                </div>
                <input ref={avatarRef} type="file" accept="image/*" className="hidden" onChange={onPickAvatar} />
                <Button type="button" variant="outline" onClick={() => avatarRef.current?.click()} disabled={avatarBusy} className="gap-2">
                  <Upload className="h-4 w-4" /> {avatarBusy ? "Enviando..." : profile?.avatar_url ? "Trocar foto" : "Adicionar foto"}
                </Button>
              </div>
            </Field>
          )}

          <Field label="Nome completo" required hint={isGoogleUser ? "Substitui o nome vindo da conta Google." : undefined}>
            <Input value={ownerName} onChange={(e) => setOwnerName(e.target.value)} required />
          </Field>
        </section>

        {/* Empresa */}
        <section className="space-y-6 rounded-2xl border border-border bg-background p-6 shadow-sm">
          <div>
            <h2 className="text-base font-semibold">Empresa</h2>
            <p className="text-xs text-muted-foreground">Dados fiscais e identificação do negócio.</p>
          </div>

          <Field label="Tipo de pessoa">
            <div className="grid grid-cols-2 gap-2">
              {(["PF", "PJ"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, entity_type: t, tax_id: "" }))}
                  className={`h-10 rounded-md border text-sm font-medium transition ${
                    form.entity_type === t ? "border-primary bg-primary/10 text-primary" : "border-border bg-background text-muted-foreground hover:bg-accent"
                  }`}
                >
                  {t === "PF" ? "Pessoa Física" : "Pessoa Jurídica"}
                </button>
              ))}
            </div>
          </Field>

          <Field label={form.entity_type === "PF" ? "CPF" : "CNPJ"}>
            <Input
              inputMode="numeric"
              value={form.tax_id}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  tax_id: f.entity_type === "PF" ? maskCPF(e.target.value) : maskCNPJ(e.target.value),
                }))
              }
              placeholder={form.entity_type === "PF" ? "000.000.000-00" : "00.000.000/0000-00"}
            />
          </Field>

          {form.entity_type === "PJ" && (
            <Field label="Razão social" required>
              <Input value={form.legal_name} onChange={update("legal_name")} required />
            </Field>
          )}

          <Field label="Nome fantasia" required hint="Aparece como nome do negócio no menu lateral.">
            <Input value={form.name} onChange={update("name")} required />
          </Field>

          <Field label="URL da loja" hint="uvendedor.app/store/{slug}">
            <div className="flex overflow-hidden rounded-md border border-input">
              <span className="flex items-center bg-muted px-3 text-sm text-muted-foreground">/store/</span>
              <input
                value={form.slug}
                onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") }))}
                className="flex-1 bg-background px-3 py-2 text-sm outline-none"
                placeholder="minha-loja"
              />
            </div>
          </Field>

          <Field label="WhatsApp da loja" hint="Usado nos pedidos e na loja pública.">
            <Input value={form.whatsapp_number} onChange={update("whatsapp_number")} placeholder="(11) 99999-9999" />
          </Field>

          <Field label="Logo" hint="PNG ou JPG. A imagem é redimensionada automaticamente.">
            <div className="flex items-center gap-4">
              <div className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-xl border border-dashed border-input bg-muted/30">
                {form.logo_url ? (
                  <img src={form.logo_url} alt="Logo" className="h-full w-full object-contain" />
                ) : (
                  <span className="text-xs text-muted-foreground">Sem logo</span>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={onPickLogo} />
                <Button type="button" variant="outline" onClick={() => fileRef.current?.click()} disabled={uploading} className="gap-2">
                  <Upload className="h-4 w-4" /> {uploading ? "Processando..." : form.logo_url ? "Trocar" : "Enviar do dispositivo"}
                </Button>
                {form.logo_url && (
                  <Button type="button" variant="ghost" onClick={() => setForm((f) => ({ ...f, logo_url: "" }))} className="gap-2 text-destructive">
                    <X className="h-4 w-4" /> Remover
                  </Button>
                )}
              </div>
            </div>
          </Field>
        </section>

        <div className="flex items-center justify-between border-t pt-4">
          <p className="text-xs text-muted-foreground">Slug atual: <span className="font-mono">/{slug}</span></p>
          <Button type="submit" disabled={busy} className="gap-2">
            <Save className="h-4 w-4" /> {busy ? "Salvando..." : "Salvar"}
          </Button>
        </div>
      </form>

      <DataExport companyId={currentCompanyId} />

      {isOwner ? <CatalogSnapshots companyId={currentCompanyId} /> : null}

      <AuditLogSection companyId={currentCompanyId} />

      <DangerZone />
    </div>
  );
}

type EntityKey = "products" | "customers" | "orders" | "quotes";

function DataExport({ companyId }: { companyId: string | null }) {
  const [busy, setBusy] = useState<EntityKey | null>(null);
  const run = useServerFn(exportEntityCsv);

  const items: { key: EntityKey; label: string; hint: string }[] = [
    { key: "products", label: "Produtos", hint: "Catálogo completo com preços e estoque." },
    { key: "customers", label: "Clientes", hint: "Cadastro de clientes com contatos e endereços." },
    { key: "quotes", label: "Orçamentos", hint: "Orçamentos com itens (uma linha por item)." },
    { key: "orders", label: "Pedidos", hint: "Pedidos aprovados com itens (uma linha por item)." },
  ];

  async function download(key: EntityKey) {
    if (!companyId) return;
    setBusy(key);
    try {
      const res = await run({ data: { company_id: companyId, entity: key } });
      if (!res.csv || res.count === 0) {
        toast.info("Nada para exportar ainda.");
        return;
      }
      const blob = new Blob([res.csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = res.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(`${res.count} registro(s) exportado(s).`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao exportar.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="rounded-2xl border border-border bg-background p-6 shadow-sm">
      <div className="flex items-start gap-3">
        <Database className="mt-0.5 h-5 w-5 text-primary" />
        <div className="flex-1">
          <h2 className="text-base font-semibold">Exportar dados (backup)</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Baixe seus dados em CSV a qualquer momento. Abre no Excel, Google Sheets ou seu ERP.
          </p>
        </div>
      </div>

      <ul className="mt-5 divide-y divide-border">
        {items.map((it) => (
          <li key={it.key} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-sm font-medium">{it.label}</p>
              <p className="truncate text-xs text-muted-foreground">{it.hint}</p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0 gap-2"
              onClick={() => download(it.key)}
              disabled={busy !== null}
            >
              {busy === it.key ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              {busy === it.key ? "Gerando..." : "Baixar CSV"}
            </Button>
          </li>
        ))}
      </ul>

      <p className="mt-4 rounded-md bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
        Cópias adicionais do banco são mantidas automaticamente pela infraestrutura (Supabase). Este backup manual é seu, para uso local e portabilidade.
      </p>
    </section>
  );
}

type SnapshotRow = {
  id: string;
  created_at: string;
  product_count: number;
  byte_size: number;
  source: string;
  notes: string | null;
  storage_path: string;
};

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function CatalogSnapshots({ companyId }: { companyId: string | null }) {
  const [rows, setRows] = useState<SnapshotRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<SnapshotRow | null>(null);
  const list = useServerFn(listCatalogSnapshots);
  const link = useServerFn(getSnapshotDownloadUrl);
  const remove = useServerFn(deleteCatalogSnapshot);
  const create = useServerFn(createCatalogSnapshot);

  async function refresh() {
    if (!companyId) return;
    setLoading(true);
    try {
      const data = await list({ data: { company_id: companyId } });
      setRows(data as SnapshotRow[]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao listar snapshots.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  async function download(id: string) {
    if (!companyId) return;
    setBusyId(id);
    try {
      const res = await link({ data: { company_id: companyId, snapshot_id: id } });
      window.location.href = res.url;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao gerar link.");
    } finally {
      setBusyId(null);
    }
  }

  async function del(id: string) {
    if (!companyId) return;
    if (!confirm("Excluir este snapshot? Esta ação não pode ser desfeita.")) return;
    setBusyId(id);
    try {
      await remove({ data: { company_id: companyId, snapshot_id: id } });
      setRows((r) => r.filter((x) => x.id !== id));
      toast.success("Snapshot excluído.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao excluir.");
    } finally {
      setBusyId(null);
    }
  }

  async function createManual() {
    if (!companyId) return;
    setCreating(true);
    try {
      const snap = await create({ data: { company_id: companyId, source: "manual" } });
      toast.success(`Snapshot criado com ${snap.product_count} produto(s).`);
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao criar snapshot.");
    } finally {
      setCreating(false);
    }
  }

  return (
    <section className="rounded-2xl border border-border bg-background p-6 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Database className="mt-0.5 h-5 w-5 text-primary" />
          <div>
            <h2 className="text-base font-semibold">Snapshots do catálogo</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Uma cópia completa do seu catálogo é salva automaticamente antes de cada importação de planilha.
              Baixe o JSON para restaurar manualmente em caso de erro.
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0 gap-2"
          onClick={createManual}
          disabled={creating || !companyId}
        >
          {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          {creating ? "Gerando..." : "Criar agora"}
        </Button>
      </div>

      <div className="mt-5">
        {loading ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Carregando…
          </div>
        ) : rows.length === 0 ? (
          <p className="rounded-md border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
            Nenhum snapshot ainda. Um será gerado automaticamente na próxima importação.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((r) => {
              const dt = new Date(r.created_at);
              return (
                <li key={r.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">
                      {dt.toLocaleString("pt-BR")}
                      <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                        {r.source}
                      </span>
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {r.product_count} produto(s) · {formatBytes(r.byte_size)}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="gap-2"
                      onClick={() => setRestoreTarget(r)}
                      disabled={busyId === r.id}
                    >
                      <RotateCcw className="h-4 w-4" />
                      Restaurar
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="gap-2"
                      onClick={() => download(r.id)}
                      disabled={busyId === r.id}
                    >
                      {busyId === r.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                      Baixar
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="gap-2 text-destructive hover:text-destructive"
                      onClick={() => del(r.id)}
                      disabled={busyId === r.id}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <p className="mt-4 rounded-md bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
        Snapshots incluem SKU, nome, preços, estoque e URL da imagem — tudo que uma planilha pode sobrescrever.
        Ao restaurar, um novo snapshot do estado atual é criado antes para permitir voltar atrás.
        Snapshots com mais de 30 dias são removidos automaticamente todos os dias.
      </p>

      <RestoreHistory companyId={companyId} />

      <RestoreDialog
        snapshot={restoreTarget}
        companyId={companyId}
        onClose={() => setRestoreTarget(null)}
        onDone={() => {
          setRestoreTarget(null);
          refresh();
        }}
      />
    </section>
  );
}

type RestoreLogRow = {
  id: string;
  created_at: string;
  fields: string[];
  recreate_missing: boolean;
  updated_count: number;
  created_count: number;
  error_count: number;
  snapshot_id: string | null;
  safety_snapshot_id: string | null;
  restored_by: string | null;
};

const FIELD_LABEL: Record<string, string> = {
  name: "nome",
  description: "descrição",
  price: "preço",
  cost_price: "custo",
  stock: "estoque",
  image_url: "imagem",
  category: "categoria",
  unit: "unidade",
  barcode: "código de barras",
  weight: "peso",
};

function RestoreHistory({ companyId }: { companyId: string | null }) {
  const [rows, setRows] = useState<RestoreLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [undoingId, setUndoingId] = useState<string | null>(null);
  const list = useServerFn(listCatalogRestoreLog);
  const restore = useServerFn(restoreCatalogSnapshot);

  const load = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    try {
      const d = await list({ data: { company_id: companyId } });
      setRows(d as RestoreLogRow[]);
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [companyId, list]);

  useEffect(() => {
    load();
  }, [load]);

  async function undo(r: RestoreLogRow) {
    if (!companyId || !r.safety_snapshot_id) return;
    if (
      !confirm(
        "Desfazer esta restauração aplicando o snapshot de segurança gerado antes dela? Os mesmos campos serão sobrescritos com o estado anterior.",
      )
    )
      return;
    setUndoingId(r.id);
    try {
      const res = await restore({
        data: {
          company_id: companyId,
          snapshot_id: r.safety_snapshot_id,
          fields: r.fields as RestorableField[],
          recreate_missing: false,
        },
      });
      toast.success(`Restauração desfeita: ${res.updated} produto(s) atualizados.`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao desfazer.");
    } finally {
      setUndoingId(null);
    }
  }

  if (loading) return null;
  if (rows.length === 0) return null;

  return (
    <div className="mt-6 border-t border-border pt-4">
      <h3 className="text-sm font-semibold">Histórico de restaurações</h3>
      <ul className="mt-2 divide-y divide-border">
        {rows.map((r) => {
          const dt = new Date(r.created_at);
          const labels = r.fields.map((f) => FIELD_LABEL[f] ?? f).join(", ");
          return (
            <li key={r.id} className="flex flex-col gap-2 py-2 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <span className="font-medium text-foreground">{dt.toLocaleString("pt-BR")}</span>
                {" · "}
                {r.updated_count} atualizados
                {r.created_count > 0 ? ` · ${r.created_count} recriados` : ""}
                {r.error_count > 0 ? ` · ${r.error_count} erros` : ""}
                <div className="truncate">Campos: {labels || "—"}</div>
              </div>
              {r.safety_snapshot_id ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0 gap-2"
                  onClick={() => undo(r)}
                  disabled={undoingId === r.id}
                >
                  {undoingId === r.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
                  Desfazer
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

type RestorePreview = {
  snapshot_created_at: string;
  total_in_snapshot: number;
  matching_current: number;
  missing_in_current: number;
  missing_sample: string[];
};

function RestoreDialog({
  snapshot,
  companyId,
  onClose,
  onDone,
}: {
  snapshot: SnapshotRow | null;
  companyId: string | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const preview = useServerFn(previewCatalogSnapshot);
  const restore = useServerFn(restoreCatalogSnapshot);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState<RestorePreview | null>(null);
  const [selected, setSelected] = useState<Set<RestorableField>>(new Set(["image_url"]));
  const [recreate, setRecreate] = useState(false);
  const [confirmText, setConfirmText] = useState("");

  const open = snapshot !== null;

  useEffect(() => {
    if (!open || !snapshot || !companyId) {
      setData(null);
      setSelected(new Set(["image_url"]));
      setRecreate(false);
      setConfirmText("");
      return;
    }
    setLoading(true);
    preview({ data: { company_id: companyId, snapshot_id: snapshot.id } })
      .then((res) => setData(res as RestorePreview))
      .catch((err) => toast.error(err instanceof Error ? err.message : "Falha ao ler snapshot."))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, snapshot?.id, companyId]);

  function toggle(f: RestorableField) {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(f)) n.delete(f);
      else n.add(f);
      return n;
    });
  }

  const fieldLabels: Record<RestorableField, string> = {
    name: "Nome",
    description: "Descrição",
    price: "Preço",
    cost_price: "Custo",
    stock: "Estoque",
    image_url: "Imagem",
    category: "Categoria",
    unit: "Unidade",
    barcode: "Código de barras",
    weight: "Peso",
  };

  async function handleRestore() {
    if (!snapshot || !companyId) return;
    if (selected.size === 0) {
      toast.error("Selecione ao menos um campo.");
      return;
    }
    if (confirmText.trim().toUpperCase() !== "RESTAURAR") {
      toast.error('Digite "RESTAURAR" para confirmar.');
      return;
    }
    setBusy(true);
    try {
      const res = await restore({
        data: {
          company_id: companyId,
          snapshot_id: snapshot.id,
          fields: Array.from(selected),
          recreate_missing: recreate,
        },
      });
      const msg = `${res.updated} atualizado(s)` +
        (res.created > 0 ? ` · ${res.created} recriado(s)` : "") +
        (res.error_count > 0 ? ` · ${res.error_count} erro(s)` : "");
      if (res.error_count > 0) toast.warning(msg);
      else toast.success(msg);
      onDone();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao restaurar.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Restaurar snapshot</DialogTitle>
          <DialogDescription>
            {snapshot ? new Date(snapshot.created_at).toLocaleString("pt-BR") : ""}
            {snapshot ? ` · ${snapshot.product_count} produto(s)` : ""}
          </DialogDescription>
        </DialogHeader>

        {loading || !data ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Lendo snapshot…
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-md border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
              <p><strong className="text-foreground">{data.matching_current}</strong> SKU(s) do snapshot ainda existem hoje — serão atualizados.</p>
              {data.missing_in_current > 0 ? (
                <p className="mt-1">
                  <strong className="text-foreground">{data.missing_in_current}</strong> SKU(s) do snapshot não existem mais.
                </p>
              ) : null}
            </div>

            <div>
              <p className="mb-2 text-sm font-medium">Campos para restaurar</p>
              <div className="grid grid-cols-2 gap-2">
                {RESTORABLE_FIELDS.map((f) => (
                  <label key={f} className="flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-2 text-sm hover:bg-muted/40">
                    <Checkbox checked={selected.has(f)} onCheckedChange={() => toggle(f)} />
                    <span>{fieldLabels[f]}</span>
                  </label>
                ))}
              </div>
            </div>

            {data.missing_in_current > 0 ? (
              <label className="flex cursor-pointer items-start gap-2 rounded-md border border-border p-3 text-sm hover:bg-muted/40">
                <Checkbox checked={recreate} onCheckedChange={(v) => setRecreate(v === true)} className="mt-0.5" />
                <span>
                  <span className="font-medium">Recriar {data.missing_in_current} SKU(s) ausentes</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">Insere de volta produtos que foram excluídos, com todos os campos do snapshot.</span>
                </span>
              </label>
            ) : null}

            <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-xs">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div>
                  <p className="font-medium text-foreground">Antes de restaurar, criaremos um snapshot do estado atual.</p>
                  <p className="mt-1 text-muted-foreground">Você pode voltar atrás baixando esse novo snapshot na lista.</p>
                </div>
              </div>
            </div>

            <div>
              <Label htmlFor="restore-confirm" className="text-xs">
                Digite <span className="font-mono font-semibold">RESTAURAR</span> para confirmar
              </Label>
              <Input
                id="restore-confirm"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder="RESTAURAR"
                className="mt-1"
              />
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancelar</Button>
          <Button
            onClick={handleRestore}
            disabled={busy || loading || !data || selected.size === 0 || confirmText.trim().toUpperCase() !== "RESTAURAR"}
            className="gap-2"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
            {busy ? "Restaurando..." : "Restaurar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AuditLogSection({ companyId }: { companyId: string | null }) {
  const [rows, setRows] = useState<{ id: string; user_id: string; user_name: string; action: string; entity_type: string; entity_name: string; created_at: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const PAGE_SIZE = 30;

  useEffect(() => {
    if (!companyId) { setLoading(false); return; }
    setLoading(true);
    supabase
      .from("audit_log")
      .select("id, user_id, user_name, action, entity_type, entity_name, created_at")
      .eq("company_id", companyId)
      .order("created_at", { ascending: false })
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1)
      .then(({ data, error }) => {
        if (error) { console.error(error); setRows([]); }
        else setRows((data as any[]) ?? []);
        setLoading(false);
      });
  }, [companyId, page]);

  function formatAction(action: string) {
    const parts = action.split(".");
    const verb = parts.length >= 2 ? parts[parts.length - 1] : action;
    const verbMap: Record<string, string> = {
      INSERT: "criou",
      UPDATE: "atualizou",
      DELETE: "excluiu",
      LOGIN: "entrou",
      LOGOUT: "saiu",
    };
    const entityMap: Record<string, string> = {
      products: "produto",
      customers: "cliente",
      orders: "pedido",
      quotes: "orçamento",
      brands: "marca",
      profiles: "perfil",
      service_interactions: "atendimento",
      product_demands: "demanda",
    };
    const entity = parts.length >= 2 ? entityMap[parts[0].toLowerCase()] ?? parts[0] : null;
    const mapped = verbMap[verb.toUpperCase()] ?? verb;
    if (entity) return { verb: mapped, entity };
    return { verb: mapped, entity: null };
  }

  function formatTime(dateStr: string) {
    const d = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - d.getTime();
    const diffMin = Math.floor(diffMs / 60000);
    const diffH = Math.floor(diffMs / 3600000);
    const diffD = Math.floor(diffMs / 86400000);
    if (diffMin < 1) return "agora";
    if (diffMin < 60) return `${diffMin}min`;
    if (diffH < 24) return `${diffH}h`;
    if (diffD < 7) return `${diffD}d`;
    return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  }

  // Group rows by user_id
  const grouped = rows.reduce<Record<string, typeof rows>>((acc, row) => {
    const key = row.user_id || "unknown";
    if (!acc[key]) acc[key] = [];
    acc[key].push(row);
    return acc;
  }, {});

  const userIds = Object.keys(grouped);

  return (
    <section className="rounded-2xl border border-border bg-background p-6 shadow-sm">
      <div className="flex items-start gap-3">
        <History className="mt-0.5 h-5 w-5 text-primary" />
        <div>
          <h2 className="text-base font-semibold">Histórico de Uso</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Registro de ações realizadas por usuários na empresa. Dados mantidos por até 7 dias.
          </p>
        </div>
      </div>

      <div className="mt-5">
        {loading ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Carregando…
          </div>
        ) : rows.length === 0 ? (
          <p className="rounded-md border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
            Nenhum registro de uso ainda.
          </p>
        ) : (
          <>
            <div className="space-y-3">
              {userIds.map((userId) => {
                const userRows = grouped[userId];
                const firstRow = userRows[0];
                const userName = firstRow.user_name || "Usuário";
                const initials = userName.split(" ").map((n) => n[0]).join("").toUpperCase().slice(0, 2);
                const totalActions = userRows.length;

                return (
                  <div key={userId} className="rounded-xl border bg-card shadow-sm overflow-hidden">
                    {/* Card header */}
                    <div className="flex items-center gap-3 px-4 py-3 border-b bg-muted/30">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary text-sm font-bold">
                        {initials}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-foreground truncate">{userName}</p>
                        <p className="text-xs text-muted-foreground">{totalActions} ação{totalActions !== 1 ? "ões" : ""}</p>
                      </div>
                      <span className="text-xs text-muted-foreground shrink-0">
                        {formatTime(firstRow.created_at)}
                      </span>
                    </div>

                    {/* Activity feed */}
                    <div className="divide-y">
                      {userRows.map((r) => {
                        const { verb, entity } = formatAction(r.action);
                        return (
                          <div key={r.id} className="flex items-start gap-3 px-4 py-2.5 hover:bg-muted/20 transition-colors">
                            {/* Timeline dot */}
                            <div className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" />
                            <div className="flex-1 min-w-0">
                              <p className="text-sm text-foreground">
                                <span className="font-medium">{verb}</span>
                                {entity ? <span> {entity}</span> : null}
                                {r.entity_name ? (
                                  <span className="text-muted-foreground"> “{r.entity_name}”</span>
                                ) : null}
                              </p>
                              {r.entity_type && (
                                <p className="text-xs text-muted-foreground capitalize mt-0.5">{r.entity_type?.toLowerCase()}</p>
                              )}
                            </div>
                            <span className="text-xs text-muted-foreground shrink-0 mt-1.5">
                              {new Date(r.created_at).toLocaleString("pt-BR", {
                                day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
                              })}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {rows.length >= PAGE_SIZE && (
              <div className="mt-4 flex justify-center">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setPage((p) => p + 1)}
                  className="gap-2"
                >
                  <Loader2 className="h-3 w-3" /> Ver mais
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function DangerZone() {
  const [open, setOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const runDelete = useServerFn(deleteMyAccount);

  async function handleDelete() {
    if (confirmText !== "EXCLUIR") return;
    setBusy(true);
    try {
      await runDelete();
      await supabase.auth.signOut();
      toast.success("Conta excluída.");
      navigate({ to: "/auth", replace: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao excluir conta");
      setBusy(false);
    }
  }

  return (
    <section className="mt-10 rounded-2xl border border-destructive/40 bg-destructive/5 p-5">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 text-destructive" />
        <div className="flex-1">
          <h2 className="text-base font-semibold text-destructive">Zona de perigo</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            A exclusão da conta remove permanentemente seu cadastro, empresas das quais você é dono,
            clientes, produtos, pedidos, orçamentos e todos os dados associados. Esta ação é
            <strong> irreversível</strong>.
          </p>
          <Button variant="destructive" className="mt-3 gap-2" onClick={() => setOpen(true)}>
            <Trash2 className="h-4 w-4" /> Excluir minha conta
          </Button>
        </div>
      </div>

      <Dialog open={open} onOpenChange={(o) => { if (!busy) { setOpen(o); if (!o) setConfirmText(""); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-destructive">Excluir conta permanentemente</DialogTitle>
            <DialogDescription>
              Esta ação NÃO pode ser desfeita. Todos os seus dados serão apagados do banco de dados,
              incluindo empresas das quais você é proprietário e tudo que estiver vinculado a elas.
              Digite <strong>EXCLUIR</strong> para confirmar.
            </DialogDescription>
          </DialogHeader>
          <Input
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder="EXCLUIR"
            autoFocus
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>Cancelar</Button>
            <Button variant="destructive" onClick={handleDelete} disabled={busy || confirmText !== "EXCLUIR"}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Excluir definitivamente
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function Field({ label, hint, required, children }: { label: string; hint?: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label>{label}{required && <span className="ml-1 text-destructive">*</span>}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
