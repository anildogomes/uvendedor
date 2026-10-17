import { useEffect, useMemo, useState, type FormEvent } from "react";
import { CheckCircle2, Loader2, Plus, Send, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { InviteShare } from "@/components/invite-share";
import {
  TEAM_PERMISSIONS, functionToDb, functionUsesPermissions,
  type FunctionChoice, type InviteRow, type RoleChoice,
} from "@/lib/team-invites";

export interface TeamInviteDialogProps {
  companyId: string;
  companyName: string;
  onClose: () => void;
  onCreated: () => Promise<void>;
}

const BASE: ReadonlyArray<{ choice: RoleChoice; label: string }> = [
  { choice: "SELLER", label: "Vendedor" },
  { choice: "MANAGER", label: "Gerente" },
  { choice: "OWNER", label: "Proprietário" },
];

const sameFn = (a: FunctionChoice | null, b: FunctionChoice) =>
  !!a && a.kind === b.kind && (a.kind === "base" ? a.choice === (b as typeof a).choice : a.name.toLowerCase() === (b as typeof a).name.toLowerCase());

export function TeamInviteDialog({ companyId, companyName, onClose, onCreated }: TeamInviteDialogProps) {
  const [email, setEmail] = useState("");
  const [fn, setFn] = useState<FunctionChoice | null>(null);
  const [customNames, setCustomNames] = useState<string[]>([]);
  const [newName, setNewName] = useState("");
  const [creatingFn, setCreatingFn] = useState(false);
  const [allowed, setAllowed] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<InviteRow | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Funções já criadas = nomes de cargo usados por membros e convites desta empresa.
  useEffect(() => {
    let alive = true;
    Promise.all([
      supabase.from("memberships").select("job_title").eq("company_id", companyId).not("job_title", "is", null),
      supabase.from("invites").select("job_title").eq("company_id", companyId).not("job_title", "is", null),
    ]).then(([m, i]) => {
      if (!alive) return;
      const names = new Map<string, string>();
      [...(m.data ?? []), ...(i.data ?? [])].forEach((r) => {
        const n = r.job_title?.trim();
        if (n && !BASE.some((b) => b.label.toLowerCase() === n.toLowerCase())) names.set(n.toLowerCase(), n);
      });
      setCustomNames([...names.values()].sort((a, b) => a.localeCompare(b, "pt-BR")));
    });
    return () => { alive = false; };
  }, [companyId]);

  const showPerms = useMemo(() => !!fn && functionUsesPermissions(fn), [fn]);

  const pick = (next: FunctionChoice) => { setFn(next); setAllowed(new Set()); setError(null); };

  const addCustom = () => {
    const name = newName.trim().slice(0, 60);
    if (!name) return;
    if (!customNames.some((n) => n.toLowerCase() === name.toLowerCase())) setCustomNames((l) => [...l, name]);
    pick({ kind: "custom", name });
    setNewName("");
    setCreatingFn(false);
  };

  const togglePerm = (key: string, on: boolean) =>
    setAllowed((s) => { const n = new Set(s); if (on) n.add(key); else n.delete(key); return n; });

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (!fn) { setError("Escolha a função da pessoa."); return; }
    setBusy(true);
    setError(null);
    try {
      const { data, error: saveError } = await supabase.from("invites").insert({
        email: email.toLowerCase().trim(), company_id: companyId,
        ...functionToDb(fn),
        permissions: showPerms ? [...allowed] : [],
        token: crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, ""), status: "PENDING",
      }).select("id, email, role, is_manager, job_title, token, status, created_at, expires_at").single();
      if (saveError) throw saveError;
      if (!data) throw new Error("Convite não retornado");
      setCreated(data);
      toast.success("Convite criado");
      await onCreated();
    } catch {
      setError("Não foi possível criar o convite. Confira os dados e tente novamente.");
    } finally {
      setBusy(false);
    }
  };

  const chip = (active: boolean) => cn(
    "rounded-full border px-3 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
    active ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted",
  );

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" onEscapeKeyDown={(e) => { if (busy) e.preventDefault(); }} onInteractOutside={(e) => { if (busy) e.preventDefault(); }}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">{created ? <CheckCircle2 className="h-5 w-5 text-primary" /> : <Send className="h-5 w-5 text-primary" />}{created ? "Convite criado" : "Convidar pessoa"}</DialogTitle>
          <DialogDescription>{companyName}</DialogDescription>
        </DialogHeader>
        {created ? (
          <>
            <InviteShare invite={created} companyName={companyName} />
            <DialogFooter><Button onClick={onClose}>Concluir</Button></DialogFooter>
          </>
        ) : (
          <form onSubmit={submit} className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="invite-email">E-mail da pessoa</Label>
              <Input id="invite-email" type="email" autoComplete="email" placeholder="nome@empresa.com" value={email} onChange={(e) => setEmail(e.target.value)} required disabled={busy} autoFocus />
            </div>

            <div className="space-y-2">
              <Label>Função</Label>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Função">
                {BASE.map((b) => {
                  const v: FunctionChoice = { kind: "base", choice: b.choice };
                  return <button key={b.choice} type="button" role="radio" aria-checked={sameFn(fn, v)} disabled={busy} className={chip(sameFn(fn, v))} onClick={() => pick(v)}>{b.label}</button>;
                })}
                {customNames.map((n) => {
                  const v: FunctionChoice = { kind: "custom", name: n };
                  return <button key={n} type="button" role="radio" aria-checked={sameFn(fn, v)} disabled={busy} className={chip(sameFn(fn, v))} onClick={() => pick(v)}>{n}</button>;
                })}
                {!creatingFn && (
                  <button type="button" disabled={busy} className={cn(chip(false), "inline-flex items-center gap-1 border-dashed text-primary")} onClick={() => setCreatingFn(true)}>
                    <Plus className="h-3.5 w-3.5" /> Nova função
                  </button>
                )}
              </div>
              {creatingFn && (
                <div className="flex gap-2">
                  <Input autoFocus maxLength={60} placeholder="Ex.: Estoquista, Estagiário, Autônomo" value={newName} onChange={(e) => setNewName(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustom(); } if (e.key === "Escape") { e.stopPropagation(); setCreatingFn(false); } }} />
                  <Button type="button" onClick={addCustom} disabled={!newName.trim()}>Criar</Button>
                  <Button type="button" variant="ghost" onClick={() => { setCreatingFn(false); setNewName(""); }}>Cancelar</Button>
                </div>
              )}
            </div>

            {fn && !showPerms && (
              <p className="rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">
                {fn.kind === "base" && fn.choice === "MANAGER" ? "Gerente" : "Proprietário"} tem acesso total ao CRM — não há permissões a liberar.
              </p>
            )}

            {showPerms && (
              <div className="rounded-lg border">
                <div className="flex items-center justify-between gap-2 border-b p-3">
                  <p className="flex items-center gap-2 text-sm font-medium"><ShieldCheck className="h-4 w-4 text-primary" /> Lista de Permissão</p>
                  <span className="text-xs text-muted-foreground">{allowed.size} de {TEAM_PERMISSIONS.length} liberadas</span>
                </div>
                <p className="px-3 pt-2 text-xs text-muted-foreground">Tudo começa bloqueado. Libere apenas o que esta pessoa precisa.</p>
                <div className="divide-y px-3">
                  {TEAM_PERMISSIONS.map((p) => (
                    <label key={p.key} className="flex cursor-pointer items-center justify-between gap-3 py-2.5">
                      <span className="text-sm">{p.label}</span>
                      <Switch checked={allowed.has(p.key)} onCheckedChange={(v) => togglePerm(p.key, v)} disabled={busy} aria-label={p.label} />
                    </label>
                  ))}
                </div>
              </div>
            )}

            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancelar</Button>
              <Button type="submit" disabled={busy || !fn}>{busy ? <Loader2 className="animate-spin" /> : <Send />}{busy ? "Salvando…" : "Salvar e enviar"}</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
