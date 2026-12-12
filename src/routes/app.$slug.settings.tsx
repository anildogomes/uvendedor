import { createFileRoute, Link, useNavigate, useParams } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Save, Upload, X, Trash2, Loader2, AlertTriangle, Download, Database, RotateCcw,
  User, Building2, FileDown, Camera, Shield, Users,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { useServerFn } from "@tanstack/react-start";
import { deleteMyAccount } from "@/lib/account.functions";
import { exportEntityCsv } from "@/lib/backup-export.functions";
import {
  listCatalogSnapshots,
  downloadCatalogSnapshot,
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { getThumbnailStats, listPendingThumbnails, saveProductThumbnail } from "@/lib/product-thumbnails.functions";
import { ThumbnailManager } from "@/components/thumbnail-manager";
import { getCompanyLegalDetails } from "@/lib/commercial-options.functions";

async function buildThumbBase64(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download falhou (${res.status})`);
  const bmp = await createImageBitmap(await res.blob());
  const scale = Math.min(1, 320 / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas indisponível");
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/webp", 0.8));
  if (!blob || blob.type !== "image/webp") throw new Error("Navegador não gerou WebP");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(bin);
}

export function LegacyThumbnailManager({ companyId, companyName }: { companyId: string | null; companyName: string }) {
  const statsFn = useServerFn(getThumbnailStats);
  const listFn = useServerFn(listPendingThumbnails);
  const saveFn = useServerFn(saveProductThumbnail);
  const [stats, setStats] = useState<{ total: number; withImage: number; withThumb: number } | null>(null);
  const [running, setRunning] = useState(false);
  const [processed, setProcessed] = useState(0);
  const [failCount, setFailCount] = useState(0);
  const [history, setHistory] = useState<string[]>([]);
  const runningRef = useRef(false);
  const pauseRef = useRef(false);
  const cursorRef = useRef<string | null>(null);
  const failedRef = useRef<Map<string, string>>(new Map());

  const log = (m: string) => setHistory((h) => [`${new Date().toLocaleTimeString("pt-BR")} · ${m}`, ...h].slice(0, 50));
  const loadStats = useCallback(async () => {
    if (!companyId) return;
    try { setStats(await statsFn({ data: { companyId } })); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Falha ao ler totais."); }
  }, [companyId, statsFn]);
  useEffect(() => { void loadStats(); }, [loadStats]);

  async function nextUrls(retry: boolean): Promise<string[]> {
    if (retry) {
      const urls = Array.from(failedRef.current.keys()).slice(0, 20);
      urls.forEach((u) => failedRef.current.delete(u));
      return urls;
    }
    const rows = await listFn({ data: { companyId: companyId!, afterId: cursorRef.current, limit: 200 } });
    const urls: string[] = [];
    for (const r of rows) {
      cursorRef.current = r.id;
      if (!urls.includes(r.image_url)) urls.push(r.image_url);
      if (urls.length >= 20) break;
    }
    return urls;
  }

  async function run(opts: { fresh?: boolean; retry?: boolean; maxBatches: number }) {
    if (!companyId || runningRef.current) return;
    runningRef.current = true; pauseRef.current = false; setRunning(true);
    if (opts.fresh) cursorRef.current = null;
    log(opts.retry ? "Reprocessando falhas" : opts.maxBatches === 1 ? "Piloto iniciado" : "Processamento iniciado");
    try {
      for (let b = 0; b < opts.maxBatches && !pauseRef.current; b++) {
        const urls = await nextUrls(!!opts.retry);
        if (!urls.length) { log("Nada pendente."); break; }
        let idx = 0, ok = 0, bad = 0;
        const worker = async () => {
          while (idx < urls.length) {
            const url = urls[idx++];
            try {
              await saveFn({ data: { companyId, imageUrl: url, thumbnailBase64: await buildThumbBase64(url) } });
              ok++; setProcessed((n) => n + 1);
            } catch (e) {
              bad++; failedRef.current.set(url, e instanceof Error ? e.message : "Erro");
              setFailCount(failedRef.current.size);
            }
          }
        };
        await Promise.all([worker(), worker(), worker()]);
        log(`Lote: ${ok} ok, ${bad} falha(s)`);
        setFailCount(failedRef.current.size);
        await loadStats();
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha no processamento.");
      log(`Erro: ${e instanceof Error ? e.message : "desconhecido"}`);
    } finally {
      runningRef.current = false; setRunning(false);
      log(pauseRef.current ? "Pausado" : "Finalizado");
    }
  }

  const pending = stats ? Math.max(0, stats.withImage - stats.withThumb) : 0;
  const pct = stats && stats.withImage ? Math.round((stats.withThumb / stats.withImage) * 100) : 0;
  const cell = (label: string, value: string | number) => (
    <div className="rounded-lg border border-border p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="text-lg font-semibold tabular-nums">{value}</p></div>
  );
  return (
    <div className="space-y-4 rounded-xl border border-border bg-background p-4">
      <p className="text-sm text-muted-foreground">Empresa: <strong className="text-foreground">{companyName}</strong>. Gera miniaturas WebP (até 320px) para produtos com imagem do bucket product-images. As imagens originais nunca são alteradas.</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {cell("Com imagem", stats?.withImage ?? "—")}
        {cell("Miniaturas existentes", stats?.withThumb ?? "—")}
        {cell("Pendentes", stats ? pending : "—")}
        {cell("Processadas (sessão)", processed)}
        {cell("Falhas (sessão)", failCount)}
        {cell("Progresso", `${pct}%`)}
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary transition-all" style={{ width: `${pct}%` }} /></div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={running} onClick={() => run({ fresh: true, maxBatches: 1 })}>Piloto (1 lote de 20)</Button>
        <Button type="button" disabled={running} onClick={() => run({ fresh: true, maxBatches: 100000 })}>Iniciar</Button>
        <Button type="button" variant="outline" disabled={!running} onClick={() => { pauseRef.current = true; }}>Pausar</Button>
        <Button type="button" variant="outline" disabled={running} onClick={() => run({ maxBatches: 100000 })}>Retomar</Button>
        <Button type="button" variant="outline" disabled={running || failCount === 0} onClick={() => run({ retry: true, maxBatches: 100000 })}>Reprocessar falhas</Button>
      </div>
      {failCount > 0 && (
        <ul className="max-h-32 overflow-auto rounded-md bg-destructive/5 p-2 text-xs text-destructive">
          {Array.from(failedRef.current.entries()).slice(0, 20).map(([u, m]) => <li key={u} className="truncate">{m} — {u}</li>)}
        </ul>
      )}
      <div>
        <h3 className="text-sm font-semibold">Histórico da sessão</h3>
        <ul className="mt-1 max-h-40 overflow-auto text-xs text-muted-foreground">
          {history.length === 0 ? <li>Nenhuma execução ainda.</li> : history.map((h, i) => <li key={i}>{h}</li>)}
        </ul>
      </div>
    </div>
  );
}


export const Route = createFileRoute("/app/$slug/settings")({
  head: () => ({ meta: [
    { title: "Configurações — Uvendedor" },
    { name: "description", content: "Gerencie os dados da empresa, configurações e backups no Uvendedor." },
    { property: "og:title", content: "Configurações — Uvendedor" },
    { property: "og:description", content: "Dados da empresa e backups protegidos no Uvendedor." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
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
type Section = "perfil" | "empresa" | "usuarios" | "exportar" | "snapshots" | "miniaturas" | "seguranca";

function SettingsPage() {
  const { slug } = useParams({ from: "/app/$slug/settings" });
  const navigate = useNavigate();
  const { currentCompanyId, isOwner, profile, user, refresh } = useAuth();
  const legalDetails = useServerFn(getCompanyLegalDetails);
  const [section, setSection] = useState<Section>("perfil");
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
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!currentCompanyId || !isOwner) return;
    let cancelled = false;
    Promise.all([
      supabase.from("companies").select("name, slug, whatsapp_number, logo_url, entity_type").eq("id", currentCompanyId).maybeSingle(),
      legalDetails({ data: { companyId: currentCompanyId } }),
    ]).then(([{ data, error }, legal]) => {
        if (cancelled) return;
        if (error) throw new Error("Não foi possível carregar os dados da empresa.");
        if (data) {
          const et = (data.entity_type as EntityType | null) ?? "PF";
          setForm({
            name: data.name ?? "",
            slug: data.slug ?? "",
            whatsapp_number: data.whatsapp_number ?? "",
            logo_url: data.logo_url ?? "",
            entity_type: et,
            tax_id: legal.tax_id ? (et === "PF" ? maskCPF(legal.tax_id) : maskCNPJ(legal.tax_id)) : "",
            legal_name: legal.legal_name ?? "",
          });
        }
        setLoading(false);
      }).catch(() => { if (!cancelled) toast.error("Não foi possível carregar os dados da empresa."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [currentCompanyId, isOwner, legalDetails]);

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
    if (pErr || cErr) return toast.error("Não foi possível salvar as alterações.");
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

  const sideItems: { id: Section; label: string; icon: typeof User }[] = [
    { id: "perfil", label: "Perfil", icon: User },
    { id: "empresa", label: "Empresa", icon: Building2 },
    { id: "usuarios", label: "Usuários", icon: Users },
    { id: "exportar", label: "Exportar Dados", icon: FileDown },
    { id: "snapshots", label: "Snapshots", icon: Database },
    { id: "miniaturas", label: "Miniaturas", icon: Camera },
    { id: "seguranca", label: "Zona de Perigo", icon: Shield },
  ];

  return (
    <div className="flex min-h-[calc(100vh-4rem)] gap-0">
      {/* Sidebar */}
      <aside className="w-56 shrink-0 border-r border-border bg-background px-2 py-6">
        <nav className="flex flex-col gap-1">
          {sideItems.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setSection(id)}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition",
                section === id
                  ? "bg-primary/10 text-primary"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {label}
            </button>
          ))}
        </nav>
      </aside>

      {/* Content */}
      <main className="flex-1 overflow-auto px-6 py-6">
        <div className="mx-auto max-w-2xl">
          {section === "usuarios" && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-semibold">Usuários</h2>
                <p className="mt-1 text-sm text-muted-foreground">Gerencie membros, funções, permissões e convites da equipe.</p>
              </div>
              <Link
                to="/app/$slug/team"
                params={{ slug }}
                className="flex items-center gap-3 rounded-xl border border-border bg-background p-4 transition hover:border-primary/50 hover:bg-accent/40"
              >
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                  <Users className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="font-medium">Ir para Usuários</p>
                  <p className="text-xs text-muted-foreground">Membros, cargos, lista de permissões e convites pendentes.</p>
                </div>
              </Link>
            </div>
          )}

          {section === "perfil" && (
            <form onSubmit={save} className="space-y-6">
              <div>
                <h2 className="text-xl font-semibold">Perfil</h2>
                <p className="mt-1 text-sm text-muted-foreground">Dados do proprietário da conta.</p>
              </div>

              {!isGoogleUser && (
                <div className="space-y-1.5">
                  <Label>Foto de perfil</Label>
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
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="ownerName">Nome completo</Label>
                <Input id="ownerName" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} required />
                {isGoogleUser && <p className="text-xs text-muted-foreground">Substitui o nome vindo da conta Google.</p>}
              </div>

              <div className="flex justify-end border-t pt-4">
                <Button type="submit" disabled={busy} className="gap-2">
                  <Save className="h-4 w-4" /> {busy ? "Salvando..." : "Salvar"}
                </Button>
              </div>
            </form>
          )}

          {section === "empresa" && (
            <form onSubmit={save} className="space-y-6">
              <div>
                <h2 className="text-xl font-semibold">Empresa</h2>
                <p className="mt-1 text-sm text-muted-foreground">Dados fiscais e identificação do negócio.</p>
              </div>

              <div className="space-y-1.5">
                <Label>Tipo de pessoa</Label>
                <div className="grid grid-cols-2 gap-2">
                  {(["PF", "PJ"] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, entity_type: t, tax_id: "" }))}
                      className={cn(
                        "h-10 rounded-md border text-sm font-medium transition",
                        form.entity_type === t
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-background text-muted-foreground hover:bg-accent",
                      )}
                    >
                      {t === "PF" ? "Pessoa Física" : "Pessoa Jurídica"}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>{form.entity_type === "PF" ? "CPF" : "CNPJ"}</Label>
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
              </div>

              {form.entity_type === "PJ" && (
                <div className="space-y-1.5">
                  <Label htmlFor="legalName">Razão social</Label>
                  <Input id="legalName" value={form.legal_name} onChange={update("legal_name")} required />
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="name">Nome fantasia</Label>
                <Input id="name" value={form.name} onChange={update("name")} required />
                <p className="text-xs text-muted-foreground">Aparece como nome do negócio no menu lateral.</p>
              </div>

              <div className="space-y-1.5">
                <Label>URL da loja</Label>
                <div className="flex overflow-hidden rounded-md border border-input">
                  <span className="flex items-center bg-muted px-3 text-sm text-muted-foreground">/store/</span>
                  <input
                    value={form.slug}
                    onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") }))}
                    className="flex-1 bg-background px-3 py-2 text-sm outline-none"
                    placeholder="minha-loja"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="whatsapp">WhatsApp da loja</Label>
                <Input id="whatsapp" value={form.whatsapp_number} onChange={update("whatsapp_number")} placeholder="(11) 99999-9999" />
                <p className="text-xs text-muted-foreground">Usado nos pedidos e na loja pública.</p>
              </div>

              <div className="space-y-1.5">
                <Label>Logo</Label>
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
                <p className="text-xs text-muted-foreground">PNG ou JPG. A imagem é redimensionada automaticamente.</p>
              </div>

              <div className="flex items-center justify-between border-t pt-4">
                <p className="text-xs text-muted-foreground">Slug atual: <span className="font-mono">/{slug}</span></p>
                <Button type="submit" disabled={busy} className="gap-2">
                  <Save className="h-4 w-4" /> {busy ? "Salvando..." : "Salvar"}
                </Button>
              </div>
            </form>
          )}

          {section === "exportar" && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-semibold">Exportar Dados</h2>
                <p className="mt-1 text-sm text-muted-foreground">Baixe seus dados em CSV a qualquer momento.</p>
              </div>
              <DataExport companyId={currentCompanyId} />
            </div>
          )}

          {section === "snapshots" && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-semibold">Snapshots do Catálogo</h2>
                <p className="mt-1 text-sm text-muted-foreground">Cópias completas do catálogo para restauração em caso de erro.</p>
              </div>
              <CatalogSnapshots companyId={currentCompanyId} />
            </div>
          )}

          {section === "miniaturas" && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-semibold">Miniaturas dos produtos</h2>
                <p className="mt-1 text-sm text-muted-foreground">Gere miniaturas para produtos antigos, em lotes controlados por você.</p>
              </div>
              <ThumbnailManager companyId={currentCompanyId} companyName={form.name || slug} />
            </div>
          )}

          {section === "seguranca" && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-semibold">Zona de Perigo</h2>
                <p className="mt-1 text-sm text-muted-foreground">Ações irreversíveis.</p>
              </div>
              <DangerZone />
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

/* ── Sub-components ───────────────────────────────────── */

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
      if (!res.csv || res.count === 0) { toast.info("Nada para exportar ainda."); return; }
      const blob = new Blob([res.csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = res.filename;
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
      toast.success(`${res.count} registro(s) exportado(s).`);
    } catch (err) { toast.error(err instanceof Error ? err.message : "Falha ao exportar."); }
    finally { setBusy(null); }
  }

  return (
    <div className="rounded-xl border border-border bg-background p-4">
      <ul className="divide-y divide-border">
        {items.map((it) => (
          <li key={it.key} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-sm font-medium">{it.label}</p>
              <p className="truncate text-xs text-muted-foreground">{it.hint}</p>
            </div>
            <Button type="button" variant="outline" size="sm" className="shrink-0 gap-2" onClick={() => download(it.key)} disabled={busy !== null}>
              {busy === it.key ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              {busy === it.key ? "Gerando..." : "Baixar CSV"}
            </Button>
          </li>
        ))}
      </ul>
      <p className="mt-4 rounded-md bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
        Cópias adicionais são mantidas automaticamente pela infraestrutura.
      </p>
    </div>
  );
}

/* Snapshot sub-components */
type SnapshotRow = { id: string; created_at: string; product_count: number; byte_size: number; source: string; notes: string | null; storage_path: string };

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
  const downloadBackup = useServerFn(downloadCatalogSnapshot);
  const remove = useServerFn(deleteCatalogSnapshot);
  const create = useServerFn(createCatalogSnapshot);

  const refresh = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    try {
      const data = await list({ data: { company_id: companyId } });
      setRows(data as SnapshotRow[]);
    } catch (err) { toast.error(err instanceof Error ? err.message : "Falha ao listar snapshots."); }
    finally { setLoading(false); }
  }, [companyId, list]);

  useEffect(() => { refresh(); }, [refresh]);

  async function download(id: string) {
    if (!companyId) return;
    setBusyId(id);
    try {
      const res = await downloadBackup({ data: { company_id: companyId, snapshot_id: id } });
      const url = URL.createObjectURL(new Blob([res.content], { type: "application/json" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = res.filename;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (err) { toast.error(err instanceof Error ? err.message : "Falha ao gerar link."); }
    finally { setBusyId(null); }
  }

  async function del(id: string) {
    if (!companyId) return;
    if (!confirm("Excluir este snapshot?")) return;
    setBusyId(id);
    try {
      await remove({ data: { company_id: companyId, snapshot_id: id } });
      setRows((r) => r.filter((x) => x.id !== id));
      toast.success("Snapshot excluído.");
    } catch (err) { toast.error(err instanceof Error ? err.message : "Falha ao excluir."); }
    finally { setBusyId(null); }
  }

  async function createManual() {
    if (!companyId) return;
    setCreating(true);
    try {
      const snap = await create({ data: { company_id: companyId, source: "manual" } });
      toast.success(`Snapshot criado com ${snap.product_count} produto(s).`);
      await refresh();
    } catch (err) { toast.error(err instanceof Error ? err.message : "Falha ao criar snapshot."); }
    finally { setCreating(false); }
  }

  return (
    <div className="rounded-xl border border-border bg-background p-4">
      <div className="flex items-start justify-between gap-3 mb-4">
        <p className="text-sm text-muted-foreground">
          Uma cópia completa do seu catálogo é salva automaticamente antes de cada importação de planilha.
        </p>
        <Button type="button" variant="outline" size="sm" className="shrink-0 gap-2" onClick={createManual} disabled={creating || !companyId}>
          {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          {creating ? "Gerando..." : "Criar agora"}
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carregando…</div>
      ) : rows.length === 0 ? (
        <p className="rounded-md border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">Nenhum snapshot ainda.</p>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-sm font-medium">{new Date(r.created_at).toLocaleString("pt-BR")}
                  <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">{r.source}</span>
                </p>
                <p className="truncate text-xs text-muted-foreground">{r.product_count} produto(s) · {formatBytes(r.byte_size)}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" className="gap-2" onClick={() => setRestoreTarget(r)} disabled={busyId === r.id}>
                  <RotateCcw className="h-4 w-4" /> Restaurar
                </Button>
                <Button type="button" variant="outline" size="sm" className="gap-2" onClick={() => download(r.id)} disabled={busyId === r.id}>
                  {busyId === r.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Baixar
                </Button>
                <Button type="button" variant="ghost" size="sm" className="gap-2 text-destructive hover:text-destructive" onClick={() => del(r.id)} disabled={busyId === r.id}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <p className="mt-4 rounded-md bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
        Snapshots com mais de 30 dias são removidos automaticamente.
      </p>

      <RestoreHistory companyId={companyId} />

      <RestoreDialog snapshot={restoreTarget} companyId={companyId} onClose={() => setRestoreTarget(null)} onDone={() => { setRestoreTarget(null); refresh(); }} />
    </div>
  );
}

type RestoreLogRow = { id: string; created_at: string; fields: string[]; recreate_missing: boolean; updated_count: number; created_count: number; error_count: number; snapshot_id: string | null; safety_snapshot_id: string | null; restored_by: string | null };

const FIELD_LABEL: Record<string, string> = { name: "nome", description: "descrição", price: "preço", cost_price: "custo", stock: "estoque", image_url: "imagem", category: "categoria", unit: "unidade", barcode: "código de barras", weight: "peso" };

function RestoreHistory({ companyId }: { companyId: string | null }) {
  const [rows, setRows] = useState<RestoreLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [undoingId, setUndoingId] = useState<string | null>(null);
  const list = useServerFn(listCatalogRestoreLog);
  const restore = useServerFn(restoreCatalogSnapshot);

  const load = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    try { const d = await list({ data: { company_id: companyId } }); setRows(d as RestoreLogRow[]); }
    catch { setRows([]); }
    finally { setLoading(false); }
  }, [companyId, list]);

  useEffect(() => { load(); }, [load]);

  async function undo(r: RestoreLogRow) {
    if (!companyId || !r.safety_snapshot_id) return;
    if (!confirm("Desfazer esta restauração?")) return;
    setUndoingId(r.id);
    try {
      const res = await restore({ data: { company_id: companyId, snapshot_id: r.safety_snapshot_id, fields: r.fields as RestorableField[], recreate_missing: false } });
      toast.success(`Restauração desfeita: ${res.updated} produto(s) atualizados.`);
      await load();
    } catch (err) { toast.error(err instanceof Error ? err.message : "Falha ao desfazer."); }
    finally { setUndoingId(null); }
  }

  if (loading || rows.length === 0) return null;

  return (
    <div className="mt-6 border-t border-border pt-4">
      <h3 className="text-sm font-semibold">Histórico de restaurações</h3>
      <ul className="mt-2 divide-y divide-border">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-col gap-2 py-2 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <span className="font-medium text-foreground">{new Date(r.created_at).toLocaleString("pt-BR")}</span>
              {" · "}{r.updated_count} atualizados{r.created_count > 0 ? ` · ${r.created_count} recriados` : ""}{r.error_count > 0 ? ` · ${r.error_count} erros` : ""}
              <div className="truncate">Campos: {r.fields.map((f) => FIELD_LABEL[f] ?? f).join(", ") || "—"}</div>
            </div>
            {r.safety_snapshot_id ? (
              <Button type="button" variant="outline" size="sm" className="shrink-0 gap-2" onClick={() => undo(r)} disabled={undoingId === r.id}>
                {undoingId === r.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />} Desfazer
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

type RestorePreview = { snapshot_created_at: string; total_in_snapshot: number; matching_current: number; missing_in_current: number; missing_sample: string[] };

function RestoreDialog({ snapshot, companyId, onClose, onDone }: { snapshot: SnapshotRow | null; companyId: string | null; onClose: () => void; onDone: () => void }) {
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
    if (!open || !snapshot || !companyId) { setData(null); setSelected(new Set(["image_url"])); setRecreate(false); setConfirmText(""); return; }
    setLoading(true);
    preview({ data: { company_id: companyId, snapshot_id: snapshot.id } })
      .then((res) => setData(res as RestorePreview))
      .catch((err) => toast.error(err instanceof Error ? err.message : "Falha ao ler snapshot."))
      .finally(() => setLoading(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, snapshot?.id, companyId]);

  function toggle(f: RestorableField) {
    setSelected((s) => { const n = new Set(s); if (n.has(f)) n.delete(f); else n.add(f); return n; });
  }

  const fieldLabels: Record<RestorableField, string> = { name: "Nome", description: "Descrição", price: "Preço", cost_price: "Custo", stock: "Estoque", image_url: "Imagem", category: "Categoria", unit: "Unidade", barcode: "Código de barras", weight: "Peso" };

  async function handleRestore() {
    if (!snapshot || !companyId) return;
    if (selected.size === 0) { toast.error("Selecione ao menos um campo."); return; }
    if (confirmText.trim().toUpperCase() !== "RESTAURAR") { toast.error('Digite "RESTAURAR" para confirmar.'); return; }
    setBusy(true);
    try {
      const res = await restore({ data: { company_id: companyId, snapshot_id: snapshot.id, fields: Array.from(selected), recreate_missing: recreate } });
      const msg = `${res.updated} atualizado(s)` + (res.created > 0 ? ` · ${res.created} recriado(s)` : "") + (res.error_count > 0 ? ` · ${res.error_count} erro(s)` : "");
      if (res.error_count > 0) toast.warning(msg); else toast.success(msg);
      onDone();
    } catch (err) { toast.error(err instanceof Error ? err.message : "Falha ao restaurar."); }
    finally { setBusy(false); }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Restaurar snapshot</DialogTitle>
          <DialogDescription>{snapshot ? new Date(snapshot.created_at).toLocaleString("pt-BR") + ` · ${snapshot.product_count} produto(s)` : ""}</DialogDescription>
        </DialogHeader>

        {loading || !data ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Lendo snapshot…</div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-md border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
              <p><strong className="text-foreground">{data.matching_current}</strong> SKU(s) do snapshot ainda existem — serão atualizados.</p>
              {data.missing_in_current > 0 && <p className="mt-1"><strong className="text-foreground">{data.missing_in_current}</strong> SKU(s) não existem mais.</p>}
            </div>

            <div>
              <p className="mb-2 text-sm font-medium">Campos para restaurar</p>
              <div className="grid grid-cols-2 gap-2">
                {RESTORABLE_FIELDS.map((f) => (
                  <label key={f} className="flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-2 text-sm hover:bg-muted/40">
                    <Checkbox checked={selected.has(f)} onCheckedChange={() => toggle(f)} /><span>{fieldLabels[f]}</span>
                  </label>
                ))}
              </div>
            </div>

            {data.missing_in_current > 0 && (
              <label className="flex cursor-pointer items-start gap-2 rounded-md border border-border p-3 text-sm hover:bg-muted/40">
                <Checkbox checked={recreate} onCheckedChange={(v) => setRecreate(v === true)} className="mt-0.5" />
                <span><span className="font-medium">Recriar {data.missing_in_current} SKU(s) ausentes</span><span className="mt-0.5 block text-xs text-muted-foreground">Insere de volta produtos que foram excluídos.</span></span>
              </label>
            )}

            <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-xs">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div><p className="font-medium text-foreground">Antes de restaurar, criaremos um snapshot do estado atual.</p><p className="mt-1 text-muted-foreground">Você pode voltar atrás.</p></div>
              </div>
            </div>

            <div>
              <Label htmlFor="restore-confirm" className="text-xs">Digite <span className="font-mono font-semibold">RESTAURAR</span> para confirmar</Label>
              <Input id="restore-confirm" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder="RESTAURAR" className="mt-1" />
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancelar</Button>
          <Button onClick={handleRestore} disabled={busy || loading || !data || selected.size === 0 || confirmText.trim().toUpperCase() !== "RESTAURAR"} className="gap-2">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
            {busy ? "Restaurando..." : "Restaurar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* Danger Zone */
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
    } catch (err) { toast.error(err instanceof Error ? err.message : "Falha ao excluir conta"); setBusy(false); }
  }

  return (
    <section className="rounded-2xl border border-destructive/40 bg-destructive/5 p-5">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 text-destructive" />
        <div className="flex-1">
          <h2 className="text-base font-semibold text-destructive">Excluir conta permanentemente</h2>
          <p className="mt-1 text-sm text-muted-foreground">Esta ação é <strong>irreversível</strong>. Todos os dados serão apagados.</p>
          <Button variant="destructive" className="mt-3 gap-2" onClick={() => setOpen(true)}><Trash2 className="h-4 w-4" /> Excluir minha conta</Button>
        </div>
      </div>

      <Dialog open={open} onOpenChange={(o) => { if (!busy) { setOpen(o); if (!o) setConfirmText(""); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-destructive">Excluir conta permanentemente</DialogTitle>
            <DialogDescription>Digite <strong>EXCLUIR</strong> para confirmar.</DialogDescription>
          </DialogHeader>
          <Input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder="EXCLUIR" autoFocus />
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>Cancelar</Button>
            <Button variant="destructive" onClick={handleDelete} disabled={busy || confirmText !== "EXCLUIR"}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Excluir definitivamente
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
