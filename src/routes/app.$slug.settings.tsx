import { createFileRoute, Link, useNavigate, useParams } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { toast } from "sonner";
import {
  Activity, AlertTriangle, Building2, Camera, ChevronRight, Image as ImageIcon, Loader2,
  MessageCircle, Save, Shield, Trash2, Upload, User, Users, X,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { useServerFn } from "@tanstack/react-start";
import { deleteMyAccount } from "@/lib/account.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { getCompanyLegalDetails } from "@/lib/commercial-options.functions";

const SECTION_IDS: Section[] = ["perfil", "empresa", "usuarios", "seguranca"];

export const Route = createFileRoute("/app/$slug/settings")({
  validateSearch: (search: Record<string, unknown>): { secao?: Section } => {
    const value = search.secao;
    return typeof value === "string" && (SECTION_IDS as string[]).includes(value)
      ? { secao: value as Section }
      : {};
  },
  head: () => ({ meta: [
    { title: "Configurações — Uvendedor" },
    { name: "description", content: "Gerencie os dados da empresa e as configurações do Uvendedor." },
    { property: "og:title", content: "Configurações — Uvendedor" },
    { property: "og:description", content: "Dados da empresa e configurações protegidas no Uvendedor." },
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
type Section = "perfil" | "empresa" | "usuarios" | "seguranca";

type CompanyForm = {
  name: string;
  slug: string;
  whatsapp_number: string;
  logo_url: string;
  entity_type: EntityType;
  tax_id: string;
  legal_name: string;
};

const EMPTY_COMPANY: CompanyForm = {
  name: "",
  slug: "",
  whatsapp_number: "",
  logo_url: "",
  entity_type: "PF",
  tax_id: "",
  legal_name: "",
};

const SECTION_META: { id: Section; label: string; icon: typeof User; hint: string }[] = [
  { id: "perfil", label: "Perfil", icon: User, hint: "Seus dados e sua foto" },
  { id: "empresa", label: "Empresa", icon: Building2, hint: "Dados fiscais e loja" },
  { id: "usuarios", label: "Usuários", icon: Users, hint: "Equipe, permissões e auditoria" },
  { id: "seguranca", label: "Segurança", icon: Shield, hint: "Zona de perigo" },
];

function SettingsPage() {
  const { slug } = useParams({ from: "/app/$slug/settings" });
  const navigate = useNavigate();
  const { currentCompanyId, isOwner, profile, user, refresh } = useAuth();
  const legalDetails = useServerFn(getCompanyLegalDetails);
  const search = Route.useSearch();
  const [section, setSection] = useState<Section>(search.secao ?? "perfil");

  useEffect(() => {
    if (search.secao) setSection(search.secao);
  }, [search.secao]);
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
  const [baselineOwnerName, setBaselineOwnerName] = useState("");
  const [form, setForm] = useState<CompanyForm>(EMPTY_COMPANY);
  const [baseline, setBaseline] = useState<CompanyForm>(EMPTY_COMPANY);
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
          const next: CompanyForm = {
            name: data.name ?? "",
            slug: data.slug ?? "",
            whatsapp_number: data.whatsapp_number ?? "",
            logo_url: data.logo_url ?? "",
            entity_type: et,
            tax_id: legal.tax_id ? (et === "PF" ? maskCPF(legal.tax_id) : maskCNPJ(legal.tax_id)) : "",
            legal_name: legal.legal_name ?? "",
          };
          setForm(next);
          setBaseline(next);
        }
        setLoading(false);
      }).catch(() => { if (!cancelled) toast.error("Não foi possível carregar os dados da empresa."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [currentCompanyId, isOwner, legalDetails]);

  useEffect(() => {
    setOwnerName(profile?.name ?? "");
    setBaselineOwnerName(profile?.name ?? "");
  }, [profile?.name]);

  const update = (k: keyof CompanyForm) => (e: ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const profileDirty = ownerName.trim() !== baselineOwnerName.trim();
  const companyDirty = useMemo(
    () => (Object.keys(form) as (keyof CompanyForm)[]).some((k) => form[k] !== baseline[k]),
    [form, baseline],
  );
  const dirty = profileDirty || companyDirty;

  const onPickLogo = async (e: ChangeEvent<HTMLInputElement>) => {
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

  const onPickAvatar = async (e: ChangeEvent<HTMLInputElement>) => {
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

  const saveProfile = async () => {
    if (!profile) return false;
    if (!ownerName.trim()) { toast.error("Informe o nome do proprietário"); return false; }
    const { error } = await supabase.from("profiles").update({ name: ownerName.trim() }).eq("id", profile.id);
    if (error) { toast.error("Não foi possível salvar as alterações."); return false; }
    setBaselineOwnerName(ownerName.trim());
    return true;
  };

  const saveCompany = async () => {
    if (!currentCompanyId) return false;
    const digits = onlyDigits(form.tax_id);
    if (digits && (form.entity_type === "PF" ? digits.length !== 11 : digits.length !== 14)) {
      toast.error(form.entity_type === "PF" ? "CPF inválido" : "CNPJ inválido");
      return false;
    }
    if (form.entity_type === "PJ" && !form.legal_name.trim()) {
      toast.error("Informe a razão social");
      return false;
    }
    if (!form.name.trim()) { toast.error("Informe o nome fantasia"); return false; }
    const { error } = await supabase.from("companies").update({
      name: form.name,
      slug: form.slug,
      whatsapp_number: form.whatsapp_number || null,
      logo_url: form.logo_url || null,
      entity_type: form.entity_type,
      tax_id: digits || null,
      legal_name: form.entity_type === "PJ" ? form.legal_name.trim() : null,
    }).eq("id", currentCompanyId);
    if (error) { toast.error("Não foi possível salvar as alterações."); return false; }
    setBaseline({ ...form });
    return true;
  };

  const handleSave = async () => {
    setBusy(true);
    let ok = true;
    try {
      if (profileDirty) ok = (await saveProfile()) && ok;
      if (companyDirty) ok = (await saveCompany()) && ok;
      if (!ok) return;
      toast.success("Alterações salvas");
      await refresh();
      if (form.slug && form.slug !== slug) {
        navigate({ to: "/app/$slug/settings", params: { slug: form.slug }, replace: true });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDiscard = () => {
    setOwnerName(baselineOwnerName);
    setForm({ ...baseline });
    toast.info("Alterações descartadas");
  };

  if (!isOwner) {
    return <div className="px-6 py-10 text-muted-foreground">Apenas o proprietário pode acessar as configurações.</div>;
  }
  if (loading) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6">
        <div className="h-7 w-48 animate-pulse rounded bg-muted" />
        <div className="mt-6 h-24 animate-pulse rounded-lg bg-muted" />
        <div className="mt-4 h-64 animate-pulse rounded-lg bg-muted" />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-32 pt-6 sm:px-6">
      <header className="mb-5">
        <h1 className="text-2xl font-semibold">Configurações</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Ajuste seu perfil, os dados da empresa e o acesso da equipe.
        </p>
      </header>

      {/* Navegação por seções */}
      <nav aria-label="Seções das configurações" className="mb-6">
        <div className="flex gap-2 overflow-x-auto pb-1">
          {SECTION_META.map(({ id, label, icon: Icon, hint }) => {
            const active = section === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setSection(id)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-w-max items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition",
                  active
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="leading-tight">
                  <span className="block">{label}</span>
                  <span className="hidden text-[11px] font-normal opacity-80 sm:block">{hint}</span>
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {section === "perfil" && (
        <section className="overflow-hidden rounded-lg border bg-card">
          <div className="border-b px-4 py-3">
            <h2 className="text-base font-semibold">Perfil do proprietário</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">Como você aparece para a equipe e nos pedidos.</p>
          </div>

          <div className="divide-y">
            {!isGoogleUser && (
              <div className="flex flex-col gap-4 px-4 py-4 sm:flex-row sm:items-center">
                <div className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-full border bg-muted/40">
                  {profile?.avatar_url ? (
                    <img src={profile.avatar_url} alt="Foto de perfil" className="h-full w-full object-cover" />
                  ) : (
                    <Camera className="h-7 w-7 text-muted-foreground" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">Foto de perfil</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">PNG ou JPG. A imagem é redimensionada automaticamente.</p>
                  <input ref={avatarRef} type="file" accept="image/*" className="hidden" onChange={onPickAvatar} />
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => avatarRef.current?.click()} disabled={avatarBusy} className="gap-2">
                      {avatarBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                      {avatarBusy ? "Enviando..." : profile?.avatar_url ? "Trocar foto" : "Adicionar foto"}
                    </Button>
                    {profile?.avatar_url && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="gap-2 text-muted-foreground"
                        onClick={async () => {
                          if (!profile) return;
                          setAvatarBusy(true);
                          const { error } = await supabase.from("profiles").update({ avatar_url: null }).eq("id", profile.id);
                          setAvatarBusy(false);
                          if (error) toast.error("Não foi possível remover a foto");
                          else { await refresh(); toast.success("Foto removida"); }
                        }}
                      >
                        <X className="h-4 w-4" /> Remover
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div className="px-4 py-4">
              <Label htmlFor="ownerName" className="text-sm font-medium">Nome completo</Label>
              <Input
                id="ownerName"
                className="mt-2"
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                placeholder="Seu nome completo"
              />
              {isGoogleUser ? (
                <p className="mt-1.5 text-xs text-muted-foreground">Substitui o nome vindo da conta Google.</p>
              ) : (
                <p className="mt-1.5 text-xs text-muted-foreground">Usado em pedidos, etiquetas e mensagens da equipe.</p>
              )}
            </div>

            <div className="flex items-center justify-between gap-4 px-4 py-4">
              <div className="min-w-0">
                <p className="text-sm font-medium">E-mail</p>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">{profile?.email ?? "—"}</p>
              </div>
              <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
                Gerenciado pelo login
              </span>
            </div>
          </div>
        </section>
      )}

      {section === "empresa" && (
        <section className="space-y-4">
          <div className="overflow-hidden rounded-lg border bg-card">
            <div className="border-b px-4 py-3">
              <h2 className="text-base font-semibold">Dados fiscais</h2>
              <p className="mt-0.5 text-sm text-muted-foreground">Emitidos nas notas e nos documentos do negócio.</p>
            </div>

            <div className="divide-y">
              <div className="px-4 py-4">
                <Label className="text-sm font-medium">Tipo de pessoa</Label>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {(["PF", "PJ"] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, entity_type: t, tax_id: "" }))}
                      aria-pressed={form.entity_type === t}
                      className={cn(
                        "h-10 rounded-lg border text-sm font-medium transition",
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

              <div className="px-4 py-4">
                <Label htmlFor="taxId" className="text-sm font-medium">{form.entity_type === "PF" ? "CPF" : "CNPJ"}</Label>
                <Input
                  id="taxId"
                  inputMode="numeric"
                  className="mt-2"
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
                <div className="px-4 py-4">
                  <Label htmlFor="legalName" className="text-sm font-medium">Razão social</Label>
                  <Input
                    id="legalName"
                    className="mt-2"
                    value={form.legal_name}
                    onChange={update("legal_name")}
                    placeholder="Razão social da empresa"
                  />
                </div>
              )}
            </div>
          </div>

          <div className="overflow-hidden rounded-lg border bg-card">
            <div className="border-b px-4 py-3">
              <h2 className="text-base font-semibold">Loja</h2>
              <p className="mt-0.5 text-sm text-muted-foreground">Como sua empresa aparece no sistema e para os clientes.</p>
            </div>

            <div className="divide-y">
              <div className="px-4 py-4">
                <Label htmlFor="name" className="text-sm font-medium">Nome fantasia</Label>
                <Input
                  id="name"
                  className="mt-2"
                  value={form.name}
                  onChange={update("name")}
                  placeholder="Nome exibido aos clientes"
                />
                <p className="mt-1.5 text-xs text-muted-foreground">Aparece como nome do negócio no menu lateral.</p>
              </div>

              <div className="px-4 py-4">
                <Label htmlFor="slug" className="text-sm font-medium">URL da loja</Label>
                <div className="mt-2 flex overflow-hidden rounded-md border border-input bg-background focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background">
                  <span className="flex items-center bg-muted px-3 text-sm text-muted-foreground">/store/</span>
                  <input
                    id="slug"
                    value={form.slug}
                    onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") }))}
                    className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm outline-none"
                    placeholder="minha-loja"
                  />
                </div>
                <p className="mt-1.5 text-xs text-muted-foreground">
                  Slug atual: <span className="font-mono">/{slug}</span>
                </p>
              </div>

              <div className="px-4 py-4">
                <Label htmlFor="whatsapp" className="text-sm font-medium">WhatsApp da loja</Label>
                <div className="relative mt-2">
                  <MessageCircle className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="whatsapp"
                    className="pl-9"
                    value={form.whatsapp_number}
                    onChange={update("whatsapp_number")}
                    placeholder="(11) 99999-9999"
                  />
                </div>
                <p className="mt-1.5 text-xs text-muted-foreground">Usado nos pedidos e na loja pública.</p>
              </div>

              <div className="flex flex-col gap-4 px-4 py-4 sm:flex-row sm:items-center">
                <div className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-lg border border-dashed bg-muted/30">
                  {form.logo_url ? (
                    <img src={form.logo_url} alt="Logo da empresa" className="h-full w-full object-contain p-1" />
                  ) : (
                    <ImageIcon className="h-6 w-6 text-muted-foreground" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">Logo da empresa</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">PNG ou JPG. A imagem é redimensionada automaticamente.</p>
                  <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={onPickLogo} />
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={uploading} className="gap-2">
                      {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                      {uploading ? "Processando..." : form.logo_url ? "Trocar logo" : "Enviar logo"}
                    </Button>
                    {form.logo_url && (
                      <Button type="button" variant="ghost" size="sm" className="gap-2 text-muted-foreground" onClick={() => setForm((f) => ({ ...f, logo_url: "" }))}>
                        <X className="h-4 w-4" /> Remover
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {section === "usuarios" && (
        <section className="overflow-hidden rounded-lg border bg-card">
          <div className="border-b px-4 py-3">
            <h2 className="text-base font-semibold">Usuários e equipe</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">Escolha o que deseja acessar: a equipe da empresa ou a auditoria de ações.</p>
          </div>
          <div className="grid gap-3 p-4 sm:grid-cols-2">
            <Link
              to="/app/$slug/team"
              params={{ slug }}
              className="flex items-start gap-3 rounded-lg border bg-background p-4 transition hover:border-primary/50 hover:bg-accent/40"
            >
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                <Users className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-medium">Usuários</p>
                <p className="text-xs text-muted-foreground">Gerencie membros, cargos, lista de permissões e convites.</p>
              </div>
              <ChevronRight className="mt-2 h-5 w-5 shrink-0 text-muted-foreground" />
            </Link>
            <Link
              to="/app/$slug/auditoria"
              params={{ slug }}
              className="flex items-start gap-3 rounded-lg border bg-background p-4 transition hover:border-primary/50 hover:bg-accent/40"
            >
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                <Activity className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-medium">Auditoria</p>
                <p className="text-xs text-muted-foreground">Veja quanto cada pessoa produziu e o que fez no sistema.</p>
              </div>
              <ChevronRight className="mt-2 h-5 w-5 shrink-0 text-muted-foreground" />
            </Link>
          </div>
        </section>
      )}

      {section === "seguranca" && (
        <section className="space-y-4">
          <div className="overflow-hidden rounded-lg border bg-card">
            <div className="border-b px-4 py-3">
              <h2 className="text-base font-semibold">Zona de perigo</h2>
              <p className="mt-0.5 text-sm text-muted-foreground">Ações irreversíveis que afetam toda a conta.</p>
            </div>
            <div className="p-4">
              <DangerZone />
            </div>
          </div>
        </section>
      )}

      {/* Barra de ação fixa */}
      <div
        className={cn(
          "fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 px-4 py-3 backdrop-blur transition-transform duration-200",
          "pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:left-auto md:right-0 md:w-full md:max-w-3xl md:border-l",
          dirty ? "translate-y-0" : "translate-y-full",
        )}
      >
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
          <p className="min-w-0 truncate text-sm text-muted-foreground">
            {dirty ? "Você tem alterações não salvas." : ""}
          </p>
          <div className="flex shrink-0 gap-2">
            <Button type="button" variant="ghost" onClick={handleDiscard} disabled={busy || !dirty}>
              Descartar
            </Button>
            <Button type="button" onClick={handleSave} disabled={busy || !dirty} className="gap-2">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {busy ? "Salvando..." : "Salvar alterações"}
            </Button>
          </div>
        </div>
      </div>
    </div>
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
      navigate({ to: "/login", replace: true });
    } catch (err) { toast.error(err instanceof Error ? err.message : "Falha ao excluir conta"); setBusy(false); }
  }

  return (
    <section className="rounded-lg border border-destructive/40 bg-destructive/5 p-4">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold text-destructive">Excluir conta permanentemente</h3>
          <p className="mt-1 text-sm text-muted-foreground">Esta ação é <strong>irreversível</strong>. Todos os dados serão apagados.</p>
          <Button variant="destructive" size="sm" className="mt-3 gap-2" onClick={() => setOpen(true)}>
            <Trash2 className="h-4 w-4" /> Excluir minha conta
          </Button>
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
