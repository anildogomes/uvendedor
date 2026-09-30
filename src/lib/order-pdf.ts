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
 * Column layout (in mm, from left edge of page).
 * Total usable width = pageW - 2*margin ≈ 182mm on A4.
 *
 * Layout: Nº | REF. | PRODUTO / DESCRIÇÃO | PREÇO UNIT. | QTD. | SUBTOTAL
 */
function colPositions(pageW: number, margin: number) {
  const usable = pageW - margin * 2; // ~182mm
  // Proporções corrigidas: descrição menor, preço/subtotal com espaço adequado
  const numW   = Math.round(usable * 0.05); //  9mm  — Nº (sequência)
  const skuW   = Math.round(usable * 0.13); // 24mm  — REF.
  const descW  = Math.round(usable * 0.40); // 73mm  — PRODUTO / DESCRIÇÃO
  const priceW = Math.round(usable * 0.17); // 31mm  — PREÇO UNIT.
  const qtyW   = Math.round(usable * 0.09); // 16mm  — QTD.
  const subW   = usable - numW - skuW - descW - priceW - qtyW; // ~29mm — SUBTOTAL

  return {
    colNum:   margin,
    colSku:   margin + numW,
    colDesc:  margin + numW + skuW,
    colPrice: margin + numW + skuW + descW,
    colQty:   margin + numW + skuW + descW + priceW,
    colSub:   pageW - margin,
    // Larguras efetivas para splitTextToSize (com margem de segurança)
    descMaxW: descW - 3,
    nameMaxW: descW - 3,
    skuMaxW:  skuW - 3,
  };
}

/**
 * Draws the repeating table header at the current y position.
 * Returns the y position after the header + rule.
 */
