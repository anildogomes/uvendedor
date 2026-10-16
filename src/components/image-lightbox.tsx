import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Maximize2, Minimize2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

export type LightboxImage = {
  src: string;
  alt: string;
  title?: string | null;
  subtitle?: string | null;
};

/**
 * Flutuante (lightbox) que mostra a imagem de um produto em tamanho ampliado.
 * Abre com clique no produto, fecha com Esc, clique fora ou no botão fechar.
 * Tocar/clicar na imagem alterna entre visão ajustada e visão ampliada.
 */
export function ImageLightbox({
  open,
  onOpenChange,
  image,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  image: LightboxImage | null;
}) {
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    if (!open) setZoomed(false);
  }, [open]);

  return (
    <DialogPrimitive.Root open={open && !!image} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[70] bg-black/85 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        {image && (
          <DialogPrimitive.Content
            className={cn(
              "fixed left-1/2 top-1/2 z-[70] flex w-[min(94vw,1000px)] -translate-x-1/2 -translate-y-1/2 flex-col gap-2 outline-none",
              "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95",
            )}
          >
            <DialogPrimitive.Title className="sr-only">
              {image.title ?? image.alt}
            </DialogPrimitive.Title>
            <DialogPrimitive.Description className="sr-only">
              Imagem ampliada de {image.title ?? image.alt}
            </DialogPrimitive.Description>

            <div className="flex items-center justify-between gap-3">
              <p className="min-w-0 truncate text-sm font-medium text-white/90">
                {image.title ?? image.alt}
              </p>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setZoomed((z) => !z)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white/10 px-3 text-xs font-medium text-white transition hover:bg-white/20"
                >
                  {zoomed ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                  {zoomed ? "Reduzir" : "Ampliar"}
                </button>
                <DialogPrimitive.Close className="grid h-8 w-8 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20">
                  <X className="h-4 w-4" />
                  <span className="sr-only">Fechar</span>
                </DialogPrimitive.Close>
              </div>
            </div>

            <div
              role="presentation"
              onClick={() => setZoomed((z) => !z)}
              className={cn(
                "flex max-h-[78vh] overflow-auto rounded-xl bg-black/40",
                zoomed ? "cursor-zoom-out" : "cursor-zoom-in",
              )}
            >
              <img
                src={image.src}
                alt={image.alt}
                draggable={false}
                className={cn(
                  "m-auto select-none object-contain",
                  zoomed ? "max-h-none max-w-none" : "max-h-[78vh] max-w-full",
                )}
                style={zoomed ? { width: "170%" } : undefined}
              />
            </div>

            <p className="text-center text-xs text-white/60">
              {image.subtitle ? <span className="mr-2">{image.subtitle}</span> : null}
              {zoomed ? "Toque na imagem para reduzir" : "Toque na imagem para ampliar"}
            </p>
          </DialogPrimitive.Content>
        )}
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
