import type jsPDF from "jspdf";

export interface PdfCompany {
  name?: string | null;
  logoUrl?: string | null;
}

export interface BrandHeaderOptions {
  margin?: number;
  /** Optional subtitle (e.g. document title) drawn under the company name. */
  subtitle?: string | null;
  /** Pre-loaded data URL — avoids a fetch round-trip inside the renderer. */
  logoDataUrl?: string | null;
}

/** Browser-only: fetch an image URL and turn it into a data URL for jsPDF. */
export async function loadImageDataUrl(url: string | null | undefined): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { mode: "cors" });
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const r = new FileReader();
      r.onloadend = () => resolve(typeof r.result === "string" ? r.result : null);
      r.onerror = () => resolve(null);
      r.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/**
 * Draws a unified brand header (logo + company name) at the top of the page.
 * Returns the next available Y position. Used by every CRM PDF (orçamentos,
 * pedidos, catálogos) so the visual identity stays consistent.
 *
 * IMPORTANT: never draws the document status. Status is an internal field
 * and must not leak into shared/printed documents.
 */
export function drawBrandHeader(
  doc: jsPDF,
  company: PdfCompany | null | undefined,
  opts: BrandHeaderOptions = {},
): number {
  const margin = opts.margin ?? 14;
  const name = company?.name?.trim() || "";
  const logo = opts.logoDataUrl ?? null;
  const hasBrand = !!(name || logo);
  if (!hasBrand) return margin + 4;

  let textX = margin;
  const topY = margin;
  if (logo) {
    try {
      doc.addImage(logo, "PNG", margin, topY - 2, 14, 14);
      textX = margin + 17;
    } catch {
      // ignore logo failures, still render the name
    }
  }
  if (name) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text(name, textX, topY + 4);
  }
  if (opts.subtitle) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(120);
    doc.text(opts.subtitle, textX, topY + 9);
    doc.setTextColor(0);
  }
  const bottomY = topY + 14;
  const pageW = doc.internal.pageSize.getWidth();
  doc.setDrawColor(220);
  doc.line(margin, bottomY, pageW - margin, bottomY);
  doc.setDrawColor(0);
  return bottomY + 6;
}
