import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { ExternalLink, Share2, Settings, Copy, Check, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { usePermission, PERMISSIONS } from "@/hooks/use-permission";

export const Route = createFileRoute("/app/$slug/storefront/")({
  component: StorefrontHub,
});

function StorefrontHub() {
  const { slug } = Route.useParams();
  const { isOwner } = useAuth();
  const { allowed: canCustomize } = usePermission(PERMISSIONS.CUSTOMIZE_STOREFRONT);
  const showCustomize = isOwner || canCustomize;
  const [storeUrl, setStoreUrl] = useState("");
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = `${window.location.origin}/store/${slug}`;
    setStoreUrl(url);
    QRCode.toDataURL(url, { width: 320, margin: 1 }).then(setQrDataUrl).catch(() => {});
  }, [slug]);

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(storeUrl);
      setCopied(true);
      toast.success("Link copiado!");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Não foi possível copiar");
    }
  };

  const onDownloadQr = () => {
    if (!qrDataUrl) return;
    const a = document.createElement("a");
    a.href = qrDataUrl;
    a.download = `qr-${slug}.png`;
    a.click();
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6 sm:py-14">
      {/* Header */}
      <div className="mb-10">
        <p className="text-xs font-medium uppercase tracking-widest text-muted-foreground mb-1.5">
          Loja Virtual
        </p>
        <h1 className="text-2.5xl font-semibold tracking-tight text-foreground">
          Sua loja, seu controle
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Acesse, compartilhe e personalize sua loja pública.
        </p>
      </div>

      {/* Action Cards */}
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        {/* Abrir */}
        <Link
          to="/store/$slug"
          params={{ slug }}
          target="_blank"
          className="group flex flex-col gap-4 rounded-2xl border border-border/60 bg-background p-5 transition-all hover:border-primary/30 hover:shadow-[0_4px_20px_rgba(0,0,0,0.06)] hover:-translate-y-px"
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary transition-colors group-hover:bg-primary/15">
            <ExternalLink className="h-4 w-4" />
          </div>
          <div>
            <p className="text-[15px] font-semibold text-foreground">Ver loja</p>
            <p className="mt-0.5 text-xs text-muted-foreground">Abrir em nova aba</p>
          </div>
        </Link>

        {/* Compartilhar */}
        <button
          onClick={() => setShareOpen((v) => !v)}
          className="group flex flex-col items-start gap-4 rounded-2xl border border-border/60 bg-background p-5 text-left transition-all hover:border-primary/30 hover:shadow-[0_4px_20px_rgba(0,0,0,0.06)] hover:-translate-y-px"
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-secondary text-muted-foreground transition-colors group-hover:bg-secondary/80">
            <Share2 className="h-4 w-4" />
          </div>
          <div>
            <p className="text-[15px] font-semibold text-foreground">Compartilhar</p>
            <p className="mt-0.5 text-xs text-muted-foreground">Link e QR code</p>
          </div>
        </button>

        {/* Personalizar */}
        {showCustomize && (
          <Link
            to="/app/$slug/storefront/customize"
            params={{ slug }}
            className="group flex flex-col gap-4 rounded-2xl border border-border/60 bg-background p-5 transition-all hover:border-primary/30 hover:shadow-[0_4px_20px_rgba(0,0,0,0.06)] hover:-translate-y-px"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-secondary text-muted-foreground transition-colors group-hover:bg-secondary/80">
              <Settings className="h-4 w-4" />
            </div>
            <div>
              <p className="text-[15px] font-semibold text-foreground">Personalizar</p>
              <p className="mt-0.5 text-xs text-muted-foreground">Cores, logo e layout</p>
            </div>
          </Link>
        )}
      </div>

      {/* Share Panel */}
      {shareOpen && (
        <div className="rounded-2xl border border-border/60 bg-background p-6 shadow-[0_2px_12px_rgba(0,0,0,0.04)]">
          <h2 className="text-base font-semibold tracking-tight mb-5">Compartilhar loja</h2>

          <div className="space-y-5">
            {/* Link */}
            <div className="space-y-2">
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                Link da loja
              </label>
              <div className="flex gap-2">
                <div className="flex flex-1 items-center gap-2 rounded-xl border border-border/60 bg-muted/40 px-3 py-2.5">
                  <span className="flex-1 truncate text-sm text-foreground">{storeUrl}</span>
                  <button
                    onClick={onCopy}
                    className="shrink-0 flex items-center gap-1.5 rounded-lg bg-background px-3 py-1.5 text-xs font-medium text-foreground border border-border/60 hover:bg-muted transition-colors"
                  >
                    {copied ? <Check className="h-3 w-3 text-green-500" /> : <Copy className="h-3 w-3" />}
                    {copied ? "Copiado" : "Copiar"}
                  </button>
                </div>
              </div>
            </div>

            {/* QR Code */}
            <div className="space-y-2">
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                QR Code
              </label>
              <div className="flex items-center gap-4">
                <div className="rounded-2xl border border-border/40 bg-white p-4">
                  {qrDataUrl ? (
                    <img src={qrDataUrl} alt="QR code" className="h-40 w-40" />
                  ) : (
                    <div className="h-40 w-40 animate-pulse rounded-xl bg-muted" />
                  )}
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={onDownloadQr}
                  disabled={!qrDataUrl}
                  className="rounded-xl text-xs"
                >
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                  Baixar QR
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      <canvas ref={canvasRef} className="hidden" />
    </div>
  );
}