function drawTableHeader(
  doc: jsPDF,
  y: number,
  pageW: number,
  margin: number,
  cols: ReturnType<typeof colPositions>,
): number {
  const headerY = y + 4;

  // Fundo cinza claro para o cabeçalho
  doc.setFillColor(248, 249, 250);
  doc.rect(margin, y, pageW - margin * 2, 9, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(80, 80, 80);

  doc.text("Nº", cols.colNum, headerY, { align: "center" });
  doc.text("REF.", cols.colSku, headerY, { align: "center" });
  doc.text("PRODUTO / DESCRIÇÃO", cols.colDesc, headerY);
  doc.text("PREÇO UNIT.", cols.colQty - 2, headerY, { align: "right" });
  doc.text("QTD.", cols.colQty + (cols.colSub - cols.colQty) / 2, headerY, { align: "center" });
  doc.text("SUBTOTAL", cols.colSub, headerY, { align: "right" });

  y += 9;
  doc.setDrawColor(200, 200, 200);
  doc.setLineWidth(0.4);
  doc.line(margin, y, pageW - margin, y);

  return y + 5;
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

  const cols = colPositions(pageW, margin);

  let y = drawBrandHeader(doc, opts.company, {
    margin,
    logoDataUrl,
    subtitle: docTitle,
  });

  // ── Meta info ──
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(50, 50, 50);
  doc.text(`Cliente: ${r.customer_name ?? "—"}`, margin, y);
  y += 5;
  doc.setFontSize(9);
  doc.setTextColor(110, 110, 110);
  doc.text(`Data: ${formatDate(r.created_at)}`, margin, y);
  y += 5;
  if (r.expected_delivery) {
    doc.text(`Previsão de entrega: ${formatDate(r.expected_delivery)}`, margin, y);
    y += 5;
  }
  y += 4;

  // ── Table header ──
  y = drawTableHeader(doc, y, pageW, margin, cols);

  // ── Helpers ──
  const seq = (n: number) => String(n).padStart(2, "0");

  /** Wraps product name into at most 2 lines, bounded height. */
  const wrapName = (name: string): string[] => {
    const sizes = [10, 9, 8];
    for (const size of sizes) {
      doc.setFontSize(size);
      const lines = doc.splitTextToSize(name, cols.nameMaxW) as string[];
      if (lines.length <= 2) return lines;
    }
    doc.setFontSize(8);
    return (doc.splitTextToSize(name, cols.nameMaxW) as string[]).slice(0, 2);
  };

  /** Wraps description into at most 5 lines. */
  const wrapDesc = (desc: string): string[] => {
    if (!desc) return [];
    doc.setFontSize(7);
    const lines = doc.splitTextToSize(desc, cols.descMaxW) as string[];
    return lines.slice(0, 5);
  };

  /**
   * Calculates row height based on wrapped lines.
   * Base: 12mm. Each extra name line: 3.5mm. Each desc line: 3mm.
   */
  const calcRowH = (nameLines: string[], descLines: string[]): number => {
    const base = 12;
    const extraName = Math.max(0, nameLines.length - 1) * 3.5;
    const extraDesc = descLines.length * 3.0;
    return base + extraName + extraDesc;
  };

  /**
   * Draws numeric columns (price, qty, subtotal) right-aligned
   * within their respective column boundaries, with internal padding.
   */
  const drawNumeric = (price: number, qty: number, midY: number) => {
    const priceX = cols.colPrice;       // início da coluna de preço
    const priceMaxW = cols.colQty - cols.colPrice - 2; // espaço até QTD (2mm margem)
    const subX = cols.colQty;           // início da coluna de subtotal
    const subMaxW = cols.colSub - cols.colQty - 2;    // espaço até fim (2mm margem)

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(40, 40, 40);

    // Preço Unit. — alinhado à direita dentro da coluna
    doc.text(brl.format(price), priceX + priceMaxW, midY, { align: "right" });

    // Qtd. — centralizado na coluna
    doc.text(String(qty), cols.colQty + (cols.colSub - cols.colQty) / 2, midY, { align: "center" });

    // Subtotal — alinhado à direita dentro da coluna
    doc.setFont("helvetica", "bold");
    doc.text(brl.format(qty * price), cols.colSub, midY, { align: "right" });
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
    return drawTableHeader(doc, headerY + 6, pageW, margin, cols);
  };

  // ── Items ──
  const items = r.quote_items ?? [];
  items.forEach((item, idx) => {
    const qty   = Number(item.quantity ?? 0);
    const price = Number(item.price ?? 0);

    // SKU truncado com margem de segurança
    const sku = (item.product_sku ?? "—").slice(0, 12);

    const nameLines  = wrapName(item.product_name ?? "-");
    const descLines  = wrapDesc(item.description ?? "");
    const itemH      = calcRowH(nameLines, descLines);

    // Page break: garantir que o item completo caiba
    if (y + itemH + 4 > 268) {
      y = newPage();
    }

    const itemTop = y;
    const midY    = itemTop + itemH / 2;

    // Linha de fundo da célula (background branco para isolar visualmente)
    doc.setFillColor(255, 255, 255);
    doc.rect(margin, itemTop, pageW - margin * 2, itemH, "F");

    // Linha vertical divisória: entre descrição e preço (proteção visual)
    doc.setDrawColor(220, 220, 220);
    doc.setLineWidth(0.15);
    doc.line(cols.colPrice - 1, itemTop, cols.colPrice - 1, itemTop + itemH);

    // Nº — sequencial, centralizado
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(80, 80, 80);
    doc.text(seq(idx + 1), cols.colNum + (cols.colSku - cols.colNum) / 2, midY, { align: "center" });

    // REF. — centralizado na coluna
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(130, 130, 130);
    doc.text(sku, cols.colSku + (cols.colDesc - cols.colSku) / 2, midY, { align: "center" });

    // Nome do produto — alinhado à esquerda, topo da célula
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(25, 25, 25);
    doc.text(nameLines, cols.colDesc, itemTop + 4);

    // Descrição (cinza, menor) — abaixo do nome
    if (descLines.length > 0) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(140, 140, 140);
      doc.text(descLines, cols.colDesc, itemTop + 4 + nameLines.length * 3.5);
    }

    // Colunas numéricas — alinhadas à direita/dentro dos limites
    drawNumeric(price, qty, midY);

    // Linha separadora horizontal entre itens
    y += itemH + 1;
    doc.setDrawColor(235, 235, 235);
    doc.setLineWidth(0.15);
    doc.line(margin, y - 0.5, pageW - margin, y - 0.5);
  });

  // ── Totais ──
  y += 3;
  // Linha mais espessa acima do bloco de totais
  doc.setDrawColor(50, 50, 50);
  doc.setLineWidth(0.5);
  doc.line(margin, y, pageW - margin, y);
  y += 8;

  const totalLabelX = pageW - margin - (cols.colSub - cols.colPrice) - 6;

  // Subtotal
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(70, 70, 70);
  const subtotal = items.reduce((s, i) => s + Number(i.quantity ?? 0) * Number(i.price ?? 0), 0);
  doc.text("Subtotal:", totalLabelX, y, { align: "right" });
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(40, 40, 40);
  doc.text(brl.format(subtotal), cols.colSub, y, { align: "right" });
  y += 7;

  // Desconto
  if (Number(r.discount ?? 0) > 0) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(70, 70, 70);
    doc.text("Desconto:", cols.colSub - (cols.colSub - totalLabelX) / 2 - 6, y, { align: "right" });
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(220, 60, 60);
    doc.text(`− ${brl.format(Number(r.discount))}`, cols.colSub, y, { align: "right" });
    y += 7;
  }

  // Total — maior, negrito, destacado
  doc.setFillColor(248, 249, 250);
  doc.rect(margin, y - 4, pageW - margin * 2, 10, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.setTextColor(25, 25, 25);
  doc.text("TOTAL:", totalLabelX, y + 1, { align: "right" });
  doc.setFontSize(13);
  doc.text(brl.format(Number(r.total ?? 0)), cols.colSub, y + 1, { align: "right" });
  y += 12;

  // ── Parcelamento ──
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(80, 80, 80);
  if ((r.installments ?? 1) > 1) {
    doc.text(`Pagamento: ${r.installments}x a cada ${r.interval_days} dias`, margin, y);
    y += 6;
  }

  // ── Vencimentos (lista vertical) ──
  const dueDates = computeDueDates(r);
  if (dueDates.length > 0) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.text(dueDates.length > 1 ? "Vencimentos:" : "Vencimento:", margin, y);
    y += 5;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    dueDates.forEach((d, i) => {
      const label =
        dueDates.length > 1
          ? `Parcela ${i + 1}/${dueDates.length} - ${formatDueDate(d)}`
          : `Vencimento: ${formatDueDate(d)}`;
      doc.text(label, margin, y);
      y += 4.5;
    });
    y += 2;
  }

  // ── Observações ──
  if (r.notes) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(50, 50, 50);
    doc.text("Observações:", margin, y);
    y += 5;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(80, 80, 80);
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
