import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { buildOrderPdf, type OrderPdfRow } from "@/lib/order-pdf";
import type { PdfCompany } from "@/lib/pdf-header";

interface Props {
  row: OrderPdfRow | null;
  company: PdfCompany | null;
  onClose: () => void;
}

/**
 * Prévia do PDF de pedido/orçamento antes do download.
 * Renderiza o mesmo jsPDF usado no arquivo final dentro de um <iframe>,
 * garantindo fidelidade visual absoluta com o arquivo salvo.
 */
export function OrderPdfPreview({ row, company, onClose }: Props) {
  const [url, setUrl] = useState<string | null>(null);
  const [doc, setDoc] = useState<Awaited<ReturnType<typeof buildOrderPdf>> | null>(null);

  useEffect(() => {
    if (!row) {
      setUrl(null);
      setDoc(null);
      return;
    }
    let revoked: string | null = null;
    let cancelled = false;
    void buildOrderPdf(row, { company }).then((d) => {
      if (cancelled) return;
      const blob = d.output("blob");
      const objUrl = URL.createObjectURL(blob);
      revoked = objUrl;
      setDoc(d);
      setUrl(objUrl);
    });
    return () => {
      cancelled = true;
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [row, company]);

  const download = () => {
    if (!doc || !row) return;
    const closed = ["CONVERTED", "REJECTED", "CANCELED"].includes(row.status ?? "");
    doc.save(`${closed ? "pedido" : "orcamento"}-${row.number ?? row.id}.pdf`);
  };

  return (
    <Dialog open={!!row} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-4xl w-[95vw] h-[90vh] flex flex-col p-0 gap-0">
        <DialogHeader className="p-4 border-b">
          <DialogTitle>Prévia do PDF</DialogTitle>
        </DialogHeader>
        <div className="flex-1 bg-muted overflow-hidden">
          {url ? (
            <iframe src={url} title="Prévia do PDF" className="w-full h-full border-0" />
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
              Gerando prévia…
            </div>
          )}
        </div>
        <DialogFooter className="p-4 border-t">
          <Button variant="outline" onClick={onClose}>Fechar</Button>
          <Button onClick={download} disabled={!doc}>Baixar PDF</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
