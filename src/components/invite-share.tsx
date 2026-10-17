import { useState } from "react";
import { Check, Copy, Mail, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { roleLabel, type InviteRow } from "@/lib/team-invites";

export interface InviteShareProps {
  invite: InviteRow;
  companyName: string;
}

export function InviteShare({ invite, companyName }: InviteShareProps) {
  const [copied, setCopied] = useState(false);
  const url = `${window.location.origin}/invite?token=${invite.token}`;
  const message = `Olá! Você foi convidado para entrar em ${companyName} como ${roleLabel(invite)} no Uvendedor.\n\nAceite o convite: ${url}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast.success("Link do convite copiado");
    } catch {
      toast.error("Não foi possível copiar. Selecione o link para copiá-lo.");
    }
  };

  return (
    <div className="space-y-5">
      <div className="space-y-1 border-b pb-4">
        <p className="break-all font-medium">{invite.email}</p>
        <p className="text-sm text-muted-foreground">{roleLabel(invite)}</p>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Button variant="outline" asChild>
          <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer"><MessageCircle /> WhatsApp</a>
        </Button>
        <Button variant="outline" asChild>
          <a href={`mailto:${invite.email}?subject=${encodeURIComponent(`Convite para ${companyName} no Uvendedor`)}&body=${encodeURIComponent(message)}`}><Mail /> E-mail</a>
        </Button>
      </div>
      <div className="space-y-2">
        <Label htmlFor="invite-link">Link do convite</Label>
        <div className="flex gap-2">
          <Input id="invite-link" value={url} readOnly onFocus={(event) => event.target.select()} className="min-w-0" />
          <Button variant="outline" size="icon" onClick={copy} aria-label="Copiar link" title="Copiar link">{copied ? <Check /> : <Copy />}</Button>
        </div>
      </div>
    </div>
  );
}