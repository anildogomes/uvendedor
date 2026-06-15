// Testes de geração de PDFs (orçamento/pedido e catálogo).
// Garante:
//  - cabeçalho unificado inclui logo + nome de fantasia da empresa
//  - campo "Status" nunca aparece em nenhum PDF exportado
// Rodar: bun src/lib/__tests__/pdf-export.test.ts

import { buildOrderPdf, type OrderPdfRow } from "../order-pdf";
import { generateCatalogPdf, type CatalogProduct } from "../catalog-pdf";

// 1x1 PNG transparente
const TINY_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

function fail(name: string, detail?: string): never {
  console.error(`  FAIL ${name}${detail ? " — " + detail : ""}`);
  process.exit(1);
}
function ok(name: string) {
  console.log(`  ok  ${name}`);
}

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

async function run() {
  // ─── PDF de pedido ───
  const orderDoc = await buildOrderPdf(ORDER, { company: COMPANY, logoDataUrl: TINY_PNG });
  const orderText = extractText(orderDoc);

  if (!orderText.includes(COMPANY.name)) {
    fail("pedido: cabeçalho contém nome de fantasia", orderText.slice(0, 200));
  }
  ok("pedido: cabeçalho contém nome de fantasia");

  if (imageCount(orderDoc) < 1) fail("pedido: cabeçalho inclui logo");
  ok("pedido: cabeçalho inclui logo");

  if (/\bStatus\b/i.test(orderText)) {
    fail("pedido: NÃO contém campo Status", orderText);
  }
  ok("pedido: NÃO contém campo Status");

  // ─── PDF de orçamento sem logo (apenas nome) ───
  const quoteDoc = await buildOrderPdf({ ...ORDER, status: "SENT" }, {
    company: COMPANY,
    logoDataUrl: null,
  });
  const quoteText = extractText(quoteDoc);
  if (!quoteText.includes(COMPANY.name)) fail("orçamento: nome de fantasia presente sem logo");
  if (/\bStatus\b/i.test(quoteText)) fail("orçamento: sem campo Status");
  ok("orçamento: nome presente, sem Status, sem logo");

  // ─── PDF de catálogo ───
  const products: CatalogProduct[] = [
    { id: "1", name: "Produto X", price: 99.9, sku: "X1" },
    { id: "2", name: "Produto Y", price: 199.9, sku: "Y1" },
  ];
  // logoUrl null evita fetch em ambiente de teste; mas precisamos validar que
  // o nome aparece. Para validar logo, simulamos passando uma url falsa não
  // utilizada — usamos apenas o nome aqui.
  const catalogDoc = await generateCatalogPdf(products, "list", { company: COMPANY });
  const catalogText = extractText(
    catalogDoc as unknown as { output: (k: "arraybuffer") => ArrayBuffer },
  );
  if (!catalogText.includes(COMPANY.name)) {
    fail("catálogo: cabeçalho contém nome de fantasia", catalogText.slice(0, 200));
  }
  ok("catálogo: cabeçalho contém nome de fantasia");
  if (/\bStatus\b/i.test(catalogText)) fail("catálogo: NÃO contém campo Status");
  ok("catálogo: NÃO contém campo Status");

  // ─── Vencimentos das parcelas no PDF ───
  const { computeDueDates, formatDueDate } = await import("../due-dates");
  const parcelado = {
    ...ORDER,
    installments: 3,
    interval_days: 30,
    created_at: "2025-01-10T12:00:00Z",
  };
  const parceladoDoc = await buildOrderPdf(parcelado, { company: COMPANY, logoDataUrl: TINY_PNG });
  const parceladoText = extractText(parceladoDoc);
  if (!/Vencimentos/.test(parceladoText)) fail("pedido parcelado: rótulo Vencimentos presente");
  const dates = computeDueDates(parcelado).map(formatDueDate);
  for (const d of dates) {
    if (!parceladoText.includes(d)) fail(`pedido parcelado: PDF contém data ${d}`, parceladoText);
  }
  ok(`pedido parcelado: PDF lista todas as ${dates.length} datas de vencimento`);

  const avistaDoc = await buildOrderPdf(
    { ...ORDER, installments: 1, interval_days: 30 },
    { company: COMPANY, logoDataUrl: TINY_PNG },
  );
  const avistaText = extractText(avistaDoc);
  if (!/Vencimento:/.test(avistaText)) fail("pedido à vista: rótulo Vencimento singular");
  ok("pedido à vista: PDF mostra um único vencimento");

  // ─── Datas de vencimento aparecem na UI (desktop e mobile sheet) ───
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const src = await fs.readFile(path.resolve("src/routes/app.$slug.orders.tsx"), "utf8");
  const usages = (src.match(/computeDueDates\s*\(/g) ?? []).length;
  if (usages < 2) {
    fail(
      "UI: computeDueDates é renderizado no expandido desktop E no sheet mobile",
      `encontradas ${usages} chamadas`,
    );
  }
  ok(`UI: computeDueDates renderizado em ${usages} lugares (desktop + mobile)`);

  // Bloco "Vencimentos" deve existir em ambas as listas <ul> do arquivo
  const venc = (src.match(/Vencimentos?\b/g) ?? []).length;
  if (venc < 2) fail("UI: rótulo Vencimento(s) presente em desktop e mobile", `encontradas ${venc}`);
  ok("UI: rótulo Vencimento(s) presente em desktop e mobile");

  console.log("\n✅ PDFs com cabeçalho unificado, sem Status, com vencimentos.");
}


run().catch((e) => {
  console.error(e);
  process.exit(1);
});
