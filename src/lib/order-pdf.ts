import jsPDF from "jspdf";
import { drawBrandHeader, loadImageDataUrl, type PdfCompany } from "./pdf-header";
import { computeDueDates, formatDueDate } from "./due-dates";

export interface OrderPdfItem {
  product_name?: string | null;
  product_sku?: string | null;
  quantity?: number | string | null;
  price?: number | string | null;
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
  // Colunas: Nº  Ref  Produto  Preço  Qtd  Subtotal

  // Colunas com larguras fixas e responsivas à página (âncora à direita).
  // Reserva espaço para Preço/Qtd/Subtotal; o restante fica para o nome.
  const colNum = margin;
  const colSku = margin + 8;
  const colName = margin + 32;
  const colSub = pageW - margin;
  const colQty = colSub - 28;
  const colPrice = colQty - 22;
  const nameMaxW = colPrice - colName - 8;
  doc.text("Nº", colNum, y);
  doc.text("Ref", colSku, y);
  doc.text("Produto", colName, y);
  doc.text("Preço", colPrice, y, { align: "right" });
  doc.text("Qtd", colQty, y, { align: "right" });
  doc.text("Subtotal", colSub, y, { align: "right" });
  y += 2;
  doc.line(margin, y, pageW - margin, y);
  y += 5;

  // Quebra do nome com redução automática de fonte (10→9→8) e, no limite,
  // truncamento com "…" para nunca invadir as colunas numéricas.
  const wrapName = (name: string): { lines: string[]; size: number } => {
    for (const size of [10, 9, 8]) {
      doc.setFontSize(size);
      const lines = doc.splitTextToSize(name, nameMaxW) as string[];
      if (lines.length <= 2) return { lines, size };
    }
    doc.setFontSize(8);
    const lines = doc.splitTextToSize(name, nameMaxW) as string[];
    const kept = lines.slice(0, 2);
    let last = kept[1] ?? "";
    while (last.length > 0 && doc.getTextWidth(last + "…") > nameMaxW) {
      last = last.slice(0, -1);
    }
    kept[1] = last + "…";
    return { lines: kept, size: 8 };
  };

  (r.quote_items ?? []).forEach((i, idx) => {
    const qty = Number(i.quantity ?? 0);
    const price = Number(i.price ?? 0);
    const sku = (i.product_sku ?? "—").slice(0, 14);
    const { lines: nameLines, size: nameSize } = wrapName(i.product_name ?? "-");
    const lineH = nameSize * 0.5;
    const rowH = Math.max(6, nameLines.length * lineH + 1);

    doc.setFontSize(10);
    doc.text(String(idx + 1), colNum, y);
    doc.text(sku, colSku, y);
    doc.setFontSize(nameSize);
    doc.text(nameLines, colName, y);
    doc.setFontSize(10);
    doc.text(brl.format(price), colPrice, y, { align: "right" });
    doc.text(String(qty), colQty, y, { align: "right" });
    doc.text(brl.format(qty * price), colSub, y, { align: "right" });
    y += rowH;
    if (y > 270) {
      doc.addPage();
      y = 15;
    }
  });
  y += 4;
  doc.line(margin, y, pageW - margin, y);
  y += 6;
  doc.setFontSize(11);
  if (Number(r.discount ?? 0) > 0) {
    doc.text(`Desconto: ${brl.format(Number(r.discount))}`, pageW - margin, y, { align: "right" });
    y += 6;
  }
  doc.setFont("helvetica", "bold");
  doc.text(`Total: ${brl.format(Number(r.total ?? 0))}`, pageW - margin, y, { align: "right" });
  y += 8;
  doc.setFont("helvetica", "normal");
  if ((r.installments ?? 1) > 1) {
    doc.text(`Pagamento: ${r.installments}x a cada ${r.interval_days} dias`, margin, y);
    y += 6;
  }

  // Datas de vencimento das parcelas — mesma fonte de verdade da UI.
  const dueDates = computeDueDates(r);
  if (dueDates.length > 0) {
    doc.setFont("helvetica", "bold");
    doc.text(dueDates.length > 1 ? "Vencimentos:" : "Vencimento:", margin, y);
    y += 5;
    doc.setFont("helvetica", "normal");
    const formatted = dueDates.map((d, i) =>
      dueDates.length > 1 ? `${i + 1}/${dueDates.length} ${formatDueDate(d)}` : formatDueDate(d),
    );
    const wrapped = doc.splitTextToSize(formatted.join("   •   "), pageW - 28);
    doc.text(wrapped, margin, y);
    y += wrapped.length * 5 + 2;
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
