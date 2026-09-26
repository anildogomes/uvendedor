import { useRef, useState } from "react";
import { Lightbulb, Loader2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";

const MAX_FILE_MB = 20;
const MAX_FILES = 5;
const BUCKET = "product-images";

type Props = {
  companyId: string;
  defaults?: { name?: string; whatsapp?: string };
  /** posição do botão flutuante */
  position?: "br" | "bl";
};

export function SuggestProductFAB({ companyId, defaults, position = "br" }: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState(defaults?.name ?? "");
  const [whatsapp, setWhatsapp] = useState(defaults?.whatsapp ?? "");
  const [item, setItem] = useState("");
  const [reference, setReference] = useState("");
  const [brand, setBrand] = useState("");
  const [details, setDetails] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  const reset = () => {
    setItem(""); setReference(""); setBrand(""); setDetails(""); setFiles([]);
  };

  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = "";
    const merged = [...files, ...picked].slice(0, MAX_FILES);
    for (const f of picked) {
      if (f.size > MAX_FILE_MB * 1024 * 1024) {
        toast.error(`"${f.name}" ultrapassa ${MAX_FILE_MB}MB e foi ignorada.`);
        return;
      }
    }
    setFiles(merged);
  };

  const uploadImages = async (): Promise<string[]> => {
    if (files.length === 0) return [];
    const urls: string[] = [];
    for (const f of files) {
      const ext = (f.name.split(".").pop() || "jpg").toLowerCase();
      const path = `suggestions/${companyId}/${crypto.randomUUID()}.${ext}`;
      const { error } = await supabase.storage.from(BUCKET).upload(path, f, {
        cacheControl: "3600", upsert: false, contentType: f.type || "image/jpeg",
      });
      if (error) throw error;
      const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
      urls.push(data.publicUrl);
    }
    return urls;
  };

  const submit = async () => {
    if (!name.trim()) return toast.error("Informe seu nome.");
    if (!whatsapp.trim()) return toast.error("Informe seu WhatsApp.");
    if (!item.trim()) return toast.error("Descreva o item desejado.");
    setBusy(true);
    try {
      const image_urls = await uploadImages();
      const { error } = await supabase.from("product_demands").insert({
        company_id: companyId,
        product_id: null,
        product_name: item.trim(),
        requested_qty: 1,
        source: "suggestion",
        requester_name: name.trim(),
        requester_whatsapp: whatsapp.trim(),
        requester_contact: `${name.trim()} — ${whatsapp.trim()}`,
        suggested_reference: reference.trim() || null,
        suggested_brand: brand.trim() || null,
        suggested_details: details.trim() || null,
        image_urls,
      } as any);
      if (error) throw error;
      toast.success("Sugestão enviada! Entraremos em contato assim que incluirmos no catálogo.");
      reset();
      setOpen(false);
    } catch (e: any) {
      toast.error(e?.message ?? "Falha ao enviar sugestão.");
    } finally {
      setBusy(false);
    }
  };

  const posCls = position === "br" ? "right-4 bottom-4 sm:right-6 sm:bottom-6" : "left-4 bottom-4 sm:left-6 sm:bottom-6";

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`fixed ${posCls} z-40 inline-flex items-center gap-2 rounded-full bg-primary px-4 py-3 text-sm font-medium text-primary-foreground shadow-lg transition hover:brightness-110 active:scale-95`}
        aria-label="Sugerir produto"
      >
        <Lightbulb className="h-4 w-4" />
        <span className="hidden sm:inline">Sugerir Produto</span>
      </button>

      <Dialog open={open} onOpenChange={(o) => { if (!busy) setOpen(o); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Sugerir produto</DialogTitle>
            <DialogDescription>
              Não encontrou o que queria? Nos envie detalhes da peça que você precisa. Entraremos em contato assim que a incluirmos em nosso catálogo.
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[65vh] space-y-3 overflow-y-auto pr-1">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="sug-name">Nome *</Label>
                <Input id="sug-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
              </div>
              <div>
                <Label htmlFor="sug-wpp">WhatsApp *</Label>
                <Input id="sug-wpp" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} placeholder="(00) 00000-0000" maxLength={20} />
              </div>
            </div>
            <div>
              <Label htmlFor="sug-item">Item *</Label>
              <Input id="sug-item" value={item} onChange={(e) => setItem(e.target.value)} placeholder="Ex: Filtro de óleo" maxLength={150} />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="sug-ref">Referência (opcional)</Label>
                <Input id="sug-ref" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={80} />
              </div>
              <div>
                <Label htmlFor="sug-brand">Marca (opcional)</Label>
                <Input id="sug-brand" value={brand} onChange={(e) => setBrand(e.target.value)} maxLength={80} />
              </div>
            </div>
            <div>
              <Label htmlFor="sug-det">Detalhes</Label>
              <Textarea id="sug-det" value={details} onChange={(e) => setDetails(e.target.value)} rows={3} maxLength={1000} placeholder="Qualquer informação que ajude a identificar a peça." />
            </div>
            <div>
              <Label>Imagens (opcional)</Label>
              <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={onPick} />
              <div className="mt-1 flex flex-wrap items-center gap-2">
                {files.map((f, i) => (
                  <div key={i} className="relative">
                    <img src={URL.createObjectURL(f)} alt={f.name} className="h-16 w-16 rounded object-cover" />
                    <button
                      type="button"
                      onClick={() => setFiles((arr) => arr.filter((_, idx) => idx !== i))}
                      className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-destructive text-destructive-foreground"
                      aria-label="Remover imagem"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
                {files.length < MAX_FILES && (
                  <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()} className="gap-1">
                    <Upload className="h-3.5 w-3.5" /> Adicionar
                  </Button>
                )}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Cada imagem deve ter no máximo {MAX_FILE_MB}MB. Até {MAX_FILES} imagens.
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>Cancelar</Button>
            <Button onClick={submit} disabled={busy}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Enviar sugestão
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
