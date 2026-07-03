import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { ExternalLink, Share2, Settings as SettingsIcon, Copy, Check, Download } from "lucide-react";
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
      toast.success("Link copiado");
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
    <div className="mx-auto w-full max-w-4xl space-y-6 p-4 md:p-8">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Loja Virtual</h1>
        <p className="text-sm text-muted-foreground">Gerencie e compartilhe sua loja pública.</p>
      </header>

      <div className="grid gap-4 sm:grid-cols-3">
        <Link
          to="/store/$slug"
          params={{ slug }}
          target="_blank"
          className="group flex flex-col gap-3 rounded-xl border bg-card p-5 transition hover:border-primary hover:shadow-sm"
        >
          <ExternalLink className="h-6 w-6 text-primary" />
          <div>
            <div className="font-medium">Abrir loja virtual</div>
            <div className="text-xs text-muted-foreground">Visualize sua loja em uma nova aba.</div>
          </div>
        </Link>

        <button
          onClick={() => setShareOpen((v) => !v)}
          className="group flex flex-col items-start gap-3 rounded-xl border bg-card p-5 text-left transition hover:border-primary hover:shadow-sm"
        >
          <Share2 className="h-6 w-6 text-primary" />
          <div>
            <div className="font-medium">Compartilhar</div>
            <div className="text-xs text-muted-foreground">Link e QR code da sua loja.</div>
          </div>
        </button>

        {showCustomize && (
          <Link
            to="/app/$slug/storefront/customize"
            params={{ slug }}
            className="group flex flex-col gap-3 rounded-xl border bg-card p-5 transition hover:border-primary hover:shadow-sm"
          >
            <SettingsIcon className="h-6 w-6 text-primary" />
            <div>
              <div className="font-medium">Personalização</div>
              <div className="text-xs text-muted-foreground">Nome, cores, logo e preview ao vivo.</div>
            </div>
          </Link>
        )}
      </div>

      {shareOpen && (
        <section className="rounded-xl border bg-card p-5 space-y-4">
          <h2 className="text-lg font-medium">Compartilhar loja</h2>

          <div className="space-y-2">
            <label className="text-xs font-medium text-muted-foreground">Link da loja</label>
            <div className="flex gap-2">
              <input
                readOnly
                value={storeUrl}
                className="flex-1 rounded-md border bg-background px-3 py-2 text-sm"
                onFocus={(e) => e.currentTarget.select()}
              />
              <Button type="button" variant="outline" onClick={onCopy} className="gap-2">
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copied ? "Copiado" : "Copiar"}
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-medium text-muted-foreground">QR code</label>
            <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center">
              <div className="rounded-lg border bg-white p-3">
                {qrDataUrl ? (
                  <img src={qrDataUrl} alt="QR code da loja" className="h-44 w-44" />
                ) : (
                  <div className="h-44 w-44 animate-pulse rounded bg-muted" />
                )}
              </div>
              <Button type="button" variant="outline" onClick={onDownloadQr} disabled={!qrDataUrl} className="gap-2">
                <Download className="h-4 w-4" /> Baixar QR
              </Button>
            </div>
          </div>
          <canvas ref={canvasRef} className="hidden" />
        </section>
      )}
    </div>
  );
}
