import jsPDF from "jspdf";
import { drawBrandHeader, loadImageDataUrl, type PdfCompany } from "./pdf-header";
import { computeDueDates, formatDueDate } from "./due-dates";

export interface OrderPdfItem {
  product_name?: string | null;
  product_sku?: string | null;
  quantity?: number | string | null;
  price?: number | string | null;
  description?: string | null;
}

export interface OrderPdfRow {
  id: string;
  number: number | null;
  customer_name: string | null;
  total: number | string | null;
  discount: number | string | null;
  status: string | null;
  created_at: string;
  installments: number | null;
  interval_days: number | null;
  expected_delivery: string | null;
  notes: string | null;
  quote_items?: OrderPdfItem[];
}

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const CLOSED_STATUSES = new Set(["CONVERTED", "REJECTED", "CANCELED"]);

function formatDate(s: string | null): string {
  if (!s) return "—";
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleDateString("pt-BR");
}

export interface BuildOrderPdfOptions {
  company?: PdfCompany | null;
  /** Provide a pre-loaded logo data URL to skip network in tests. */
  logoDataUrl?: string | null;
}

/**
 * Build the jsPDF document for an order/quote. Pure (returns the doc) so it
 * can be unit-tested without writing to disk. Header is delegated to the
 * shared brand-header component to guarantee consistency with the catalog.
 *
 * The document NEVER prints the internal "status" field.
 */
