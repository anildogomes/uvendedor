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

/**
 * Draws the repeating table header (column titles) at the current y position.
 * Returns the y position after the header + rule.
 */
function drawTableHeader(doc: jsPDF, y: number, margin: number, pageW: number): number {
  // Column positions
  const colNum   = margin + 4;          // centered
  const colSku   = colNum + 10;         // 18mm
  const colDesc  = colSku + 23;         // 41mm
  const colPrice = colDesc + 66;        // 107mm
  const colQty   = colPrice + 28;       // 135mm
  const colSub   = pageW - margin;       // 196mm (right-aligned)

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(100, 100, 100);
  doc.text("Nº", colNum, y, { align: "center" });
  doc.text("REF.", colSku, y, { align: "center" });
  doc.text("PRODUTO / DESCRIÇÃO", colDesc, y);
  doc.text("PREÇO UNIT.", colPrice, y, { align: "right" });
  doc.text("QTD.", colQty, y, { align: "center" });
  doc.text("SUBTOTAL", colSub, y, { align: "right" });

  y += 3;
  doc.setDrawColor(180, 180, 180);
  doc.setLineWidth(0.4);
  doc.line(margin, y, pageW - margin, y);

  // Vertical divider between description and numeric columns
  doc.setLineWidth(0.15);
  doc.line(colPrice - 2, margin, colPrice - 2, 285);

  return y + 4;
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

  // ── Meta info ──
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.setTextColor(30, 30, 30);
  doc.text(`Cliente: ${r.customer_name ?? "-"}`, margin, y);
  y += 6;
  doc.setFontSize(10);
  doc.setTextColor(80, 80, 80);
  doc.text(`Data: ${formatDate(r.created_at)}`, margin, y);
  y += 6;
  if (r.expected_delivery) {
    doc.text(`Previsão de entrega: ${formatDate(r.expected_delivery)}`, margin, y);
    y += 6;
  }
  y += 4;

  // ── Table header ──
  y = drawTableHeader(doc, y, margin, pageW);

  // ── Column layout constants (must match drawTableHeader) ──
  const colNum   = margin + 4;    // 18mm
  const colSku   = colNum + 10;   // 28mm
  const colDesc  = colSku + 23;   // 51mm
  const colPrice = colDesc + 66;  // 117mm
  const colQty   = colPrice + 28; // 145mm
  const colSub   = pageW - margin; // 196mm

  // Hard caps — descriptions and names MUST NOT bleed into numeric columns
  const descMaxW = colPrice - colDesc - 3;   // ~63mm max for description
  const nameMaxW = descMaxW;                 // product name shares the description lane

  // ── Helpers ──
  const seq = (n: number) => String(n).padStart(2, "0");

  /**
   * Wraps product name into at most 2 lines.
   * Never returns more than 2 lines so the row height stays bounded.
   */
  const wrapName = (name: string): string[] => {
    const sizes = [10, 9, 8];
    for (const size of sizes) {
      doc.setFontSize(size);
      const lines = doc.splitTextToSize(name, nameMaxW) as string[];
      if (lines.length <= 2) return lines;
    }
    doc.setFontSize(8);
    return (doc.splitTextToSize(name, nameMaxW) as string[]).slice(0, 2);
  };

  /**
   * Wraps the description into at most 4 lines.
   * Returns an empty array if there is no description.
   * Each line takes ~3.2mm of height.
   */
  const wrapDesc = (desc: string): string[] => {
    if (!desc) return [];
    doc.setFontSize(7);
    const lines = doc.splitTextToSize(desc, descMaxW) as string[];
    return lines.slice(0, 4);
  };

  /**
   * Calculates the total row height based on the number of wrapped lines.
   * Minimum height: 10mm. Each extra line adds ~3.2mm.
   */
  const calcRowH = (nameLines: string[], descLines: string[]): number => {
    const base = 10; // minimum row height in mm
    const extraName = Math.max(0, nameLines.length - 1) * 3.8;
    const extraDesc = descLines.length * 3.2;
    return base + extraName + extraDesc;
  };

  /**
   * Draws the numeric columns (price, qty, subtotal) vertically centered
   * relative to itemH. midY is the vertical center of the item block.
   */
  const drawNumeric = (price: number, qty: number, midY: number) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(30, 30, 30);
    doc.text(brl.format(price), colPrice, midY, { align: "right" });
    doc.text(String(qty), colQty, midY, { align: "center" });
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.text(brl.format(qty * price), colSub, midY, { align: "right" });
  };

  /**
   * Force-adds a new page and draws the table header there.
   * Returns the y position below the header rule.
   */
  const newPage = (): number => {
    doc.addPage();
    const headerY = drawBrandHeader(doc, opts.company, {
      margin,
      logoDataUrl: logoDataUrl ?? undefined,
      subtitle: docTitle,
    });
    return drawTableHeader(doc, headerY + 6, margin, pageW);
  };

  // ── Items ──
  const items = r.quote_items ?? [];
  items.forEach((item, idx) => {
    const qty    = Number(item.quantity ?? 0);
    const price  = Number(item.price ?? 0);
    const sku    = (item.product_sku ?? "—").slice(0, 16);

    const nameLines  = wrapName(item.product_name ?? "-");
    const descLines  = wrapDesc(item.description ?? "");
    const itemH      = calcRowH(nameLines, descLines);

    // ── Page break: ensure the entire item fits, otherwise go to new page ──
    if (y + itemH + 6 > 268) {
      y = newPage();
    }

    const itemTop = y;
    const midY    = itemTop + itemH / 2;

    // ── Sequence number (01, 02, ...) ──
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(60, 60, 60);
    doc.text(seq(idx + 1), colNum, midY, { align: "center" });

    // ── SKU (reference) ──
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(120, 120, 120);
    doc.text(sku, colSku, midY, { align: "center" });

    // ── Product name ──
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(20, 20, 20);
    doc.text(nameLines, colDesc, itemTop + 3.5);

    // ── Description (gray, smaller) ──
    if (descLines.length > 0) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(120, 120, 120);
      doc.text(descLines, colDesc, itemTop + 3.5 + nameLines.length * 3.8);
      doc.setTextColor(20, 20, 20);
    }

    // ── Numeric columns (centered vertically) ──
    drawNumeric(price, qty, midY);

    // ── Row separator ──
    y += itemH + 2;
    doc.setDrawColor(225, 225, 225);
    doc.setLineWidth(0.12);
    doc.line(margin, y - 1, pageW - margin, y - 1);
  });

  // ── Totals ──
  y += 2;
  doc.setDrawColor(30, 30, 30);
  doc.setLineWidth(0.4);
  doc.line(margin, y, pageW - margin, y);
  y += 6;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(20, 20, 20);
  if (Number(r.discount ?? 0) > 0) {
    doc.text(`Desconto: ${brl.format(Number(r.discount))}`, pageW - margin, y, { align: "right" });
    y += 7;
  }
  doc.text(`Total: ${brl.format(Number(r.total ?? 0))}`, pageW - margin, y, { align: "right" });
  y += 8;

  // ── Payment terms ──
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(60, 60, 60);
  if ((r.installments ?? 1) > 1) {
    doc.text(`Pagamento: ${r.installments}x a cada ${r.interval_days} dias`, margin, y);
    y += 6;
  }

  // ── Due dates (vertical list) ──
  const dueDates = computeDueDates(r);
  if (dueDates.length > 0) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text(dueDates.length > 1 ? "Vencimentos:" : "Vencimento:", margin, y);
    y += 5;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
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
    doc.setFontSize(10);
    doc.text("Observações:", margin, y);
    y += 5;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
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
