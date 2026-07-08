import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import {
  Building2,
  Users,
  TrendingUp,
  Store,
  Search,
  ExternalLink,
  Copy,
  ArrowLeft,
  LogOut,
  Shield,
  Trash2,
  Loader2,
} from "lucide-react";
import { ProtectedRoute } from "@/components/protected-route";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cleanupOrphanProductImages } from "@/lib/admin-cleanup-orphan-images.functions";

export const Route = createFileRoute("/admin")({
  head: () => ({ meta: [{ title: "Admin SaaS — Uvendedor" }] }),
  component: () => (
    <ProtectedRoute roles={["admin"]}>
      <AdminPage />
    </ProtectedRoute>
  ),
});

interface Company {
  id: string;
  name: string;
  slug: string;
  whatsapp_number: string | null;
  created_at: string;
}
interface Membership {
  id: string;
  company_id: string;
  role: string;
  status: string;
}

function AdminPage() {
  const { profile, signOut } = useAuth();
  const [companies, setCompanies] = useState<Company[]>([]);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [cleanupBusy, setCleanupBusy] = useState(false);
  const runCleanup = useServerFn(cleanupOrphanProductImages);

  const handleCleanup = async () => {
    if (!confirm("Remover todos os arquivos órfãos do bucket product-images? Esta ação é irreversível.")) return;
    setCleanupBusy(true);
    try {
      const res = await runCleanup();
      toast.success(`Limpeza concluída: ${res.deleted} de ${res.scanned} arquivos removidos (${res.orphans} órfãos).`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha na limpeza");
    } finally {
      setCleanupBusy(false);
    }
  };

  useEffect(() => {
    Promise.all([
      supabase
        .from("companies")
        .select("id, name, slug, whatsapp_number, created_at")
        .order("created_at", { ascending: false }),
      supabase.from("memberships").select("id, company_id, role, status").eq("status", "ACTIVE"),
    ]).then(([c, m]) => {
      setCompanies((c.data as Company[]) ?? []);
      setMemberships((m.data as Membership[]) ?? []);
      setLoading(false);
    });
  }, []);

  const stats = useMemo(() => {
    const now = Date.now();
    const thirtyDays = 1000 * 60 * 60 * 24 * 30;
    const newCompanies = companies.filter((c) => now - new Date(c.created_at).getTime() < thirtyDays).length;
    return {
      total: companies.length,
      users: memberships.length,
      sellers: memberships.filter((m) => m.role === "SELLER").length,
      newCompanies,
    };
  }, [companies, memberships]);

  const usersByCompany = useMemo(() => {
    const m = new Map<string, number>();
    memberships.forEach((x) => m.set(x.company_id, (m.get(x.company_id) ?? 0) + 1));
    return m;
  }, [memberships]);

  const filtered = useMemo(() => {
    if (!query.trim()) return companies;
    const q = query.toLowerCase();
    return companies.filter(
      (c) => c.name.toLowerCase().includes(q) || c.slug.toLowerCase().includes(q),
    );
  }, [companies, query]);

  const copyLink = (slug: string) => {
    const url = `${window.location.origin}/store/${slug}`;
    navigator.clipboard.writeText(url);
    toast.success("Link copiado");
  };

  return (
    <div className="min-h-screen bg-muted/30">
      <header className="sticky top-0 z-10 border-b bg-background/80 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wider text-primary">Admin SaaS</p>
              <h1 className="text-sm font-semibold leading-tight">Uvendedor — Painel de Assinantes</h1>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden text-xs text-muted-foreground sm:inline">{profile?.email}</span>
            <Link to="/dashboard">
              <Button variant="ghost" size="sm" className="gap-1.5">
                <ArrowLeft className="h-4 w-4" /> Painel
              </Button>
            </Link>
            <Button variant="outline" size="sm" className="gap-1.5" onClick={handleCleanup} disabled={cleanupBusy} title="Remove imagens sem produto vivo do bucket product-images">
              {cleanupBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              Limpar imagens órfãs
            </Button>
            <Button variant="outline" size="sm" className="gap-1.5" onClick={signOut}>
              <LogOut className="h-4 w-4" /> Sair
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-6 py-8">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Visão geral</h2>
          <p className="text-sm text-muted-foreground">Monitore e gerencie todas as empresas assinantes do SaaS.</p>
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard icon={Building2} label="Empresas ativas" value={stats.total} hint="Total de assinantes" />
          <StatCard icon={TrendingUp} label="Novas (30 dias)" value={stats.newCompanies} hint="Crescimento recente" accent />
          <StatCard icon={Users} label="Vínculos ativos" value={stats.users} hint="Usuários x empresas" />
          <StatCard icon={Store} label="Vendedores" value={stats.sellers} hint="Equipes ativas" />
        </div>

        <div className="mt-8 rounded-xl border bg-card shadow-sm">
          <div className="flex flex-col gap-3 border-b p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="font-semibold">Assinantes</h3>
              <p className="text-xs text-muted-foreground">{filtered.length} de {companies.length} empresa(s)</p>
            </div>
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar por nome ou slug..."
                className="pl-9"
              />
            </div>
          </div>

          {loading ? (
            <div className="space-y-2 p-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-14 animate-pulse rounded-md bg-muted" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <Building2 className="h-10 w-10 text-muted-foreground/50" />
              <p className="mt-3 text-sm font-medium">Nenhuma empresa encontrada</p>
              <p className="text-xs text-muted-foreground">
                {query ? "Tente outro termo de busca." : "Aguarde novos cadastros ou convide assinantes."}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-medium">Empresa</th>
                    <th className="px-4 py-3 font-medium">Loja</th>
                    <th className="px-4 py-3 font-medium">WhatsApp</th>
                    <th className="px-4 py-3 font-medium">Usuários</th>
                    <th className="px-4 py-3 font-medium">Cadastrada</th>
                    <th className="px-4 py-3 text-right font-medium">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((c) => {
                    const count = usersByCompany.get(c.id) ?? 0;
                    const initials = c.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();
                    return (
                      <tr key={c.id} className="border-t transition-colors hover:bg-muted/30">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-primary/10 text-xs font-semibold text-primary">
                              {initials || "?"}
                            </div>
                            <div>
                              <p className="font-medium">{c.name}</p>
                              <p className="text-xs text-muted-foreground">/{c.slug}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant="secondary" className="font-mono text-xs">
                            uvendedor.app/{c.slug}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">{c.whatsapp_number || "—"}</td>
                        <td className="px-4 py-3">
                          <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                            <Users className="h-3 w-3" /> {count}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">
                          {new Date(c.created_at).toLocaleDateString("pt-BR")}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex justify-end gap-1">
                            <Button variant="ghost" size="sm" onClick={() => copyLink(c.slug)} title="Copiar link">
                              <Copy className="h-4 w-4" />
                            </Button>
                            <Link to="/store/$slug" params={{ slug: c.slug }}>
                              <Button variant="ghost" size="sm" title="Abrir loja">
                                <ExternalLink className="h-4 w-4" />
                              </Button>
                            </Link>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

function StatCard({
  icon: Icon, label, value, hint, accent,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string; value: number; hint: string; accent?: boolean;
}) {
  return (
    <div className={`rounded-xl border bg-card p-5 shadow-sm ${accent ? "ring-1 ring-primary/30" : ""}`}>
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{label}</p>
        <div className={`flex h-8 w-8 items-center justify-center rounded-md ${accent ? "bg-primary text-primary-foreground" : "bg-primary/10 text-primary"}`}>
          <Icon className="h-4 w-4" />
        </div>
      </div>
      <p className="mt-3 text-3xl font-bold tracking-tight">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}
