import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import type { Area } from "react-easy-crop";

// O recortador (react-easy-crop) só é carregado quando o diálogo é usado.
const Cropper = lazy(() => import("react-easy-crop"));
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { cropProductImage, readImageDataUrl } from "@/lib/product-image-processing";

export function ImageCropDialog({
  open,
  onOpenChange,
  file,
  onConfirm,
  busy,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  file: File | null;
  onConfirm: (blob: Blob) => void | Promise<void>;
  busy?: boolean;
}) {
  const [src, setSrc] = useState<string>("");
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [area, setArea] = useState<Area | null>(null);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState("");
  const working = busy || processing;

  // Atualiza src reativamente quando o arquivo muda
  useEffect(() => {
    let active = true;
    setSrc("");
    setError("");
    setArea(null);
    if (file) {
      // Data URLs work even when local blob URLs are restricted by the browser.
      readImageDataUrl(file).then((url) => { if (active) setSrc(url); }).catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Não foi possível abrir a imagem.");
      });
      setCrop({ x: 0, y: 0 });
      setZoom(1);
    }
    return () => { active = false; };
  }, [file]);

  const onCropComplete = useCallback((_: Area, pixels: Area) => setArea(pixels), []);

  const confirm = async () => {
    if (!src || !area || working) return;
    setProcessing(true);
    setError("");
    try {
      const blob = await cropProductImage(src, area);
      await onConfirm(blob);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível processar a imagem. Tente novamente.");
    } finally { setProcessing(false); }
  };

  return (
    <Dialog open={open} onOpenChange={(value) => { if (!working) onOpenChange(value); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Ajustar imagem</DialogTitle>
          <DialogDescription>
            Ajustar enquadramento da imagem.
          </DialogDescription>
        </DialogHeader>
        <div className="relative h-72 w-full overflow-hidden rounded-lg bg-muted">
          {src && (
            <Suspense
              fallback={
                <div className="absolute inset-0 flex items-center justify-center text-xs text-muted-foreground">
                  Carregando ajuste...
                </div>
              }
            >
              <Cropper
              image={src}
              crop={crop}
              zoom={zoom}
              aspect={1}
              onCropChange={setCrop}
              onZoomChange={setZoom}
              onCropComplete={onCropComplete}
              mediaProps={{ onError: () => { setSrc(""); setArea(null); setError("Não foi possível abrir esta foto neste navegador. Selecione outra imagem JPG ou PNG."); } }}
              />
            </Suspense>
          )}
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="mt-2">
          <p className="mb-1 text-xs text-muted-foreground">Zoom</p>
          <Slider min={1} max={3} step={0.05} value={[zoom]} onValueChange={(v) => setZoom(v[0])} />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={working}>Cancelar</Button>
          <Button onClick={confirm} disabled={working || !area}>{working ? "Processando..." : "Salvar"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
