import { createFileRoute, Link, useNavigate, useParams } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Save, Upload, X, Trash2, Loader2, AlertTriangle,
  User, Building2, Shield, Users,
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

export const Route = createFileRoute("/app/$slug/settings")({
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
