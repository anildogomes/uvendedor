// Testes de geração de PDFs (orçamento/pedido e catálogo).
// Garante:
//  - cabeçalho unificado inclui logo + nome de fantasia da empresa
//  - campo "Status" nunca aparece em nenhum PDF exportado
//  - os vencimentos das parcelas aparecem no PDF e na UI (desktop e mobile)
import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { buildOrderPdf, type OrderPdfRow } from "../order-pdf";
import { generateCatalogPdf, type CatalogProduct } from "../catalog-pdf";
import { computeDueDates, formatDueDate } from "../due-dates";

// 1x1 PNG transparente
const TINY_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

// Extrai todos os textos visíveis do PDF inspecionando as streams do jsPDF.
// (Helvetica é WinAnsi puro, então conseguimos ler diretamente.)
function extractText(doc: { output: (k: "arraybuffer") => ArrayBuffer }): string {
  const buf = new Uint8Array(doc.output("arraybuffer"));
  const raw = new TextDecoder("latin1").decode(buf);
  const out: string[] = [];
  const re = /\(((?:\\.|[^()\\])*)\)\s*Tj/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)) !== null) {
    out.push(
      m[1]
        .replace(/\\\(/g, "(")
        .replace(/\\\)/g, ")")
        .replace(/\\\\/g, "\\"),
    );
  }
  return out.join("\n");
}

// Conta operadores `Do` (uso de XObject — imagens). >0 indica que o logo foi inserido.
function imageCount(doc: { output: (k: "arraybuffer") => ArrayBuffer }): number {
  const raw = new TextDecoder("latin1").decode(new Uint8Array(doc.output("arraybuffer")));
  return (raw.match(/\/I\d+\s+Do/g) ?? []).length;
}

const COMPANY = { name: "Loja Exemplo LTDA", logoUrl: null };

const ORDER: OrderPdfRow = {
  id: "abc",
  number: 42,
  customer_name: "João da Silva",
  total: 250,
  discount: 0,
  status: "DRAFT",
  created_at: "2025-01-15T12:00:00Z",
  installments: 1,
  interval_days: 30,
  expected_delivery: null,
  notes: null,
  quote_items: [
    { product_name: "Produto A", product_sku: "A1", quantity: 2, price: 50 },
    { product_name: "Produto B", product_sku: "B1", quantity: 1, price: 150 },
  ],
};

describe("PDF de pedido e orçamento", () => {
  it("inclui o nome de fantasia da empresa e o logo no cabeçalho", async () => {
    const doc = await buildOrderPdf(ORDER, { company: COMPANY, logoDataUrl: TINY_PNG });
    const text = extractText(doc);

    expect(text).toContain(COMPANY.name);
    expect(imageCount(doc)).toBeGreaterThanOrEqual(1);
  });

  it("nunca exibe o campo Status", async () => {
    const doc = await buildOrderPdf(ORDER, { company: COMPANY, logoDataUrl: TINY_PNG });
    expect(/\bStatus\b/i.test(extractText(doc))).toBe(false);
  });

  it("mantém o nome da empresa sem logo (orçamento)", async () => {
    const doc = await buildOrderPdf({ ...ORDER, status: "SENT" }, {
      company: COMPANY,
      logoDataUrl: null,
    });
    const text = extractText(doc);
    expect(text).toContain(COMPANY.name);
    expect(/\bStatus\b/i.test(text)).toBe(false);
  });

  it("lista todas as datas de vencimento das parcelas", async () => {
    const parcelado: OrderPdfRow = {
      ...ORDER,
      installments: 3,
      interval_days: 30,
      created_at: "2025-01-10T12:00:00Z",
    };
    const doc = await buildOrderPdf(parcelado, { company: COMPANY, logoDataUrl: TINY_PNG });
    const text = extractText(doc);

    expect(text).toMatch(/Vencimentos/);
    const dates = computeDueDates(parcelado).map(formatDueDate);
    expect(dates.length).toBe(3);
    for (const date of dates) {
      expect(text).toContain(date);
    }
  });

  it("mostra um único vencimento à vista", async () => {
    const doc = await buildOrderPdf(
      { ...ORDER, installments: 1, interval_days: 30 },
      { company: COMPANY, logoDataUrl: TINY_PNG },
    );
    expect(extractText(doc)).toMatch(/Vencimento:/);
  });
});

describe("PDF de catálogo", () => {
  it("inclui o nome de fantasia da empresa e não expõe Status", async () => {
    const products: CatalogProduct[] = [
      { id: "1", name: "Produto X", price: 99.9, sku: "X1" },
      { id: "2", name: "Produto Y", price: 199.9, sku: "Y1" },
    ];
    // logoUrl null evita fetch em ambiente de teste; validamos apenas o nome.
    const doc = await generateCatalogPdf(products, "list", { company: COMPANY });
    const text = extractText(
      doc as unknown as { output: (k: "arraybuffer") => ArrayBuffer },
    );

    expect(text).toContain(COMPANY.name);
    expect(/\bStatus\b/i.test(text)).toBe(false);
  });
});

describe("Vencimentos na UI de pedidos", () => {
  it("renderiza os vencimentos no expandido desktop e no sheet mobile", async () => {
    const src = await readFile(
      path.resolve("src/routes/app.$slug.orders.index.tsx"),
      "utf8",
    );

    const usages = (src.match(/computeDueDates\s*\(/g) ?? []).length;
    expect(usages).toBeGreaterThanOrEqual(2);

    const labels = (src.match(/Vencimentos?\b/g) ?? []).length;
    expect(labels).toBeGreaterThanOrEqual(2);
  });
});
