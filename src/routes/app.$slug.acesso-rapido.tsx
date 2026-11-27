import { createFileRoute, Link, useNavigate, useParams } from "@tanstack/react-router";
import { ArrowLeft, Download, ExternalLink, FileText, Package, QrCode, Share2, Store, Wallet } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const accesses = [
  { title: "Vendas", description: "Pedidos e orçamentos", icon: FileText, to: "/app/$slug/orders" as const, color: "bg-emerald-500/10 text-emerald-700" },
  { title: "Produtos", description: "Catálogo e estoque", icon: Package, to: "/app/$slug/produtos" as const, color: "bg-blue-500/10 text-blue-700" },
  { title: "Financeiro", description: "Receitas e pagamentos", icon: Wallet, to: "/app/$slug/finance" as const, color: "bg-amber-500/10 text-amber-700" },
];

export const Route = createFileRoute("/app/$slug/acesso-rapido")({
  head: () => ({
    meta: [
      { title: "Acesso rápido — Uvendedor" },
      { name: "description", content: "Acesse rapidamente Vendas, Produtos, Financeiro e Loja Virtual." },
    ],
  }),
  component: QuickAccessPage,
});

function QuickAccessPage() {
  const { slug } = useParams({ from: "/app/$slug/acesso-rapido" });
  const navigate = useNavigate();
  const [storeOptionsOpen, setStoreOptionsOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const storeUrl = `${typeof window !== "undefined" ? window.location.origin : ""}/store/${slug}`;

  const shareStore = async () => {
    const data = { title: `Loja virtual — ${slug}`, text: "Confira a nossa loja virtual", url: storeUrl };
    try {
      if (typeof navigator !== "undefined" && "share" in navigator) {
        await (navigator as Navigator & { share: (d: ShareData) => Promise<void> }).share(data);
      } else {
        throw new Error("share indisponível");
      }
    } catch {
      try {
        await navigator.clipboard.writeText(storeUrl);
        toast.success("Link da loja copiado!");
      } catch {
        toast.error("Não foi possível copiar o link");
      }
    }
  };

  const openQrCode = () => {
    setStoreOptionsOpen(false);
    window.setTimeout(() => setQrOpen(true), 150);
  };

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-24 pt-6 sm:px-6 sm:pt-8">
      <div className="mb-7 flex items-center gap-3">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Voltar para o Dashboard"
          onClick={() => navigate({ to: "/app/$slug/dashboard", params: { slug } })}
          className="shrink-0"
        >
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight">Acesso rápido</h1>
          <p className="text-sm text-muted-foreground">Escolha uma área para acessar</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-5">
        {accesses.map(({ title, description, icon: Icon, to, color }) => (
          <button
            key={title}
            type="button"
            onClick={() => navigate({ to, params: { slug } })}
            className="group flex min-h-40 flex-col items-center justify-center rounded-[28px] border border-border bg-card p-4 text-center shadow-sm transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md active:translate-y-0 sm:p-5"
          >
            <span className={`mb-3 grid h-14 w-14 place-items-center rounded-2xl ${color}`}>
              <Icon className="h-7 w-7" />
            </span>
            <span className="text-base font-semibold">{title}</span>
            <span className="mt-1 text-xs text-muted-foreground">{description}</span>
          </button>
        ))}

        <button
          type="button"
          onClick={() => setStoreOptionsOpen(true)}
          aria-label="Abrir opções da Loja Virtual"
          className="group flex min-h-40 w-full flex-col items-center justify-center rounded-[28px] border border-border bg-card p-4 text-center shadow-sm transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md active:translate-y-0 sm:p-5"
        >
          <span className="mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-violet-500/10 text-violet-700">
            <Store className="h-7 w-7" />
          </span>
          <span className="text-base font-semibold">Loja Virtual</span>
          <span className="mt-1 text-xs text-muted-foreground">Sua loja online</span>
        </button>
      </div>

      <Dialog open={storeOptionsOpen} onOpenChange={setStoreOptionsOpen}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-sm rounded-[20px] p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-violet-500/10 text-violet-700">
                <Store className="h-5 w-5" />
              </span>
              Loja Virtual
            </DialogTitle>
            <DialogDescription>Escolha uma ação para a sua loja.</DialogDescription>
          </DialogHeader>

          <div className="space-y-1">
            <a
              href={`/store/${slug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-11 items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium transition hover:bg-muted"
            >
              <ExternalLink className="h-4 w-4 shrink-0 text-muted-foreground" />
              Abrir link
            </a>
            <button
              type="button"
              onClick={() => void shareStore()}
              className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-medium transition hover:bg-muted"
            >
              <Share2 className="h-4 w-4 shrink-0 text-muted-foreground" />
              Compartilhar
            </button>
            <button
              type="button"
              onClick={openQrCode}
              className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-medium transition hover:bg-muted"
            >
              <QrCode className="h-4 w-4 shrink-0 text-muted-foreground" />
              QR Code
            </button>
            <Link
              to="/app/$slug/storefront"
              params={{ slug }}
              onClick={() => setStoreOptionsOpen(false)}
              className="flex min-h-11 items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium transition hover:bg-muted"
            >
              <Store className="h-4 w-4 shrink-0 text-muted-foreground" />
              Personalizar loja
            </Link>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={qrOpen} onOpenChange={setQrOpen}>
        <DialogContent className="max-w-sm rounded-[20px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <QrCode className="h-5 w-5" />
              QR Code da Loja
            </DialogTitle>
          </DialogHeader>
          <div className="flex flex-col items-center gap-4 py-4">
            <div className="rounded-2xl border border-border bg-white p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                id="qrcode-download-acesso-rapido"
                src={`https://api.qrserver.com/v1/create-qr-code/?size=512x512&data=${encodeURIComponent(storeUrl)}&format=png&bgcolor=ffffff&color=000000`}
                alt="QR Code da loja virtual"
                className="h-44 w-44"
              />
            </div>
            <p className="text-center text-sm text-muted-foreground">Escaneie para acessar a loja virtual</p>
            <Button
              variant="outline"
              size="sm"
              className="gap-2"
              onClick={() => {
                const img = document.getElementById("qrcode-download-acesso-rapido") as HTMLImageElement | null;
                if (!img?.src) return;
                fetch(img.src)
                  .then((response) => response.blob())
                  .then((blob) => {
                    const url = URL.createObjectURL(blob);
                    const link = document.createElement("a");
                    link.href = url;
                    link.download = `qrcode-${slug}.png`;
                    document.body.appendChild(link);
                    link.click();
                    document.body.removeChild(link);
                    URL.revokeObjectURL(url);
                    toast.success("QR Code salvo!");
                  })
                  .catch(() => toast.error("Erro ao salvar imagem."));
              }}
            >
              <Download className="h-4 w-4" />
              Salvar imagem
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
