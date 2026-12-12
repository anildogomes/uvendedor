import jsPDF from "jspdf";
import { drawBrandHeader, loadImageDataUrl } from "./pdf-header";

export type CatalogProduct = {
  id: string;
  name: string;
  sku?: string | null;
  brand?: string | null;
  price: number | string;
  stock?: number | null;
  image_url?: string | null;
};

export type CatalogFormat = "list" | "grid" | "grid-no-price";

type PriceList = {
  id: string;
  name: string;
  adjustment_type: string | null;
  adjustment_percent: number | null;
};

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/**
 * Aplica o percentual da lista de preços sobre o preço base.
 * Regra única do app: `DECREASE` subtui o percentual; qualquer outro
 * tipo (`INCREASE`) soma.
 * Exposta para permitir reuso e testes unitários.
 */
export function applyPriceAdjustment(basePrice: number, priceList: PriceList | null): number {
  if (!priceList || !priceList.adjustment_percent) return basePrice;
  const percent = Math.abs(Number(priceList.adjustment_percent));
  const isDecrease = (priceList.adjustment_type || "").toUpperCase() === "DECREASE";
  return isDecrease ? basePrice * (1 - percent / 100) : basePrice * (1 + percent / 100);
}

export async function generateCatalogPdf(
  products: CatalogProduct[],
  format: CatalogFormat,
  opts: {
    title?: string;
    company?: { name?: string | null; logoUrl?: string | null };
    hidePrices?: boolean;
    priceList?: PriceList | null;
    /**
     * `true` quando os preços recebidos JÁ estão ajustados pela lista de
     * preços (é o caso do catálogo gerado a partir da tela do dashboard,
     * que aplica o mesmo ajuste exibido na grade). Evita aplicar o
     * percentual duas vezes e mantém a impressão idêntica à tela.
     */
    pricesAlreadyAdjusted?: boolean;
  } = {},
) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 10;
  const title = opts.title ?? "Catálogo de Produtos";
  const companyName = opts.company?.name ?? "";
  const logoDataUrl = opts.company?.logoUrl ? await loadImageDataUrl(opts.company.logoUrl) : null;
  const hasBrand = !!(logoDataUrl || companyName);
  const headerH = hasBrand ? 20 : 10;
  const hidePrices = opts.hidePrices ?? false;
  const priceList = opts.priceList ?? null;

  // Apply price adjustments
  const pricesAlreadyAdjusted = opts.pricesAlreadyAdjusted ?? false;
  const adjustedProducts = products.map((p) => ({
    ...p,
    price: hidePrices
      ? null
      : pricesAlreadyAdjusted
        ? Number(p.price)
        : applyPriceAdjustment(Number(p.price), priceList),
  }));

  // Pre-load product images (skip for list format — text only)
  const imageCache = new Map<string, string | null>();
  if (format !== "list") {
    await Promise.all(
      adjustedProducts.map(async (p) => {
        if (p.image_url && !imageCache.has(p.image_url)) {
          imageCache.set(p.image_url, await loadImageDataUrl(p.image_url));
        }
      }),
    );
  }

  // Unified brand header used in every CRM PDF (logo + company trade name).
  const drawHeader = () => {
    drawBrandHeader(doc, { name: companyName, logoUrl: opts.company?.logoUrl ?? null }, {
      margin,
      logoDataUrl,
      subtitle: title,
    });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(120);
    doc.text(new Date().toLocaleDateString("pt-BR"), pageW - margin, margin + 4, { align: "right" });
    doc.setTextColor(0);
  };


  const drawFooter = (page: number, total: number) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(140);
    doc.text(`Página ${page} de ${total}`, pageW / 2, pageH - 5, { align: "center" });
    doc.setTextColor(0);
  };

  const drawHeaderPageNum = (page: number, total: number) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(140);
    doc.text(`Página ${page}/${total}`, pageW - margin, margin + 9, { align: "right" });
    doc.setTextColor(0);
  };

  if (format === "list") {
    const rowH = 10;
    const startY = margin + headerH;
    let y = startY;
    drawHeader();
    // Table header
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(80);
    const colRef = margin;
    const colName = margin + 28;
    const colBrand = pageW - margin - 60;
    const colStock = pageW - margin - 28;
    const colPrice = pageW - margin;
    doc.text("Ref", colRef, y);
    doc.text("Produto", colName, y);
    doc.text("Marca", colBrand, y);
    doc.text("Qtd", colStock, y, { align: "right" });
    doc.text("Preço", colPrice, y, { align: "right" });
    doc.setTextColor(0);
    doc.setDrawColor(200);
    doc.line(margin, y + 1.5, pageW - margin, y + 1.5);
    y += 6;

    for (const p of adjustedProducts) {
      if (y + rowH > pageH - 12) {
        doc.addPage();
        drawHeader();
        y = startY + 6;
      }
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.text(String(p.sku ?? "-"), colRef, y);
      doc.setFont("helvetica", "normal");
      const nameLines = doc.splitTextToSize(p.name, colBrand - colName - 2);
      doc.text(nameLines.slice(0, 1), colName, y);
      doc.setFontSize(8);
      doc.setTextColor(110);
      if (p.brand) doc.text(String(p.brand), colBrand, y);
      if (p.stock != null) doc.text(`${p.stock}`, colStock, y, { align: "right" });
      doc.setTextColor(0);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.setTextColor(238, 77, 45);
      if (p.price != null) {
        doc.text(brl.format(p.price), colPrice, y, { align: "right" });
      }
      doc.setTextColor(0);
      doc.setDrawColor(235);
      doc.line(margin, y + 2, pageW - margin, y + 2);
      y += rowH;
    }
  } else {
    // grid 3 cols x 4 rows
    const cols = 4;
    const rows = 4;
    const gap = 4;
    const gridW = pageW - margin * 2;
    const gridH = pageH - (margin + headerH) - 12;
    const cellW = (gridW - gap * (cols - 1)) / cols;
    const cellH = (gridH - gap * (rows - 1)) / rows;
    const startY = margin + headerH;
    const showPrice = format === "grid";

    adjustedProducts.forEach((p, i) => {
      const pageIdx = Math.floor(i / (cols * rows));
      const idx = i % (cols * rows);
      if (idx === 0) {
        if (i !== 0) doc.addPage();
        drawHeader();
      }
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      const x = margin + c * (cellW + gap);
      const y = startY + r * (cellH + gap);

      doc.setDrawColor(225);
      doc.rect(x, y, cellW, cellH);

      const imgH = cellH * 0.6;
      const img = p.image_url ? imageCache.get(p.image_url) : null;
      if (img) {
        try { doc.addImage(img, "JPEG", x + 2, y + 2, cellW - 4, imgH - 4); } catch { /* imagem inválida: mantém o placeholder */ }
      } else {
        doc.setFillColor(245, 245, 245);
        doc.rect(x + 2, y + 2, cellW - 4, imgH - 4, "F");
      }

      let ty = y + imgH + 4;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.setTextColor(37, 99, 235);
      doc.text(`Ref: ${p.sku ?? "-"}`, x + 2, ty);
      doc.setTextColor(0);
      ty += 4;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      const name = doc.splitTextToSize(p.name, cellW - 4);
      doc.text(name.slice(0, 2), x + 2, ty);
      ty += name.slice(0, 2).length * 3.2 + 1;
      if (p.brand) {
        doc.setFontSize(7);
        doc.setTextColor(120);
        doc.text(String(p.brand), x + 2, ty);

        doc.setTextColor(0);
      }
      if (showPrice && p.price != null) {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(10);
        doc.setTextColor(238, 77, 45);
        doc.text(brl.format(p.price), x + cellW - 2, y + cellH - 2, { align: "right" });
        doc.setTextColor(0);
      }
    });
  }

  const total = doc.getNumberOfPages();
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    drawHeaderPageNum(i, total);
    drawFooter(i, total);
  }

  const stamp = new Date().toISOString().slice(0, 10);
  // Browser-only side-effect: trigger download. In Node (tests) just return.
  if (typeof window !== "undefined") {
    doc.save(`catalogo-${stamp}.pdf`);
  }
  return doc;
}