export async function buildOrderPdf(
  r: OrderPdfRow,
  opts: BuildOrderPdfOptions = {},
): Promise<jsPDF> {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 14;

  const isClosed = CLOSED_STATUSES.has(r.status ?? "");
  const docTitle = `${isClosed ? "Pedido" : "Orçamento"} Nº ${r.number ?? "-"}`;

  const logoDataUrl =
    opts.logoDataUrl !== undefined
      ? opts.logoDataUrl
      : await loadImageDataUrl(opts.company?.logoUrl ?? null);

  let y = drawBrandHeader(doc, opts.company, { margin, logoDataUrl, subtitle: docTitle });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.text(`Cliente: ${r.customer_name ?? "-"}`, margin, y);
  y += 6;
  doc.text(`Data: ${formatDate(r.created_at)}`, margin, y);
  y += 6;
  if (r.expected_delivery) {
    doc.text(`Previsão de entrega: ${formatDate(r.expected_delivery)}`, margin, y);
    y += 6;
  }
  y += 2;
  doc.setFont("helvetica", "bold");
  doc.text("Itens", margin, y);
  y += 5;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);

  // Column layout (left to right):
  // Nº | Ref | Produto + Descrição | Qtd | Preço Unit. | Subtotal
  // Reserved widths: Nº=8, Ref=22, Product+Desc=70, Qtd=12, Preço=24, Subtotal=28
  const colNum = margin;            // 14mm — Nº (sequence number)
  const colSku = colNum + 9;        // 23mm — Ref (SKU)
  const colDesc = colSku + 23;      // 46mm — start of description column
  const colQty = colDesc + 71;      // 117mm — Qtd
  const colPrice = colQty + 14;    // 131mm — Preço Unit.
  const colSub = pageW - margin;    // 196mm — Subtotal right-aligned

  const skuMaxW = colSku - colNum - 2;                     // SKU column width
  const descMaxW = Math.min(colQty - colDesc - 4, 63);      // description capped so it never hits price column
  const nameMaxW = colQty - colDesc - 4;                    // product name width (fits in description area)

  doc.setFont("helvetica", "bold");
  doc.text("Nº", colNum, y);
  doc.text("Ref", colSku, y);
  doc.text("Produto / Descrição", colDesc, y);
  doc.text("Qtd", colQty, y, { align: "right" });
  doc.text("Preço Unit.", colPrice, y, { align: "right" });
  doc.text("Subtotal", colSub, y, { align: "right" });
  y += 2;
  doc.setLineWidth(0.3);
  doc.line(margin, y, pageW - margin, y);
  y += 4;

  // Wraps product name: shrinks font (10→9→8), then truncates with "…"
  const wrapName = (name: string, maxW: number): { lines: string[]; size: number } => {
    for (const size of [10, 9, 8]) {
      doc.setFontSize(size);
      const lines = doc.splitTextToSize(name, maxW) as string[];
      if (lines.length <= 2) return { lines, size };
    }
    doc.setFontSize(8);
    const lines = doc.splitTextToSize(name, maxW) as string[];
    const kept = lines.slice(0, 2);
    let last = kept[1] ?? "";
    while (last.length > 0 && doc.getTextWidth(last + "…") > maxW) {
      last = last.slice(0, -1);
    }
    kept[1] = last + "…";
    return { lines: kept, size: 8 };
  };

  // Wraps description text in a smaller font (7→6), max 2 lines
  const wrapDesc = (desc: string, maxW: number): { lines: string[]; size: number } => {
    if (!desc) return { lines: [], size: 0 };
    for (const size of [7, 6]) {
      doc.setFontSize(size);
      const lines = doc.splitTextToSize(desc, maxW) as string[];
      if (lines.length <= 2) return { lines: lines.slice(0, 2), size };
    }
    doc.setFontSize(6);
    const lines = doc.splitTextToSize(desc, maxW) as string[];
    return { lines: lines.slice(0, 2), size: 6 };
  };

  (r.quote_items ?? []).forEach((i, idx) => {
    const seqNum = idx + 1;
    const qty = Number(i.quantity ?? 0);
    const price = Number(i.price ?? 0);
    const sku = (i.product_sku ?? "—").slice(0, 14);

    // Sequence number
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(0, 0, 0);
    doc.text(String(seqNum), colNum + 4, y + (10 * 0.52) * 0.7, { align: "center" });

    // Product name
    const { lines: nameLines, size: nameSize } = wrapName(i.product_name ?? "-", nameMaxW);
    // Description (first meaningful lines below the name)
    const { lines: descLines, size: descSize } = wrapDesc(i.description ?? "", descMaxW);

    const nameLineH = nameSize * 0.52;
    const descLineH = descSize * 0.52;
    const totalItemHeight = Math.max(7, nameLines.length * nameLineH + (descLines.length > 0 ? descLines.length * descLineH + 1 : 0));

    // SKU column (left side, below product name)
    doc.setFontSize(8);
    doc.setFont("helvetica", "normal");
    const skuDisplay = sku.length > 13 ? sku.slice(0, 13) + "…" : sku;
    const skuW = doc.getTextWidth(skuDisplay);
    doc.text(skuDisplay, colSku + (colDesc - colSku - skuW) / 2, y + nameLineH * 0.7);

    // Product name
    doc.setFont("helvetica", "normal");
    doc.setFontSize(nameSize);
    doc.text(nameLines, colDesc, y);

    // Description (gray, smaller)
    if (descLines.length > 0) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(descSize);
      doc.setTextColor(120, 120, 120); // gray
      doc.text(descLines, colDesc, y + nameLines.length * nameLineH + 0.8);
      doc.setTextColor(0, 0, 0); // reset to black
    }

    // Numerical columns
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    doc.text(brl.format(price), colPrice, y + (nameLines.length - 1) * nameLineH * 0.5, { align: "right" });
    doc.text(String(qty), colQty, y + (nameLines.length - 1) * nameLineH * 0.5, { align: "right" });
    doc.setFont("helvetica", "normal");
    doc.text(brl.format(qty * price), colSub, y + (nameLines.length - 1) * nameLineH * 0.5, { align: "right" });

    // Subtle separator line below each item
    y += totalItemHeight + 1;
    doc.setLineWidth(0.1);
    doc.setDrawColor(220, 220, 220);
    doc.line(margin, y - 0.5, pageW - margin, y - 0.5);

    // Page break if needed
    if (y > 272) {
      doc.addPage();
      y = 15;
      // Re-draw table header on new page
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.setTextColor(0, 0, 0);
      doc.text("Nº", colNum, y);
      doc.text("Ref", colSku, y);
      doc.text("Produto / Descrição", colDesc, y);
      doc.text("Qtd", colQty, y, { align: "right" });
      doc.text("Preço Unit.", colPrice, y, { align: "right" });
      doc.text("Subtotal", colSub, y, { align: "right" });
      y += 2;
      doc.setLineWidth(0.3);
      doc.line(margin, y, pageW - margin, y);
      y += 4;
    }
  });

  // Reset draw color after items
  doc.setDrawColor(0, 0, 0);
  y += 4;
  doc.setLineWidth(0.3);
  doc.line(margin, y, pageW - margin, y);
  y += 6;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(0, 0, 0);
  if (Number(r.discount ?? 0) > 0) {
    doc.text(`Desconto: ${brl.format(Number(r.discount))}`, pageW - margin, y, { align: "right" });
    y += 6;
  }
  doc.text(`Total: ${brl.format(Number(r.total ?? 0))}`, pageW - margin, y, { align: "right" });
  y += 8;
  doc.setFont("helvetica", "normal");
  if ((r.installments ?? 1) > 1) {
    doc.text(`Pagamento: ${r.installments}x a cada ${r.interval_days} dias`, margin, y);
    y += 6;
  }

  // Due dates - displayed vertically, one per line
  const dueDates = computeDueDates(r);
  if (dueDates.length > 0) {
    doc.setFont("helvetica", "bold");
    doc.text(dueDates.length > 1 ? "Vencimentos:" : "Vencimento:", margin, y);
    y += 5;
    doc.setFont("helvetica", "normal");
    dueDates.forEach((d, i) => {
      const label = dueDates.length > 1 ? `Parcela ${i + 1}/${dueDates.length} - ${formatDueDate(d)}` : `Vencimento: ${formatDueDate(d)}`;
      doc.text(label, margin, y);
      y += 5;
    });
    y += 2;
  }

  if (r.notes) {
    doc.text("Observações:", margin, y);
    y += 5;
    const lines = doc.splitTextToSize(r.notes, pageW - 28);
    doc.text(lines, margin, y);
  }
  return doc;
}

/** Browser entry point: builds the PDF and triggers a download. */
export async function generateOrderPdf(
  r: OrderPdfRow,
  company?: PdfCompany | null,
): Promise<void> {
  const doc = await buildOrderPdf(r, { company });
  const isClosed = CLOSED_STATUSES.has(r.status ?? "");
  doc.save(`${isClosed ? "pedido" : "orcamento"}-${r.number ?? r.id}.pdf`);
}
