interface SpreadsheetResult { rows: Record<string, unknown>[]; headers: string[] }

export async function readProductSpreadsheet(file: File): Promise<SpreadsheetResult> {
  const buffer = await file.arrayBuffer();
  const worker = new Worker(new URL("./product-xlsx.worker.ts", import.meta.url), { type: "module" });
  return new Promise((resolve, reject) => {
    worker.onmessage = (event: MessageEvent<SpreadsheetResult & { error?: string }>) => {
      worker.terminate();
      if (event.data.error) reject(new Error(event.data.error));
      else resolve({ rows: event.data.rows, headers: event.data.headers });
    };
    worker.onerror = () => { worker.terminate(); reject(new Error("Falha ao processar planilha.")); };
    worker.postMessage({ buffer }, [buffer]);
  });
}