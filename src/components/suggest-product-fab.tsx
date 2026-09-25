import { useCallback, useRef, useState } from "react";
import { MessageSquarePlus } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

interface SuggestProductFABProps {
  companyId: string | null;
}

export function SuggestProductFAB({ companyId }: SuggestProductFABProps) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [attachments, setAttachments] = useState<File[]>([]);

  const handleClose = useCallback(() => {
    setOpen(false);
    setMessage("");
    setAttachments([]);
  }, []);

  const handleAttach = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).filter((f) => f.type.startsWith("image/"));
    if (!files.length) return;
    if (attachments.length + files.length > 3) {
      toast.error("Máximo de 3 imagens.");
      return;
    }
    setAttachments((prev) => [...prev, ...files]);
    e.target.value = "";
  };

  const handleRemove = (idx: number) =>
    setAttachments((prev) => prev.filter((_, i) => i !== idx));

  const handleSubmit = async () => {
    if (!message.trim()) {
      toast.error("Descreva o produto que procura.");
      return;
    }
    if (!companyId) {
      toast.error("Empresa não identificada.");
      return;
    }
    setBusy(true);
    try {
      let imageUrls: string[] = [];
      for (const file of attachments) {
        const path = `${companyId}/suggestions/${Date.now()}_${file.name}`;
        const { error: upErr } = await supabase.storage
          .from("suggestions")
          .upload(path, file);
        if (upErr) {
          toast.error("Erro ao enviar imagem: " + upErr.message);
          setBusy(false);
          return;
        }
        const { data } = supabase.storage.from("suggestions").getPublicUrl(path);
        imageUrls.push(data.publicUrl);
      }
      const { error: dbErr } = await supabase.from("product_demands").insert({
        company_id: companyId,
        message: message.trim(),
        image_urls: imageUrls.length ? imageUrls : null,
      });
      if (dbErr) {
        toast.error(dbErr.message);
        setBusy(false);
        return;
      }
      toast.success("Sugestão enviada! Entraremos em contato em breve.");
      handleClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao enviar sugestão.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-label="Sugerir produto"
        className="fixed bottom-6 right-6 z-50 flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition hover:bg-primary/90 hover:shadow-xl"
      >
        <MessageSquarePlus className="h-6 w-6" />
      </button>

      <Dialog open={open} onOpenChange={(o) => { if (!o) handleClose(); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Sugerir produto</DialogTitle>
            <DialogDescription>
              Descreva o produto que você procura. Nossa equipe verificará a disponibilidade e
              entrará em contato.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Ex: Filtro de óleo Bosch para Honda Civic 2020..."
              rows={4}
              maxLength={500}
              className="resize-none"
            />
            <p className="text-xs text-muted-foreground">{message.length}/500</p>
            <div>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                multiple
                onChange={handleAttach}
                className="hidden"
              />
              <div className="flex flex-wrap gap-2">
                {attachments.map((f, i) => (
                  <div key={i} className="relative">
                    <img
                      src={URL.createObjectURL(f)}
                      alt="Anexo"
                      className="h-16 w-16 rounded-lg border object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemove(i)}
                      className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-destructive text-destructive-foreground text-xs shadow"
                    >
                      ×
                    </button>
                  </div>
                ))}
                {attachments.length < 3 && (
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="flex h-16 w-16 items-center justify-center rounded-lg border border-dashed text-muted-foreground transition hover:border-primary hover:text-primary"
                  >
                    + foto
                  </button>
                )}
              </div>
              {attachments.length > 0 && (
                <p className="mt-1 text-xs text-muted-foreground">{attachments.length}/3 imagens</p>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={handleClose} disabled={busy}>
              Cancelar
            </Button>
            <Button onClick={handleSubmit} disabled={busy || !message.trim()}>
              {busy ? "Enviando..." : "Enviar sugestão"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
