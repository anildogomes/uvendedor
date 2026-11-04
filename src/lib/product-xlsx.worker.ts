import * as XLSX from "xlsx";

interface SpreadsheetRequest { buffer: ArrayBuffer }

self.onmessage = (event: MessageEvent<SpreadsheetRequest>) => {
  try {
    const workbook = XLSX.read(event.data.buffer, { type: "array" });
    const name = workbook.SheetNames[0];
    const sheet = name ? workbook.Sheets[name] : undefined;
    if (!sheet) throw new Error("Planilha vazia.");
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
    self.postMessage({ rows, headers: Object.keys(rows[0] ?? {}) });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : "Falha ao ler planilha." });
  }
};