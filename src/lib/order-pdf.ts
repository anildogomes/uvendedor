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
  logoDataUrl?: string | null;
}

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
  doc.setFontSize(10);
  doc.text("Itens", margin, y);
  y += 6;

  // Column layout (left to right):
  // Nº | Ref | Produto / Descrição | Preço Unit. | Qtd | Subtotal
  // Widths: Nº=8, Ref=25, Desc=65, Preço Unit.=26, Qtd=12, Subtotal=26
  const colNum    = margin;              // 14mm
  const colSku    = colNum + 9;          // 23mm
  const colDesc   = colSku + 26;        // 49mm
  const colPrice  = colDesc + 66;        // 115mm
  const colQty    = colPrice + 27;       // 142mm
  const colSub    = pageW - margin;       // 196mm

  // Effective max widths
  const descMaxW  = colPrice - colDesc - 3;   // description capped — never hits price column
  const nameMaxW  = colPrice - colDesc - 3;   // product name fits in description area

  // ── Table header ──
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(80, 80, 80);
  doc.text("Nº", colNum, y, { align: "center" });
  doc.text("Ref", colSku, y, { align: "center" });
  doc.text("Produto / Descrição", colDesc, y);
  doc.text("Preço Unit.", colPrice, y, { align: "right" });
  doc.text("Qtd", colQty, y, { align: "center" });
  doc.text("Subtotal", colSub, y, { align: "right" });
  y += 3;

  doc.setDrawColor(180, 180, 180);
  doc.setLineWidth(0.4);
  doc.line(margin, y, pageW - margin, y);   // full-width header rule

  // Vertical divider between description and numeric columns
  doc.setLineWidth(0.2);
  doc.line(colPrice - 2, margin, colPrice - 2, 280);

  y += 4;

  // ── Helpers ──
  const wrapName = (name: string, maxW: number): string[] => {
    for (const size of [10, 9, 8]) {
      doc.setFontSize(size);
      const lines = doc.splitTextToSize(name, maxW) as string[];
      if (lines.length <= 2) return lines;
    }
    doc.setFontSize(8);
    const lines = doc.splitTextToSize(name, maxW) as string[];
    return lines.slice(0, 2);
  };

  const wrapDesc = (desc: string, maxW: number): string[] => {
    if (!desc) return [];
    doc.setFontSize(7);
    const lines = doc.splitTextToSize(desc, maxW) as string[];
    return lines.slice(0, 2);
  };

  // ── Items ──
  (r.quote_items ?? []).forEach((item, idx) => {
    const qty   = Number(item.quantity ?? 0);
    const price = Number(item.price ?? 0);
    const sku   = (item.product_sku ?? "—").slice(0, 16);

    const nameLines  = wrapName(item.product_name ?? "-", nameMaxW);
    const descLines = wrapDesc(item.description ?? "", descMaxW);
    const nameLineH = 3.8;
    const descLineH = 3.2;
    const itemH     = Math.max(
      8,
      nameLines.length * nameLineH + (descLines.length > 0 ? descLines.length * descLineH + 1 : 0),
    );

    // ── Nº (sequence) ──
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(100, 100, 100);
    doc.text(String(idx + 1), colNum + 4, y + itemH / 2, { align: "center" });

    // ── SKU ──
    doc.setFontSize(7.5);
    doc.setTextColor(140, 140, 140);
    doc.text(sku, colSku, y + itemH / 2, { align: "center" });

    // ── Product name ──
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(0, 0, 0);
    doc.text(nameLines, colDesc, y + 3);

    // ── Description (gray, smaller) ──
    if (descLines.length > 0) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(130, 130, 130);
      doc.text(descLines, colDesc, y + 3 + nameLines.length * nameLineH);
      doc.setTextColor(0, 0, 0);
    }

    // ── Numeric columns: vertically centered ──
    const midY = y + itemH / 2;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(0, 0, 0);
    doc.text(brl.format(price), colPrice, midY, { align: "right" });
    doc.text(String(qty), colQty, midY, { align: "center" });
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.text(brl.format(qty * price), colSub, midY, { align: "right" });

    // ── Item separator ──
    y += itemH + 2;
    doc.setDrawColor(220, 220, 220);
    doc.setLineWidth(0.15);
    doc.line(margin, y - 1, pageW - margin, y - 1);

    // ── Page break ──
    if (y > 268) {
      doc.addPage();
      y = 18;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.setTextColor(80, 80, 80);
      doc.text("Nº", colNum, y, { align: "center" });
      doc.text("Ref", colSku, y, { align: "center" });
      doc.text("Produto / Descrição", colDesc, y);
      doc.text("Preço Unit.", colPrice, y, { align: "right" });
      doc.text("Qtd", colQty, y, { align: "center" });
      doc.text("Subtotal", colSub, y, { align: "right" });
      y += 3;
      doc.setDrawColor(180, 180, 180);
      doc.setLineWidth(0.4);
      doc.line(margin, y, pageW - margin, y);
      y += 5;
    }
  });

  // ── Totals ──
  doc.setDrawColor(0, 0, 0);
  y += 2;
  doc.setLineWidth(0.4);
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

  // ── Payment terms ──
  doc.setFont("helvetica", "normal");
  if ((r.installments ?? 1) > 1) {
    doc.text(`Pagamento: ${r.installments}x a cada ${r.interval_days} dias`, margin, y);
    y += 6;
  }

  // ── Due dates (vertical) ──
  const dueDates = computeDueDates(r);
  if (dueDates.length > 0) {
    doc.setFont("helvetica", "bold");
    doc.text(dueDates.length > 1 ? "Vencimentos:" : "Vencimento:", margin, y);
    y += 5;
    doc.setFont("helvetica", "normal");
    dueDates.forEach((d, i) => {
      const label =
        dueDates.length > 1
          ? `Parcela ${i + 1}/${dueDates.length} - ${formatDueDate(d)}`
          : `Vencimento: ${formatDueDate(d)}`;
      doc.text(label, margin, y);
      y += 5;
    });
    y += 2;
  }

  // ── Notes ──
  if (r.notes) {
    doc.setFont("helvetica", "bold");
    doc.text("Observações:", margin, y);
    y += 5;
    doc.setFont("helvetica", "normal");
    const lines = doc.splitTextToSize(r.notes, pageW - 28);
    doc.text(lines, margin, y);
  }

  return doc;
}

export async function generateOrderPdf(
  r: OrderPdfRow,
  company?: PdfCompany | null,
): Promise<void> {
  const doc = await buildOrderPdf(r, { company });
  const isClosed = CLOSED_STATUSES.has(r.status ?? "");
  doc.save(`${isClosed ? "pedido" : "orcamento"}-${r.number ?? r.id}.pdf`);
}
