import { useCallback, useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { buildOrderPdf, type OrderPdfRow } from "@/lib/order-pdf";
import type { PdfCompany } from "@/lib/pdf-header";
import { Download, FileText, Minus, Plus, Printer, RotateCcw } from "lucide-react";

interface Props {
  row: OrderPdfRow | null;
  company: PdfCompany | null;
  onClose: () => void;
}

/**
 * Prévia do PDF de pedido/orçamento antes do download.
 * Renderiza o mesmo jsPDF usado no arquivo final dentro de um <iframe>,
 * com toolbar de zoom, navegação de páginas e impressão.
 */
export function OrderPdfPreview({ row, company, onClose }: Props) {
  const [url, setUrl] = useState<string | null>(null);
  const [pdfDoc, setPdfDoc] = useState<Awaited<ReturnType<typeof buildOrderPdf>> | null>(null);
  const [scale, setScale] = useState(1);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (!row) {
      setUrl(null);
      setPdfDoc(null);
      setScale(1);
      return;
    }
    let revoked: string | null = null;
    let cancelled = false;
    void buildOrderPdf(row, { company }).then((d) => {
      if (cancelled) return;
      const blob = d.output("blob");
      const objUrl = URL.createObjectURL(blob);
      revoked = objUrl;
      setPdfDoc(d);
      setUrl(objUrl);
    });
    return () => {
      cancelled = true;
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [row, company]);

  const handleDownload = useCallback(() => {
    if (!pdfDoc || !row) return;
    const closed = ["CONVERTED", "REJECTED", "CANCELED"].includes(row.status ?? "");
    pdfDoc.save(`${closed ? "pedido" : "orcamento"}-${row.number ?? row.id}.pdf`);
  }, [pdfDoc, row]);

  const handlePrint = useCallback(() => {
    if (!url) return;
    const iframe = iframeRef.current;
    if (iframe && iframe.contentWindow) {
      iframe.contentWindow.focus();
      iframe.contentWindow.print();
    }
  }, [url]);

  const zoomIn = () => setScale((s) => Math.min(s + 0.25, 3));
  const zoomOut = () => setScale((s) => Math.max(s - 0.25, 0.5));
  const zoomReset = () => setScale(1);

  return (
    <Dialog open={!!row} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-5xl w-[95vw] h-[92vh] flex flex-col p-0 gap-0">
        <DialogHeader className="shrink-0 flex-row items-center justify-between border-b px-4 py-3">
          <DialogTitle className="text-base font-semibold">Prévia do documento</DialogTitle>
          <div className="flex items-center gap-1">
            {/* Zoom controls */}
            <Button variant="ghost" size="icon" onClick={zoomOut} title="Diminuir zoom" className="h-8 w-8">
              <Minus className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="icon" onClick={zoomReset} title="Zoom padrão" className="h-8 w-8 text-xs font-medium">
              {Math.round(scale * 100)}%
            </Button>
            <Button variant="ghost" size="icon" onClick={zoomIn} title="Aumentar zoom" className="h-8 w-8">
              <Plus className="h-4 w-4" />
            </Button>
            <div className="mx-2 h-5 w-px bg-border" />
            {/* Page info */}
            <span className="px-2 text-xs text-muted-foreground tabular-nums">1 página</span>
            <div className="mx-2 h-5 w-px bg-border" />
            <Button variant="ghost" size="icon" onClick={handlePrint} title="Imprimir" className="h-8 w-8" disabled={!url}>
              <Printer className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="icon" onClick={handleDownload} title="Baixar PDF" className="h-8 w-8" disabled={!pdfDoc}>
              <Download className="h-4 w-4" />
            </Button>
          </div>
        </DialogHeader>

        {/* PDF viewer */}
        <div className="flex-1 overflow-auto bg-muted/50 flex items-start justify-center p-4">
          {url ? (
            <iframe
              ref={iframeRef}
              src={url}
              title="Prévia do PDF"
              className="border bg-white shadow-lg"
              style={{
                width: `${210 * scale}mm`,
                minHeight: `${297 * scale}mm`,
                transformOrigin: "top center",
              }}
            />
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
              Gerando prévia…
            </div>
          )}
        </div>

        <DialogFooter className="shrink-0 flex-row justify-end gap-2 border-t px-4 py-3">
          <Button variant="outline" onClick={onClose}>Fechar</Button>
          <Button onClick={handleDownload} disabled={!pdfDoc}>
            <Download className="mr-2 h-4 w-4" />
            Baixar PDF
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
