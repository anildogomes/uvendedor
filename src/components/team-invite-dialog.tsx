import { useState, type FormEvent } from "react";
import { CheckCircle2, Loader2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { InviteShare } from "@/components/invite-share";
import { choiceToDb, type InviteRow, type RoleChoice } from "@/lib/team-invites";

export interface TeamInviteDialogProps {
  companyId: string;
  companyName: string;
  onClose: () => void;
  onCreated: () => Promise<void>;
}

export function TeamInviteDialog({ companyId, companyName, onClose, onCreated }: TeamInviteDialogProps) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<RoleChoice>("SELLER");
  const [jobTitle, setJobTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<InviteRow | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { data, error: saveError } = await supabase.from("invites").insert({
        email: email.toLowerCase().trim(), company_id: companyId,
        ...choiceToDb(role), job_title: jobTitle.trim().slice(0, 60) || null,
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

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" onEscapeKeyDown={(event) => { if (busy) event.preventDefault(); }} onInteractOutside={(event) => { if (busy) event.preventDefault(); }}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">{created ? <CheckCircle2 className="h-5 w-5 text-primary" /> : <UserPlus className="h-5 w-5 text-primary" />}{created ? "Convite criado" : "Convidar pessoa"}</DialogTitle>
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
              <Input id="invite-email" type="email" autoComplete="email" placeholder="nome@empresa.com" value={email} onChange={(event) => setEmail(event.target.value)} required disabled={busy} autoFocus />
            </div>
            <div className="space-y-2">
              <Label htmlFor="invite-role">Papel</Label>
              <Select value={role} disabled={busy} onValueChange={(value) => { if (value === "SELLER" || value === "MANAGER" || value === "OWNER") setRole(value); }}>
                <SelectTrigger id="invite-role"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="SELLER">Vendedor</SelectItem>
                  <SelectItem value="MANAGER">Gerente</SelectItem>
                  <SelectItem value="OWNER">Proprietário</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="invite-job">Nome do cargo <span className="font-normal text-muted-foreground">(opcional)</span></Label>
              <Input id="invite-job" maxLength={60} placeholder="Ex.: Gerente comercial, Estagiária" value={jobTitle} onChange={(event) => setJobTitle(event.target.value)} disabled={busy} />
            </div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancelar</Button>
              <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <UserPlus />}{busy ? "Criando…" : "Criar convite"}</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}